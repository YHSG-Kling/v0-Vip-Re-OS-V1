// SYSTEM: Contact Capture Pipeline Helpers (Track B — Contact-first)
// FILE: lib/contact-pipeline/contact-capture.ts
// ─────────────────────────────────────────────────────────────────────────────
// PURPOSE: Unified helper for all direct-capture channels.
//   Dedup → Merge/Create → Queue Enrichment → Score → Emit events

import { unverifyChangedMailing } from '@/lib/providers/mailing-cass-gate'
import { KernelEvent } from '@/lib/kernel/events'
import { staffConsentAttestation } from '@/lib/contact-pipeline/staff-consent-attestation'
import { processKernelEvent } from '@/lib/kernel/notification-engine'
import { createServiceClient } from '@/lib/supabase/service'
import { calculateFuzzyMatch, foldNameForMatch } from '@/lib/lead-pipeline/fuzzy-matcher'
import { calculateLeadScore } from '@/lib/lead-governance/multi-factor-scorer'
import { resolveAgentForContact } from '@/lib/lead-assignment/contact-assignment'
import { mergeIdentityFields } from '@/lib/data-steward/field-steward'
import { sentinelWrite } from '@/lib/kernel/write-sentinel'
import { recruitContactRefusal } from '@/lib/recruiting/stale-recruit-policy'
// WAVE 159 (lane 159T, OC-14/OC-16): THE ONE contact-type mapping (pure) — four types, persona, tags, never a vendor/recruit.
import { classifyContactType, lifetimeTypeWriteVerdict, canonicalContactType, LIFETIME_CUSTOMER_TYPE, IMPORTED_PRIOR_CLOSE_METADATA_KEY, PARTNER_ROUTED_TAGS, sphereTagWriteVerdict, relationshipPartnerType, SPHERE_AGENT_YOU_KNOW_NOTE, type SphereTagWriteVerdict } from '@/lib/contact-types'
// PURE — no server-only, no SCHEMA_SNAPSHOT at module scope (see that file's
// own header note) — safe as a static import into this shared pipeline file.
import { localeToElevenLabsLanguage } from '@/lib/video/multilingual-reel'
import type { NormalizedPersonIdentity } from '@/lib/kernel/person-identity'
import { createHash } from 'node:crypto'
import {
  canonicalConsentPurposes, channelsNamedInConsentText, consentTextHash, purposesNamedInConsentText, type ConsentChannel, type ConsentPurpose,
  CONSENT_PHONE_COVERED_KEY, consentPhoneDigits,
} from '@/lib/kernel/compliance/require-contact-consent'
// C15 (wave 148): the ONE consent component's pure wording + submission contract — the same module the React component imports.
import {
  CONSENT_COMPONENT_VERSION, consentComponentWording, consentGrantsFor, consentWordingText, parseConsentSubmission,
  type ConsentComponentSubmission, type ConsentDoorKey,
} from '@/lib/kernel/compliance/consent-component'
// NOTE: `queueContactEnrichment` is imported DYNAMICALLY at its call site below,
// not statically at module scope. lib/enrichment/contact-enrichment-core.ts is
// `server-only` (it holds the service client and the paid PeopleData/OSINT
// clients), and a static import here would pull that into every module graph
// that reaches this file — including the plain `tsx` guard simulators, which are
// not a server component and crash on `server-only` at load. lib/kernel/crm.ts
// already used the dynamic form for exactly this reason; these call sites were
// the inconsistency. The queue call is best-effort and already awaited/voided,
// so deferring the import costs nothing.

// ─── Constants ────────────────────────────────────────────────────────────────

const DEDUP_THRESHOLD = 0.85

// ─── Types ────────────────────────────────────────────────────────────────────

// Sources that originate from public-facing forms with TCPA consent.
// Lead-conversion paths (lead_promotion, lead_import) bypass this function
// entirely — they go through lib/contact-promotion/contact-creator.ts which
// already has the enriched lead data and must NOT re-dedup or re-enrich.
export type ContactCaptureSource =
  | 'web_form'
  | 'qr_scan'
  | 'business_card'
  | 'open_house'
  | 'widget'
  | 'home_value_form'
  | 'showing_request'
  | string

// Sources that represent a lead being promoted to a contact.
// When source matches one of these values, dedup and enrichment are skipped
// because the lead record was already enriched before promotion.
const LEAD_CONVERSION_SOURCES = new Set([
  'lead_promotion',
  'lead_import',
  'lead_conversion',
  'crm_import',
])

/**
 * resolveCapturedLanguage — THE ONE intake-time locale resolver (§6), lifted
 * out of app/api/forms/submit/route.ts (the one door that had it) so every
 * OTHER public intake door computes `CaptureContactParams.language` the same
 * way instead of re-deriving its own "which header/field wins" logic.
 *
 * Prefers an explicit locale/language FIELD the submission itself carried
 * (a form, widget or QR payload CAN name one — nothing forces it to), else
 * falls back to the request's `Accept-Language` header. Both are mapped
 * through `localeToElevenLabsLanguage` (lib/video/multilingual-reel.ts) so a
 * garbage/unmapped value never reaches `contacts.metadata->>'captured_language'`
 * as a fabricated language — this is tier 3 of `resolveContactLanguage`, a
 * guess, and only a MAPPED guess is worth storing.
 *
 * PURE — takes the two raw strings already read by the caller (never parses a
 * Request itself, so it works identically for a NextRequest route handler and
 * a "use server" action reading `headers()`).
 */
export function resolveCapturedLanguage(
  explicitLocale: string | null | undefined,
  acceptLanguageHeader: string | null | undefined,
): string | null {
  const fromField = localeToElevenLabsLanguage((explicitLocale ?? '').trim())
  if (fromField) return fromField
  const firstTag = (acceptLanguageHeader ?? '').split(',')[0]?.trim() ?? ''
  return localeToElevenLabsLanguage(firstTag)
}

export interface CaptureContactParams {
  brokerageId: string
  /**
   * agents.id of the owning agent. contacts.agent_id is agents.id per
   * migration 111 — passing users.id here used to silently break agent
   * RLS visibility (auth.agent_id() returns agents.id).
   *
   * If omitted, lib/lead-assignment/contact-assignment.ts picks the owner
   * via the same precedence used elsewhere: solo-agent shortcut →
   * assignment_rules → load-balance fallback.
   */
  ownerAgentId?: string | null
  /**
   * @deprecated Pass `ownerAgentId` (agents.id) instead. Kept for source
   * compatibility with callers that pre-dated the contract correction;
   * when set, the value is treated as users.id and converted internally
   * to agents.id via the agents table.
   */
  agentUserId?: string | null
  source: ContactCaptureSource
  /** Set to the originating lead ID when this contact is being created from
   *  a lead record. Dedup and enrichment are skipped — the lead was already
   *  enriched and deduplicated before promotion. */
  fromLeadId?: string | null
  first_name?: string | null
  last_name?: string | null
  email?: string | null
  phone?: string | null
  /** Secondary line — independently gateable (m202); conserved through capture/merge. */
  phone_secondary?: string | null
  // Canonical physical + mailing address (Data Steward field set — m198/m199/m200).
  // A contact can own a property but not live there, so mailing stays distinct.
  address?: string | null
  city?: string | null
  state?: string | null
  zip_code?: string | null
  mailing_address?: string | null
  mailing_city?: string | null
  mailing_state?: string | null
  mailing_zip?: string | null
  /** Free-text notes; on merge these are APPENDED, never overwritten. The CSV import
   *  path routes every unmapped source column here (Data Steward: nothing dropped). */
  notes?: string | null
  // Classification fields — values MUST already be canonical (the import path runs
  // them through the Data Steward value normalizer; sanitizeEnumValue gates AI
  // proposals so a hallucinated value can never arrive here). On merge these
  // fill-if-empty only — an import never overwrites an existing classification.
  contact_type?: string | null
  /**
   * Wave 159 Dec 22 (lane SP): the door's OWN evidence that this person bought or sold with us — today an import row's close date
   * or closings count (lib/contact-types.ts importRowPriorCloseVerdict — its `evidence`). Read only by the sphere rule (sphereTagWriteVerdict): a
   * sphere ask carrying it is kept as a contact, flagged for lifetime review. A claim — it never sets a type.
   */
  businessEvidence?: string | null
  /**
   * Wave 159 Dec 23 (lane FX-C — owner ruling 1/8, "that would be a contact type lifetime customer"): an IMPORTED PRIOR CLOSE —
   * the import's pure core (lib/contact-types.ts importRowPriorCloseVerdict 'evidence') found a with-us signal and a usable closing
   * date. THE SECOND LIFETIME EVIDENCE KIND: lifetimeTypeWriteVerdict re-validates closedOn and admits lifetime_customer for an
   * untyped / lifetime ask (an explicit buyer / seller / both cell keeps its own type). The provenance lands in contacts.metadata
   * (IMPORTED_PRIOR_CLOSE_METADATA_KEY, fill-if-empty). Never a transactions row, never the verified-close stamp
   * (lifecycle_state), never consent. Only the import passes it.
   */
  importedPriorClose?: {
    importId: string
    importerAgentId: string | null
    closedOn: string
    side: 'buyer' | 'seller' | 'both' | null
    priorBrokerage: string | null
    withUs: 'declared' | 'row_flag'
    evidence: string
  } | null
  lead_temperature?: string | null
  lender_status?: string | null
  preferred_channel?: 'phone' | 'email' | 'sms' | null
  tcpa_consent: boolean
  tcpa_consent_date?: string | null
  /** TCPA consent provenance — conserved when present (where + exact text consented to). */
  tcpa_consent_source?: string | null
  tcpa_consent_text?: string | null
  rawPayload?: Record<string, unknown>
  /** When true, do NOT auto-assign an agent — agent_id stays the resolved owner hint or
   *  null. For paths that must legally leave ownership unset, e.g. a listing-landing buyer
   *  who disclosed they are already represented by another agent (NAR Article 16). */
  skipAutoAssign?: boolean
  /** Merged into contacts.enrichment_profile (read-merge-write on dedup so existing
   *  enrichment is never clobbered) — e.g. the Article-16 representation_disclosure. */
  enrichmentProfile?: Record<string, unknown> | null
  /**
   * TIER 3 OF lib/video/multilingual-reel.ts::resolveContactLanguage — the
   * intake-time locale, captured at first touch before any preferred_language
   * setting or transcribed call can exist. An ElevenLabs-mapped language code
   * (localeToElevenLabsLanguage output) the caller already resolved from the
   * form's own locale field or the request's Accept-Language header — this
   * function does not parse either itself (§6, no second resolver).
   *
   * Stored at contacts.metadata->>'captured_language' — NOT a typed column.
   * m620 APPLIED 2026-09-10 — tier 1 (contacts.preferred_language) is live; this stays tier 3 (supabase/migrations/m620-contacts-preferred-
   * language.sql, WRITTEN NOT APPLIED per CLAUDE.md §3) this IS the only place
   * an intake-time language lands; once preferred_language exists, a
   * follow-up lane backfills it from here — the same "typed column pending,
   * jsonb key live" pattern m617's business_card_scans columns already used.
   * fill-if-empty on merge (an existing captured_language is never overwritten
   * by a lower-confidence retry).
   */
  language?: string | null

  // ── WAVE 148 (lane 148B — owner rulings 4 + 12): THE DOOR'S OWN SEMANTICS, CARRIED BY THE ONE DOOR ──────────────────────
  // The seven doors that used to insert contacts their own way each wrote a few columns of their own. Those columns are
  // now first-class here so a door can move onto captureContact WITHOUT losing them. Every one is CREATE-path data; on a
  // MERGE they are fill-if-empty (prior history is preserved — the first touch, the first source, the first owner win).

  /**
   * users.id of the agent/user who CREATED the form, profile, QR code, open house or import the person came through —
   * owner ruling 12 ("these will also hold the agent/user that creates so the person gets assigned back to them").
   * Stored in contacts.source_agent_id (FK users — "who SOURCED it", the column lib/agents/agent-deactivation.ts already
   * classifies the book by), fill-if-empty on merge. When `ownerAgentId` is absent the creator's agents row becomes the
   * assignment hint, so the person is assigned back to the creator.
   */
  creatorUserId?: string | null
  /** Team affinity of the door (a team-owned widget / QR) — the assignment resolver's team hint. */
  teamId?: string | null
  /** contacts.status on CREATE only (vocabulary: check-vocabularies contacts.status). Never changed on a merge. */
  status?: string | null
  source_family?: string | null
  source_subtype?: string | null
  /** contacts.source_channel (first-touch arrival channel) — fill-if-empty on merge. */
  source_channel?: string | null
  /** The VERIFIED (this tenant's) marketing_campaigns.id — first-touch attribution, fill-if-empty on merge. */
  campaign_attribution_id?: string | null
  /** contacts.embed_widget_id — the widget the person arrived through, fill-if-empty on merge. */
  embed_widget_id?: string | null
  contact_persona?: string | null
  /** contacts.ai_isa_enabled on CREATE only. */
  ai_isa_enabled?: boolean | null
  /** contacts.isa_reengage_allowed on CREATE only (default true; a kiosk contact holds false). */
  isa_reengage_allowed?: boolean | null
  /** The IP the TCPA box was ticked from — stamped only with the consent it evidences. */
  tcpa_consent_ip?: string | null
  /**
   * THE PERSON'S SITUATION (owner ruling 12: "other fields for identity and attributes about that person's situation").
   * What the person SAID on the form — never inferred. Vocabularies are the live CHECKs (contacts.timeline buckets per
   * CLAUDE.md §5: 1-3 / 3-6 / 6-12, never 30/60/90). Fill-if-empty on merge; a conflicting answer is kept in notes.
   */
  timeline?: string | null
  budget_min?: number | null
  budget_max?: number | null
  property_type?: string | null
  beds?: number | null
  baths?: number | null
  preferred_contact_time?: string | null
  /** Merged into contacts.metadata key by key, fill-if-empty (an earlier capture's keys are never overwritten). */
  metadata?: Record<string, unknown> | null
  /** ROUTE TO WHO PAID (OI-W160-2): the paid click this person came from. Verified here; the payer then outranks the door's owner
   *  hint. Stamps campaign_attribution_id and metadata.ad_campaign_id / paid_source only for a click that proves out. */
  paidSource?: import('@/lib/lead-assignment/paid-source-owner').PaidSourceRef | null
  /** A public door: nobody eligible parks the person with the brokerage's lead desk instead of refusing them. */
  parkWhenUnassignable?: boolean
  utm_source?: string | null
  utm_medium?: string | null
  utm_campaign?: string | null
  /** The open-house origin the welcome mentions (lib/kernel/client-welcome.ts EnsureClientWelcomeOptions.origin). */
  welcomeOrigin?: import('@/lib/kernel/client-welcome').EnsureClientWelcomeOptions['origin']
  /**
   * WAVE 148 (148Z — ruling 4, lane 148B Still open 1): a STAFF create through the CRM (lib/kernel/crm.ts
   * createOrUpdateContactFromDirectIntake — the add dialog, the transaction sheet, the widget callback, the lead desk's manual
   * conversion). Two semantics only that door needs, both narrower-or-equal to a public door's:
   *   · a person may be filed by NAME ALONE (a transaction party whose email / phone the agent does not hold yet) — the
   *     viability gate exists to refuse anonymous public junk, and a staff member naming a client is not that;
   *   · the lead-conversion FAST PATH is never taken — the CRM dedupes every create (it always did), including the lead desk's
   *     conversion whose lead may never have been deduped against the book.
   * Public doors never set it. It grants no consent, no owner and no status the caller could not already pass.
   */
  staffCreate?: boolean
  /** WAVE 159 (lane 159T, R2B-07): users.id of the SEAT behind a seat-driven capture — named on a staff attestation's note. */
  attestedByUserId?: string | null
}

/**
 * THE INJECTED-CLIENT CONTRACT (wave 148, lane 148B — owner ruling 4; the blocker lane 147Z recorded: "captureContact has no
 * injected-client seam. It creates its own service client, so the doors running on a session client or an injected test
 * client cannot ride it unchanged").
 *
 * `client` — every read and write captureContact makes (dedupe, owner lookup, assignment, the contact upsert, the lifecycle
 * echo, the score, person evidence, the welcome ledger, the enrichment queue) rides it. A door passes the client it already
 * gated with: a service client after its own tenant gate, the session client where RLS is the gate, an in-memory client in
 * a proof. Omitted → the service client (unchanged for every existing caller).
 *
 * `effects` — the side effects that mint their OWN service client (the notification engine's fan-out and the portal invite)
 * or run paid/model work (the welcome, the enrichment drain). Each is best-effort AFTER the contact exists: a failure is
 * logged by name and never unwinds a landed capture. A proof stubs them; production passes none.
 */
export type CaptureClient = { from: (table: string) => any; rpc?: (...a: any[]) => any }
export interface CaptureContactEffects {
  notify?: typeof processKernelEvent
  welcome?: (svc: CaptureClient, contact: { id: string; brokerageId: string; contactType: string | null; firstName: string | null; lastName: string | null }, opts: { origin?: CaptureContactParams['welcomeOrigin'] }) => Promise<unknown>
  portalInvite?: (p: { contactId: string; agentUserId: string; sendMagicLink: boolean }) => Promise<unknown>
  /** WAVE 150 (lane 150PU, canary 4): the assigned agent's personal portal welcome video — commissioned LAST, after the portal
   *  invite and the welcome, so nothing the person receives waits on a render (the spine renders asynchronously). */
  welcomeVideo?: (svc: CaptureClient, p: { contactId: string; agentId: string; brokerageId: string; origin?: CaptureContactParams['welcomeOrigin'] }) => Promise<unknown>
  enrich?: (p: { brokerageId: string; contactId: string; client: CaptureClient; enqueue?: boolean }) => Promise<void>
}
export interface CaptureContactOptions {
  client?: CaptureClient
  effects?: CaptureContactEffects
  /**
   * WAVE 159 (lane 159T, R2B-06): the CALLER's write reach over a dedupe match. Omitted = every match merges (the public doors,
   * whose capture IS the person). A bulk door acting for a SEAT (the import) passes the one reach primitive; a `false` answer
   * refuses the merge before the matched contact is touched, by throwing an error whose `code` is CAPTURE_MERGE_WITHHELD — the
   * caller counts it and echoes nothing of the other contact.
   */
  mayMerge?: (existingContactId: string) => Promise<boolean>
  /**
   * Wave 159 Dec 22 (lane RF, owner §6: "When the verdict is ambiguous or unresolved, a valid form or direct-book referral still
   * creates its assigned Contact"). What a REFUSED candidate read does: 'refuse' (the default — every caller that has not opted
   * in keeps the fail-closed throw: an import row is counted failed and kept in error_details, a staff add is retried by the
   * person) or 'create' — the consented intake and the direct-book referral: the contact is created, NOTHING is merged, the
   * verdict is recorded as `unresolved` (contacts.metadata.identity_review) and the Data Steward is told to retry the check.
   * "Nobody checked" never becomes "no match": it becomes a durable, named exception.
   */
  onIdentityUnresolved?: 'refuse' | 'create'
}

/** The `code` on the error captureContact throws when `mayMerge` withholds a merge (nothing was written). */
export const CAPTURE_MERGE_WITHHELD = 'capture_merge_withheld'

/**
 * Wave 159 Dec 22 (lane SP — owner: "sphere is only a contact if they buy or sell with us, otherwise they are a partner"). The
 * `code` on the error captureContact throws when the sphere rule FILED THE PERSON AS A PARTNER: no contacts row was written, the
 * person is in the partner store (public.referral_partners — `partnerId`, `partnerAction` 'filed' | 'existing' on the error), and
 * the message is the reason to show. The caller counts it — it is neither a failure nor a contact.
 */
export const CAPTURE_ROUTED_TO_PARTNER = 'capture_routed_to_partner'

export interface CaptureContactResult {
  contactId: string
  action: 'created' | 'merged'
  /** PERSON IDENTITY (wave 102.1, lane 102E) — the person_identities row this capture resolved to
   *  (lib/kernel/person-identity.ts), null when the capture had no gate identity (no email / no
   *  last name), on the lead-conversion fast path (history-carry links it), or when m697 refused. A
   *  caller that links its OWN row (a form submission) passes this id and never re-links the contact. */
  personId?: string | null
  /** The normalised identity the person was resolved on — for the caller's own evidence stamp. */
  personIdentity?: NormalizedPersonIdentity | null
  /** Wave 159 Dec 22 (lane RF): the identity verdict the capture acted on (bestCaptureMatch) — `ambiguous` means a NEW contact was
   *  created beside possible duplicates (candidateIds, recorded as an identity review); absent on the lead-conversion fast path. */
  identity?: { verdict: IdentityVerdict; reasons: string[]; candidateIds: string[] }
}

// ─── Person identity evidence (wave 102.1, lane 102E) ─────────────────────────
//
// captureContact IS the public-capture dedup verdict (email/phone fuzzy match → merge, else
// create) for every consented door: forms, lead magnets, QR, embed/widget, home-value, business
// card, kiosk, listing landing. Wired ONCE here so every door inherits it instead of each wiring
// around it (the form route did until this lane). ONE evidence row on the contact — capture_match,
// scored by the capture's own dedup (a merge at its fuzzy score, a creation at 1.0) — through THE one
// service. The chokepoint's own event (CONTACT_DEDUP_MERGED / CONTACT_CAPTURED, emitted below) is
// the event; no person.identity_linked. A door that re-links the same contact (the kiosk greeting's
// capture_match) is a UNIQUE-protected no-op (duplicate: true). Best-effort: never blocks capture.
async function recordCapturePersonEvidence(
  supabase: CaptureClient,
  params: CaptureContactParams,
  contactId: string,
  action: 'created' | 'merged',
  matchScore: number,
): Promise<{ personId: string | null; personIdentity: NormalizedPersonIdentity | null }> {
  try {
    const { resolvePerson, linkPersonEvidence } = await import('@/lib/kernel/person-identity')
    const person = await resolvePerson(supabase as never, {
      brokerageId: params.brokerageId,
      firstName: params.first_name ?? null, lastName: params.last_name ?? null,
      email: params.email ?? null, phone: params.phone ?? null,
    })
    if (!person.ok) {
      if (person.reason !== 'no_identity_anchor') console.warn(`[contact-capture] person identity not resolved: ${person.reason}`)
      return { personId: null, personIdentity: null }
    }
    const link = await linkPersonEvidence(supabase as never, {
      brokerageId: params.brokerageId, personId: person.personId,
      entityType: 'contact', entityId: contactId, matchMethod: 'capture_match', matchScore,
      source: 'contact_capture', actor: { type: 'system', userId: null }, identity: person.identity,
      detail: { capture_action: action, capture_source: params.source },
      existingEvent: action === 'merged' ? KernelEvent.CONTACT_DEDUP_MERGED : KernelEvent.CONTACT_CAPTURED,
    })
    if (!link.ok) console.warn(`[contact-capture] person evidence not recorded: ${link.reason}`)
    return { personId: person.personId, personIdentity: person.identity }
  } catch (err) {
    console.warn('[contact-capture] person identity threw (capture unaffected):', err instanceof Error ? err.message : String(err))
    return { personId: null, personIdentity: null }
  }
}

// ─── Dedupe (wave 148, lane 148B — "dedupe before insert") ────────────────────
//
// PURE — the identity keys a capture dedupes on: the normalised email, and the phone's digit forms. contacts.phone_digits
// is GENERATED as regexp_replace(phone, '\D', '', 'g') (lib/application/lead-application-service.ts, m488), so a number
// stored as "+1 (555) 123-4567" holds "15551234567" and one stored as "555-123-4567" holds "5551234567": both forms are asked.
// Wave 159 Dec 22 (lane RF, owner §6): BOTH phones of the incoming person are keys — "use both phone numbers and normalized email
// to gather possible matches" — and each phone is asked in every stored digit form.
function captureIdentityKeys(p: { email?: string | null; phone?: string | null; phone_secondary?: string | null }): { email: string | null; phoneDigits: string[]; tens: string[] } {
  const email = (p.email ?? '').trim().toLowerCase() || null
  const phoneDigits: string[] = []
  const tens: string[] = []
  for (const raw of [p.phone, p.phone_secondary]) {
    const all = String(raw ?? '').replace(/\D/g, '')
    const ten = all.length === 11 && all.startsWith('1') ? all.slice(1) : all
    if (ten.length >= 10) { phoneDigits.push(ten, `1${ten}`, all); if (ten.length === 10) tens.push(ten) }
  }
  return { email, phoneDigits: [...new Set(phoneDigits)], tens: [...new Set(tens)] }
}

/**
 * The tenant's existing contacts that share an identity key with the capture — CANDIDATES, never a verdict (bestCaptureMatch
 * decides). SEPARATE `.ilike` / `.in` / `.eq` reads instead of one `.or("email.eq.<raw>,phone.eq.<raw>")` string: a public form's
 * raw email or phone spliced into the or-grammar is a filter INJECTION (a value carrying `,id.not.is.null` widened the match to
 * the whole tenant, and the fuzzy scorer then merged the submission into whichever contact scored best). FAIL CLOSED: a refused
 * read THROWS — "nobody checked" must never become "no match" and a second contact for a person already in the book (the defect
 * lib/kernel/open-house.ts guarded against).
 * Wave 159 Dec 22 (lane RF, IR-07): the incoming SECOND phone is a key too, and the stored contacts.phone_secondary is searched
 * (it has no digits column: an in-order digit pattern narrows it and the ten digits are confirmed here — the open-lead finder's way).
 */
export async function findCaptureCandidates(supabase: CaptureClient, brokerageId: string, p: { email?: string | null; phone?: string | null; phone_secondary?: string | null }): Promise<Array<Record<string, any>>> {
  const keys = captureIdentityKeys(p)
  const byId = new Map<string, Record<string, any>>()
  const reads: Array<{ what: string; q: any; confirm?: (row: Record<string, any>) => boolean }> = []
  if (keys.email) reads.push({ what: 'email', q: supabase.from('contacts').select('*').eq('brokerage_id', brokerageId).ilike('email', keys.email.replace(/[\\%_]/g, (c) => `\\${c}`)) })
  if (keys.phoneDigits.length) reads.push({ what: 'phone_digits', q: supabase.from('contacts').select('*').eq('brokerage_id', brokerageId).in('phone_digits', keys.phoneDigits) })
  for (const raw of [...new Set([(p.phone ?? '').trim(), (p.phone_secondary ?? '').trim()].filter(Boolean))]) {
    reads.push({ what: 'phone', q: supabase.from('contacts').select('*').eq('brokerage_id', brokerageId).eq('phone', raw) })
  }
  for (const d of keys.tens) {
    reads.push({
      what: 'phone_secondary',
      q: supabase.from('contacts').select('*').eq('brokerage_id', brokerageId).ilike('phone_secondary', `%${d.split('').join('%')}`),
      confirm: (row) => tenDigitPhone(row.phone_secondary) === d,
    })
  }
  for (const r of reads) {
    const { data, error } = await r.q.limit(25)
    if (error) throw new Error(`Contact dedupe read (${r.what}) refused — nothing was created: ${error.message}`)
    for (const row of (data ?? []) as Array<Record<string, any>>) {
      if (row?.id && !row.deleted_at && (!r.confirm || r.confirm(row))) byId.set(row.id, row)
    }
  }
  return [...byId.values()]
}

/** The incoming value lands only where the stored one is empty (fill-if-empty); a REAL conflict is reported for the notes. */
function fillIfEmpty(existing: Record<string, any> | null | undefined, incoming: Record<string, unknown>): { patch: Record<string, unknown>; conflicts: string[] } {
  const patch: Record<string, unknown> = {}
  const conflicts: string[] = []
  for (const [k, v] of Object.entries(incoming)) {
    if (v === undefined || v === null || v === '') continue
    const prior = existing?.[k]
    if (prior === undefined || prior === null || prior === '') patch[k] = v
    else if (String(prior).trim().toLowerCase() !== String(v).trim().toLowerCase()) conflicts.push(`${k}: kept "${prior}", also saw "${v}"`)
  }
  return { patch, conflicts }
}

/** The door-semantics + situation columns of a capture (wave 148), only those the door actually supplied. */
function captureColumns(params: CaptureContactParams): { firstTouch: Record<string, unknown>; situation: Record<string, unknown>; createOnly: Record<string, unknown> } {
  const strip = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== ''))
  return {
    firstTouch: strip({
      source_agent_id: params.creatorUserId, source_channel: params.source_channel, campaign_attribution_id: params.campaign_attribution_id,
      embed_widget_id: params.embed_widget_id, contact_persona: params.contact_persona, team_id: params.teamId,
      utm_source: params.utm_source, utm_medium: params.utm_medium, utm_campaign: params.utm_campaign,
    }),
    situation: strip({
      timeline: params.timeline, budget_min: params.budget_min, budget_max: params.budget_max, property_type: params.property_type,
      beds: params.beds, baths: params.baths, preferred_contact_time: params.preferred_contact_time,
    }),
    createOnly: strip({ status: params.status, source_family: params.source_family, source_subtype: params.source_subtype, ai_isa_enabled: params.ai_isa_enabled }),
  }
}

/** A PAID person nobody could take sits with the brokerage: the lead desk is told once (an unread bell is the dedupe). */
async function bellLeadDeskForParkedPaid(supabase: CaptureClient, brokerageId: string, contactId: string, firstName: string | null, why: string): Promise<void> {
  await bestEffortEffect('parked paid contact bell', async () => {
    const { leadDeskRecipientUserIds } = await import('@/lib/auth/lead-visibility')
    const ids = await leadDeskRecipientUserIds(supabase as never, brokerageId, { limit: 10 })
    if (ids.length === 0) throw new Error(`nobody on the lead desk could be told about parked paid contact ${contactId}`)
    const seen = await supabase.from('notifications').select('user_id').eq('brokerage_id', brokerageId).eq('type', 'paid_contact_lead_desk').eq('entity_id', contactId).eq('is_read', false)
    if (seen.error) throw new Error(seen.error.message)
    const told = new Set(((seen.data ?? []) as Array<{ user_id: string }>).map((r) => r.user_id))
    const rows = ids.filter((id) => !told.has(id)).map((user_id) => ({
      user_id, brokerage_id: brokerageId, contact_id: contactId, type: 'paid_contact_lead_desk', entity_type: 'contact', entity_id: contactId,
      title: `${firstName?.trim() || 'A new contact'} needs an agent`, body: `They reached out and nobody could take them (${why}). Place them with an agent.`.slice(0, 480),
      priority: 'high', channel: 'in_app', is_read: false,
    }))
    if (rows.length === 0) return
    const { error } = await supabase.from('notifications').insert(rows)
    if (error) throw new Error(error.message)
  })
}

/** Best-effort side effect: logged by name, never thrown (the contact already exists; "nobody checked" is said, not hidden). */
async function bestEffortEffect(name: string, fn: () => Promise<unknown>): Promise<void> {
  try { await fn() } catch (err) {
    console.error(`[captureContact] ${name} failed (the capture stands):`, err instanceof Error ? err.message : String(err))
  }
}

// ─── captureContact ───────────────────────────────────────────────────────────

export async function captureContact(
  params: CaptureContactParams,
  opts: CaptureContactOptions = {},
): Promise<CaptureContactResult> {
  const supabase: CaptureClient = opts.client ?? createServiceClient()
  const effects = opts.effects ?? {}
  const notify = effects.notify ?? processKernelEvent
  // WAVE 148Z (lane J2's canary): the score step's fan-out rides the SAME `notify` the door was given — it called
  // processKernelEvent directly, which mints its own service client, so an injected-client capture still made two of its own.
  const enrich = effects.enrich ?? ((p: { brokerageId: string; contactId: string; client: CaptureClient; enqueue?: boolean }) => queueContactEnrichmentAndScore({ brokerageId: p.brokerageId, contactId: p.contactId }, { client: p.client, notify, enqueue: p.enqueue }))
  const welcome = effects.welcome ?? (async (svc: CaptureClient, contact: { id: string; brokerageId: string; contactType: string | null; firstName: string | null; lastName: string | null }, o: { origin?: CaptureContactParams['welcomeOrigin'] }) => {
    const { ensureClientWelcome } = await import('@/lib/kernel/client-welcome')
    return ensureClientWelcome(svc as any, contact, { origin: o.origin ?? null })
  })
  const portalInvite = effects.portalInvite ?? (async (p: { contactId: string; agentUserId: string; sendMagicLink: boolean }) => {
    const { createSystemPortalInvite } = await import('@/lib/portal/portal-invite-core')
    return createSystemPortalInvite({ contactId: p.contactId, agentUserId: p.agentUserId, sendMagicLink: p.sendMagicLink })
  })
  // ONE commissioning path (lib/contact-promotion/welcome-avatar-video.ts ensureWelcomeAvatarVideo — the spine's own idempotency
  // ledger answers `already_commissioned` before any draft, so a door that ALSO reaches deliverConversionWelcome spends once).
  const welcomeVideo = effects.welcomeVideo ?? (async (svc: CaptureClient, p: { contactId: string; agentId: string; brokerageId: string; origin?: CaptureContactParams['welcomeOrigin'] }) => {
    const { ensureWelcomeAvatarVideo } = await import('@/lib/contact-promotion/welcome-avatar-video')
    const r = await ensureWelcomeAvatarVideo(svc, { contactId: p.contactId, agentId: p.agentId, brokerageId: p.brokerageId, origin: p.origin ?? null })
    for (const w of r.warnings) console.warn(`[captureContact] welcome video: ${w}`)
    return r
  })

  // ── WAVE 159 (lane 159T, R2B-07 — P0) — CONSENT IS THE PERSON'S OWN EVIDENCE, OR IT IS A STAFF ATTESTATION ─────────────────
  // A property of THIS function (the one contact writer), so no caller opts out: tcpa_consent, its date and a phone/SMS preferred
  // channel are set (on create OR merge) only when the capture carries the person's own evidence — a consent SOURCE and the WORDING
  // they saw (tcpa_consent_text), from a door acting for the person (never a staff create). The person-facing doors carry it:
  // captureConsentedContact (the consent ledger's grant text + source), the inbound call / inbound SMS doors (their stated basis).
  // A seat-supplied `tcpa_consent: true` without it — the staff add dialog's box, an agent-initiated conversion, an uploaded lead row —
  // was written straight onto the contact (and, on a dedupe MERGE, onto someone else's contact): it is now a STAFF ATTESTATION, routed
  // through the ONE seam (staff-consent-attestation.ts — lane 159E1's decidePromotionalContact is the only place it is weighed) and
  // kept as a note on the contact. Seat callers never pass consent wording of their own (pinned by scripts/wave159-t-guard.ts R2B-07).
  {
    // A capture acting for a SEAT — a staff create, or any door that brings the caller's own write reach (`mayMerge`, which only
    // a seat-driven door passes) — never carries the person's evidence, whatever wording it supplies.
    const personEvidence = params.tcpa_consent === true && !params.staffCreate && !opts.mayMerge
      && !!String(params.tcpa_consent_source ?? '').trim() && !!String(params.tcpa_consent_text ?? '').trim()
    if (params.tcpa_consent === true && !personEvidence) {
      const att = staffConsentAttestation(true, { userId: params.attestedByUserId ?? params.creatorUserId ?? params.agentUserId ?? null, door: String(params.source ?? 'unknown') })
      params = {
        ...params,
        tcpa_consent: false, tcpa_consent_date: null, tcpa_consent_source: null, tcpa_consent_text: null, tcpa_consent_ip: null,
        // a phone / SMS preference is never adopted on the strength of an attestation (email stays a stated preference)
        preferred_channel: params.preferred_channel === 'email' ? 'email' : null,
        notes: [params.notes, att.note].filter(Boolean).join('\n') || null,
      }
    }
  }

  // ── WAVE 159 (lane 159I) — A RECRUIT IS NEVER A CONSUMER CONTACT ─────────
  // Owner: "recruiting would never be a contact, it would be an agent." This is the ONE contact writer, so the rule lives here:
  // a capture whose source names recruiting (or whose type is an agent / a recruit) is refused before any read or write — the
  // person belongs in the recruiting pipeline (`recruits`) and becomes an agent when they join (stale-recruit-policy.ts). The recruit
  // TYPE spellings are 159T's one map (classifyContactType, below); this rule adds the recruiting SOURCE and the type "agent".
  const recruitRefusal = recruitContactRefusal({ source: params.source, contactType: params.contact_type ?? null })
  if (recruitRefusal) throw new Error(`Contact capture refused: ${recruitRefusal}`)

  // ── Viability gate ───────────────────────────────────────────────────────
  const hasName = !!(
    (params.first_name ?? '').trim() || (params.last_name ?? '').trim()
  )
  const hasContact = !!(
    (params.email ?? '').trim() || (params.phone ?? '').trim()
  )
  if (!hasName || (!hasContact && params.staffCreate !== true)) {
    throw new Error(
      'Contact viability failed: missing name or contact method',
    )
  }

  // ── WAVE 159 (lane 159T, OC-14 / OC-16) — ONE OF FOUR TYPES; NEVER A VENDOR OR A RECRUIT ──────
  // Every capture door (forms, landing pages, chat, QR, widget, import, the CRM's own add, a transaction's client) reaches
  // this chokepoint, so the owner's vocabulary is enforced HERE once: the stored contact_type is one of Buyer / Seller /
  // Buyer and Seller / Lifetime Customer or NULL ("not set"); a legacy or imported spelling that is really a persona
  // ("investor", "PCS", "relocation") lands as the persona (fill-if-empty) and the side it implies; a relationship spelling
  // ("sphere", "referral partner") lands as a TAG. A vendor or an agent-recruiting candidate is REFUSED before any read or
  // write — a vendor stays in Vendors, a recruit stays with the Recruiting Manager; neither is a consumer Contact.
  const typing = classifyContactType(params.contact_type ?? null)
  if (typing.notAConsumerContact) {
    throw new Error(
      typing.notAConsumerContact === 'vendor'
        ? 'A vendor is not a consumer contact — add them under Vendors instead. Nothing was created.'
        : 'An agent-recruiting candidate is not a consumer contact — the Recruiting Manager keeps them. Nothing was created.',
    )
  }
  // ── WAVE 159 (lane CV — owner §3, 2026-12-22): LIFETIME IS CONFERRED BY A VERIFIED CLOSE, NEVER BY A DOOR ─────────────
  // "lifetime_customer means a past client with completed business evidence." A door can be ASKED for Lifetime Customer — a
  // form's "past client", an imported CRM label, the CRM's own add — but no door holds that evidence: the type is written,
  // with lifecycle_state, by the verified-close writers alone (lib/kernel/lifetime-conversion.ts, lib/application/
  // listing-lifecycle.ts). So the request is declined here for every capture: the person's row is KEPT, the type is left
  // unset ("Type not set" — never a guessed buyer), LIFETIME_REVIEW_TAG flags it for a person on a new row, and the reason
  // rides the notes on a create and on a merge (the merge fills an empty type only, so it can no longer fill this one).
  // A relationship spelling ("friend", "sphere", "agent") already lands as a TAG with no type above — it never reaches here.
  // Lane FX-C (owner ruling 1/8): an IMPORTED PRIOR CLOSE is the second evidence kind — an untyped (or lifetime) ask carrying one
  // is asked as lifetime_customer and the gate re-validates the date. An explicit buyer / seller / both keeps its own type.
  const priorClose = params.importedPriorClose ?? null
  const requestedType = priorClose && (typing.type === null || typing.type === LIFETIME_CUSTOMER_TYPE) ? LIFETIME_CUSTOMER_TYPE : typing.type
  const lifetimeAsk = lifetimeTypeWriteVerdict({ requested: requestedType, current: null, tags: typing.tags, importedPriorClose: priorClose })
  if (priorClose && lifetimeAsk.type === LIFETIME_CUSTOMER_TYPE) {
    params = {
      ...params,
      metadata: {
        ...(params.metadata ?? {}),
        [IMPORTED_PRIOR_CLOSE_METADATA_KEY]: {
          import_id: priorClose.importId, importer_agent_id: priorClose.importerAgentId, closed_on: priorClose.closedOn,
          side: priorClose.side, prior_brokerage: priorClose.priorBrokerage, with_us: priorClose.withUs, evidence: priorClose.evidence,
          recorded_at: new Date().toISOString(),
          // Said on the row, so no reader mistakes it for this brokerage's deal: no transactions row, no production, no consent.
          not_a_transaction_of_this_brokerage: true,
        },
      },
    }
  }
  // `let`: the sphere rule below (lane SP) may narrow the relationship tags a contact may carry.
  let typeTags = lifetimeAsk.declined ? [...typing.tags, lifetimeAsk.declined.tag] : typing.tags
  const askedTypeSpelling = params.contact_type ?? null
  const lifetimeDeclineNote = lifetimeAsk.declined ? `Asked to file as Lifetime Customer — not set: ${lifetimeAsk.declined.reason}` : null
  params = {
    ...params,
    contact_type: lifetimeAsk.type,
    contact_persona: params.contact_persona ?? typing.persona ?? null,
  }

  // ── Normalize owner hint (contacts.agent_id is agents.id) ────────────────
  // Accept either `ownerAgentId` (agents.id, the correct contract) or the
  // legacy `agentUserId` (users.id). If only the legacy field is set, look
  // up the matching agents.id via the agents table. Wave 148 (ruling 12): with
  // neither, the CREATOR's agents row is the hint — the person is assigned back
  // to the agent/user who made the form.
  let ownerAgentHint: string | null = params.ownerAgentId ?? null
  const ownerUserHint = !ownerAgentHint ? (params.agentUserId ?? params.creatorUserId ?? null) : null
  if (ownerUserHint) {
    const { data: agentRow, error: agentRowError } = await supabase
      .from('agents')
      .select('id')
      .eq('user_id', ownerUserHint)
      .eq('brokerage_id', params.brokerageId)
      .maybeSingle()
    if (agentRowError) console.warn(`[captureContact] owner hint lookup refused (assignment falls back to the rules): ${agentRowError.message}`)
    ownerAgentHint = agentRow?.id ?? null
  }
  // ── ROUTE TO WHO PAID: the one tenant-verified read of the click. A refused read throws (retryable): nobody is routed, or
  // recorded as unpaid, on a guess.
  let paidStamp = false
  let paidSkipNote: string | null = null
  if (params.paidSource) {
    const { loadPaidCampaign } = await import('@/lib/lead-assignment/paid-source-owner')
    const loaded = await loadPaidCampaign(supabase, params.brokerageId, params.paidSource)
    if (loaded.error) throw new Error(`captureContact: ${loaded.error} (nothing written)`)
    if (loaded.campaign) {
      paidStamp = true
      // WHO PAID decides: the page the lead landed on (its agent) does not take a lead somebody else's money bought.
      if (!params.skipAutoAssign) ownerAgentHint = null
      params = {
        ...params,
        campaign_attribution_id: loaded.campaign.marketingCampaignId ?? params.campaign_attribution_id ?? null,
        metadata: { ...(params.metadata ?? {}), ad_campaign_id: loaded.campaign.adCampaignId, ...(loaded.campaign.payer ? { paid_source: loaded.campaign.payer } : {}), ...(loaded.campaign.payerProblem ? { paid_payer_unreadable: true } : {}) },
      }
    } else {
      paidSkipNote = loaded.note ?? null
      params = { ...params, paidSource: null }
    }
  }
  const columns = captureColumns(params)
  const teamHint = params.teamId ?? null

  // ── WAVE 159 DEC 22 (lane SP): A SPHERE MEMBER IS A CONTACT ONLY ONCE THEY BUY OR SELL WITH US ─────────────────────────
  // Owner, 2026-12-22: "sphere is only a contact if they buy or sell with us, otherwise they are a partner." Every door reaches
  // this chokepoint, so the rule lives here once (the pure verdict: lib/contact-types.ts sphereTagWriteVerdict). A relationship
  // ask (a 'sphere' / 'friend' / 'family' / 'agent' / 'referral_partner' spelling — classifyContactType's TAG, no type) is
  // identity-checked FIRST (fail closed: a refused candidate read throws, nothing is written); the evidence is the SAME close
  // evidence lifetime uses — the matched contact's verified-close stamp or stored lifetime type, or a recorded closed transaction
  // naming them (lib/kernel/lifetime-conversion.ts readClosedDealsForContact) — or the import row's own words
  // (params.businessEvidence). Without it: NO contacts row; the person is filed in the partner store (public.referral_partners,
  // the survivor — lib/referrals/referral-record.ts fileRelationshipPartner, idempotent) with the door's notes kept, and the
  // capture throws CAPTURE_ROUTED_TO_PARTNER for the caller to count — never dropped, never an untyped contact. With it: the
  // contact is written and keeps the 'sphere' tag; 'referral_partner' never lands on a contact (the partner store holds it).
  const relationshipAsk = typing.type === null && typing.tags.some((t) => PARTNER_ROUTED_TAGS.includes(t))
  let relationshipContactTags: string[] | null = null
  if (relationshipAsk) {
    const relCandidates = await findCaptureCandidates(supabase, params.brokerageId, params)
    const relIdentity = bestCaptureMatch(relCandidates, params)
    const relMatch = relIdentity.verdict === 'match' && relIdentity.id ? relCandidates.find((c) => c.id === relIdentity.id) ?? null : null
    let closedDeals = 0
    if (relMatch) {
      const { readClosedDealsForContact } = await import('@/lib/kernel/lifetime-conversion')
      const closed = await readClosedDealsForContact(supabase, { brokerageId: params.brokerageId, contactId: String(relMatch.id) })
      if (closed.error) throw new Error(`Closed-transaction read refused (${closed.error}) — the sphere rule cannot decide; nothing was written`)
      closedDeals = closed.deals.length
    }
    const sphereRule: SphereTagWriteVerdict = sphereTagWriteVerdict({ tags: typing.tags, type: typing.type, current: relMatch, closedDeals, rowStatesClose: params.businessEvidence ?? null })
    if (sphereRule.partner) {
      // The keeper (referral_partners.agent_id, agents.id): the door's owner hint, else the matched contact's agent — VERIFIED in
      // this tenant by the one assignment helper, which falls back to the brokerage's rules. Never a body-supplied id unchecked.
      const keeper = (await resolveAgentForContact({
        brokerageId: params.brokerageId, ownerAgentId: ownerAgentHint ?? (relMatch?.agent_id as string | null | undefined) ?? null,
        teamId: teamHint, source: params.source, contactType: null, client: supabase,
      })).agentId
      // Lane FX-B: the message names what is missing — the KEEPER (test:error-message-honesty: an error naming another noun
      // sends the reader to investigate the wrong thing).
      if (!keeper) throw new Error(`No keeper for this partner — brokerage ${params.brokerageId} has no active agent to keep it; nothing was created or filed`)
      const { fileRelationshipPartner } = await import('@/lib/referrals/referral-record')
      const filed = await fileRelationshipPartner(supabase, {
        brokerageId: params.brokerageId, agentId: keeper,
        firstName: params.first_name ?? null, lastName: params.last_name ?? null,
        email: params.email ?? null, phone: params.phone ?? null, phoneSecondary: params.phone_secondary ?? null,
        // Lane FX-B (THE SPHERE KIND, m1591): a sphere ask files partner_type 'sphere' (the verdict's partnerType) — an agent the
        // person knows stays sphere (personal, never a fee) and the profession rides the note; a referral-partner ask files 'other'.
        partnerType: sphereRule.partner.partnerType ?? 'other',
        agreementType: sphereRule.partner.agreementType,
        notes: [`Filed by ${params.source} on ${new Date().toISOString().slice(0, 10)} as ${sphereRule.partner.kind === 'sphere' ? `sphere of influence ("${String(askedTypeSpelling ?? '').trim()}")` : 'a referral partner'}.`,
          sphereRule.partner.kind === 'sphere' && relationshipPartnerType(askedTypeSpelling) === 'real_estate_agent' ? SPHERE_AGENT_YOU_KNOW_NOTE : null,
          params.notes ?? null].filter(Boolean).join('\n'),
      })
      if (!sphereRule.contact) {
        throw Object.assign(new Error(sphereRule.reason ?? 'Filed as a partner — not a contact.'), { code: CAPTURE_ROUTED_TO_PARTNER, partnerId: filed.partnerId, partnerAction: filed.action })
      }
    }
    relationshipContactTags = sphereRule.contactTags
    typeTags = [...sphereRule.contactTags, ...(lifetimeAsk.declined ? [lifetimeAsk.declined.tag] : [])]
    if (sphereRule.reason) params = { ...params, notes: [params.notes ?? null, sphereRule.reason].filter(Boolean).join('\n') || null }
  }

  // ── Lead-conversion fast path ────────────────────────────────────────────
  // When a contact is being promoted from a lead record the lead was already
  // deduplicated and enriched. Skip directly to CREATE and skip enrichment
  // queue — the caller (contact-creator.ts) owns that data transfer.
  // Lane SP: a relationship ask never takes it — its identity was checked above and decides merge vs create.
  const isLeadConversion =
    (!!params.fromLeadId || LEAD_CONVERSION_SOURCES.has(params.source)) && params.staffCreate !== true && !relationshipAsk

  if (isLeadConversion) {
    const assignment = await resolveAgentForContact({
      brokerageId: params.brokerageId,
      ownerAgentId: ownerAgentHint,
      teamId: teamHint,
      source: params.source,
      // Wave 159 ZL — the client's own needs reach the assignment (ZIP → territory, then the them-first pick). Never a locale.
      propertyZipCode: params.zip_code ?? null, timeline: params.timeline ?? null,
      contactType: params.contact_type ?? null, propertyType: params.property_type ?? null,
      paidSource: params.paidSource ?? null,
      client: supabase,
    })
    if (!assignment.agentId) {
      throw new Error(
        `captureContact (lead-conversion): no eligible agent in brokerage ${params.brokerageId}`,
      )
    }

    const { data: created, error: createError } = await supabase
      .from('contacts')
      .insert({
        brokerage_id: params.brokerageId,
        agent_id: assignment.agentId, // agents.id
        first_name: params.first_name ?? null,
        last_name: params.last_name ?? null,
        email: params.email ?? null,
        phone: params.phone ?? null,
        phone_secondary: params.phone_secondary ?? null,
        address: params.address ?? null,
        city: params.city ?? null,
        state: params.state ?? null,
        zip_code: params.zip_code ?? null,
        mailing_address: params.mailing_address ?? null,
        mailing_city: params.mailing_city ?? null,
        mailing_state: params.mailing_state ?? null,
        mailing_zip: params.mailing_zip ?? null,
        ...(params.contact_type ? { contact_type: params.contact_type } : {}),
        ...(typeTags.length ? { tags: typeTags } : {}),
        ...(params.lead_temperature ? { lead_temperature: params.lead_temperature } : {}),
        ...(params.lender_status ? { lender_status: params.lender_status } : {}),
        ...columns.firstTouch, ...columns.situation, ...columns.createOnly,
        // Wave 159 (lane AL): STATED only — a default here read as their word to every reader (readers fall back at read time).
        preferred_channel: params.preferred_channel ?? null,
        source: params.source,
        tcpa_consent: params.tcpa_consent,
        tcpa_consent_date: params.tcpa_consent
          ? (params.tcpa_consent_date ?? new Date().toISOString())
          : null,
        isa_reengage_allowed: params.isa_reengage_allowed ?? true,
        dnc_status: false,
        notes: [params.fromLeadId ? `Promoted from lead ${params.fromLeadId}` : null, params.notes ?? null, lifetimeDeclineNote]
          .filter(Boolean).join('\n') || undefined,
        ...(params.language || params.metadata ? { metadata: { ...(params.metadata ?? {}), ...(params.language ? { captured_language: params.language } : {}) } } : {}),
      })
      .select('id')
      .single()

    if (createError || !created) {
      throw new Error(`Failed to create contact from lead: ${createError?.message ?? 'no data'}`)
    }

    await sentinelWrite(supabase as never, supabase.from('lifecycle_events').insert({
      brokerage_id: params.brokerageId,
      entity_type: 'contact',
      entity_id: created.id,
      event_type: KernelEvent.CONTACT_CAPTURED,
      metadata: { source: params.source, from_lead_id: params.fromLeadId ?? null },
    }), { table: "lifecycle_events", flow: "lifecycle_events_echo", reason: "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped" })

    // CLIENT WELCOME (concierge #1–2) — a new buyer/seller client gets the
    // gated warm-welcome + journey-map draft. Best-effort, never blocks capture.
    await bestEffortEffect('client welcome', () => welcome(supabase, {
      id: created.id, brokerageId: params.brokerageId,
      contactType: params.contact_type ?? null,
      firstName: params.first_name ?? null, lastName: params.last_name ?? null,
    }, { origin: params.welcomeOrigin }))

    return { contactId: created.id, action: 'created' }
  }

  // ── Dedup — only for direct public-form captures ─────────────────────────
  let candidates: Array<Record<string, any>> | null
  let unresolvedReason: string | null = null
  try {
    candidates = await findCaptureCandidates(supabase, params.brokerageId, params)
  } catch (e) {
    if (opts.onIdentityUnresolved !== 'create') throw e
    candidates = null
    unresolvedReason = e instanceof Error ? e.message : String(e)
  }

  // ── THE same-person verdict (bestCaptureMatch, at the end of this file) ──────────────────────────────────────────────
  // The scoring loop that stood here moved there (wave 159 round QZ), so a referral landing asks the SAME question before it
  // points at an existing contact (lib/referrals/referral-record.ts landReferredPerson). Wave 159 Dec 22 (lane RF, owner §6):
  // the verdict is an evidence model — match | new | ambiguous | unresolved — and only `match` merges. An AMBIGUOUS person (a
  // shared email under conflicting names, several plausible records) is still created — a valid capture is never lost — with
  // a candidate link on the new contact and an identity exception for the Data Steward; nothing is merged onto a guess.
  const identity = bestCaptureMatch(candidates, params)
  const { id: bestId, score: bestScore } = identity

  // ── MERGE path ───────────────────────────────────────────────────────────
  if (bestId !== null && identity.verdict === 'match') {
    // R2B-06: a caller without write reach over the match does not merge onto it (fail closed: a reach check that throws withholds).
    if (opts.mayMerge && !(await opts.mayMerge(bestId).catch(() => false))) {
      throw Object.assign(new Error('This person is already in the brokerage, on a record you cannot edit — not merged.'), { code: CAPTURE_MERGE_WITHHELD })
    }
    const existing = (candidates ?? []).find((x) => x.id === bestId)

    // Resolve agent to assign on merge if existing contact has none.
    // agents.id (NOT users.id) — contacts.agent_id is agents.id.
    let mergeAgentId: string | null = null
    if (!existing?.agent_id && !params.skipAutoAssign) {
      const assignment = await resolveAgentForContact({
        brokerageId: params.brokerageId,
        ownerAgentId: ownerAgentHint,
        teamId: teamHint,
        source: params.source,
        // Wave 159 ZL — the client's own needs reach the assignment (ZIP → territory, then the them-first pick). Never a locale.
        propertyZipCode: params.zip_code ?? null, timeline: params.timeline ?? null,
        contactType: params.contact_type ?? null, propertyType: params.property_type ?? null,
        paidSource: params.paidSource ?? null,
        client: supabase,
      })
      mergeAgentId = assignment.agentId
      if (!assignment.agentId && (paidStamp || params.parkWhenUnassignable)) await bellLeadDeskForParkedPaid(supabase, params.brokerageId, String(bestId), params.first_name ?? null, assignment.reason ?? assignment.method)
    }

    // Read-merge-write enrichment_profile so a landing-page disclosure (Article 16) is
    // conserved without clobbering existing enrichment (employer, income, …).
    const mergedEnrichmentProfile = params.enrichmentProfile
      ? { ...((existing?.enrichment_profile as Record<string, unknown> | null) ?? {}), ...params.enrichmentProfile }
      : null

    // Same read-merge-write shape for the intake-language capture: FILL-IF-EMPTY
    // only — a contact who already told us a language (or gave us one on an
    // earlier capture) keeps it; a retry never demotes a real answer to a guess.
    // Wave 148: the door's own metadata keys ride the same fill-if-empty rule.
    const existingMetadata = (existing?.metadata as Record<string, unknown> | null) ?? null
    const incomingMetadata: Record<string, unknown> = { ...(params.metadata ?? {}), ...(params.language ? { captured_language: params.language } : {}) }
    const metadataAdds = Object.fromEntries(Object.entries(incomingMetadata).filter(([k, v]) => v !== undefined && v !== null && (existingMetadata?.[k] === undefined || existingMetadata?.[k] === null)))
    const mergedMetadata = Object.keys(metadataAdds).length ? { ...(existingMetadata ?? {}), ...metadataAdds } : null

    // Data Steward lossless merge over the canonical identity/address fields:
    // existing (the surviving row) keeps its non-empty values, empties are filled
    // from the incoming capture, and a REAL conflict (both present, different) is
    // preserved as a notes line — never silently dropped (the old `existing || incoming`
    // merge discarded the incoming value whenever the column was already set).
    const MERGE_FIELDS = [
      'first_name', 'last_name', 'email', 'phone', 'phone_secondary',
      'address', 'city', 'state', 'zip_code',
      'mailing_address', 'mailing_city', 'mailing_state', 'mailing_zip',
      // Classification fields ride the same lossless semantics: fill-if-empty,
      // conflicting imported classification preserved in notes, never overwritten.
      'contact_type', 'lead_temperature', 'lender_status',
    ] as const
    const { merged: stewardMerged, conflicts } = mergeIdentityFields(
      {
        first_name: existing?.first_name, last_name: existing?.last_name,
        email: existing?.email, phone: existing?.phone,
        phone_secondary: existing?.phone_secondary,
        address: existing?.address, city: existing?.city,
        state: existing?.state, zip_code: existing?.zip_code,
        mailing_address: existing?.mailing_address, mailing_city: existing?.mailing_city,
        mailing_state: existing?.mailing_state, mailing_zip: existing?.mailing_zip,
        contact_type: existing?.contact_type, lead_temperature: existing?.lead_temperature,
        lender_status: existing?.lender_status,
      },
      {
        first_name: params.first_name, last_name: params.last_name,
        email: params.email, phone: params.phone,
        phone_secondary: params.phone_secondary,
        address: params.address, city: params.city,
        state: params.state, zip_code: params.zip_code,
        mailing_address: params.mailing_address, mailing_city: params.mailing_city,
        mailing_state: params.mailing_state, mailing_zip: params.mailing_zip,
        contact_type: params.contact_type, lead_temperature: params.lead_temperature,
        lender_status: params.lender_status,
      },
      MERGE_FIELDS,
    )
    // Wave 148: first-touch columns are FILL-IF-EMPTY silently (a later campaign never steals the first one's credit); the
    // person's SITUATION is fill-if-empty too, but a different stated answer is a real conflict and is kept in notes.
    const firstTouchFill = fillIfEmpty(existing, columns.firstTouch)
    const situationFill = fillIfEmpty(existing, columns.situation)
    // FIELD PROVENANCE IS A PER-FIELD MAP (wave 147, lane 147Z — merging the open-house kiosk onto C8 exposed this): the
    // shallow spread above REPLACED the stored field_provenance block wholesale, erasing every other field's recorded source,
    // and stamped this capture as the source of values the lossless merge KEPT from elsewhere. Layer the incoming stamps over
    // the prior block (the persistence door's rule — lib/enrichment/field-provenance-store.ts persistFieldProvenance), and only
    // for a field whose stored value IS the incoming one.
    if (mergedEnrichmentProfile) {
      const priorFp = (existing?.enrichment_profile as Record<string, unknown> | null)?.field_provenance
      const incomingFp = (params.enrichmentProfile as Record<string, unknown> | null | undefined)?.field_provenance
      if (incomingFp && typeof incomingFp === 'object') {
        const stored = { ...((existing as Record<string, unknown> | null) ?? {}), ...stewardMerged } as Record<string, unknown>
        const incoming = params as unknown as Record<string, unknown>
        const landed = Object.fromEntries(Object.entries(incomingFp as Record<string, unknown>).filter(([f]) =>
          !(f in stored) || stored[f] == null || String(stored[f]) === String(incoming[f] ?? '')))
        mergedEnrichmentProfile.field_provenance = { ...(priorFp && typeof priorFp === 'object' ? priorFp as Record<string, unknown> : {}), ...landed }
      }
    }
    const allConflicts = [...conflicts, ...situationFill.conflicts]
    const noteAdditions = [
      ...(allConflicts.length ? [`[merge ${new Date().toISOString().slice(0, 10)} via ${params.source}] ${allConflicts.join('; ')}`] : []),
      ...(params.notes ? [params.notes] : []),
      // A merge onto a person ALREADY stored as a lifetime customer needs no note — the type is theirs; only an unproven ask is said.
      ...(lifetimeDeclineNote && canonicalContactType(existing?.contact_type ?? null) !== LIFETIME_CUSTOMER_TYPE ? [lifetimeDeclineNote] : []),
    ]
    const mergedNotes = [existing?.notes, ...noteAdditions].filter(Boolean).join('\n')
    // Lane SP: the sphere rule ADMITTED the relationship onto this contact (it has bought or sold with us) — the 'sphere' tag
    // joins the stored tags (a union: nothing stored is dropped). Every other merge writes no tags, as before.
    const storedTags: string[] = Array.isArray(existing?.tags) ? existing.tags : []
    const relationshipTagsToAdd = (relationshipContactTags ?? []).filter((t) => !storedTags.includes(t))
    const mergedTags = relationshipTagsToAdd.length ? [...storedTags, ...relationshipTagsToAdd] : null

    // FAIL CLOSED (CLAUDE.md §4). This payload CARRIES TCPA CONSENT — it upgrades
    // an existing contact to consented (and moves preferred_channel to phone with
    // it) whenever the incoming capture ticked the box. supabase-js RESOLVES a
    // refused UPDATE, so this returned `{ action: 'merged' }` and emitted
    // CONTACT_DEDUP_MERGED for a merge that never landed — the consent, the notes,
    // the agent assignment, all of it. The CREATE path below already throws on
    // `createError`; the MERGE path now refuses the same way.
    // Wave 148: and COUNTED — an UPDATE that matches no row resolves exactly like one that landed (CLAUDE.md §3).
    const { data: mergedRows, error: mergeError } = await supabase
      .from('contacts')
      .update(unverifyChangedMailing(existing, {
        ...stewardMerged,
        ...firstTouchFill.patch,
        ...situationFill.patch,
        source: existing?.source || params.source,
        ...(mergedNotes ? { notes: mergedNotes } : {}),
        ...(mergedTags ? { tags: mergedTags } : {}),
        // Assign agent if not already set
        ...(mergeAgentId && !existing?.agent_id ? { agent_id: mergeAgentId } : {}),
        // Only upgrade preferred_channel if consent was just given
        preferred_channel: params.tcpa_consent
          ? (params.preferred_channel ?? existing?.preferred_channel)
          : existing?.preferred_channel,
        tcpa_consent: params.tcpa_consent ? true : existing?.tcpa_consent,
        tcpa_consent_date: params.tcpa_consent
          ? (params.tcpa_consent_date ?? new Date().toISOString())
          : existing?.tcpa_consent_date,
        ...(params.tcpa_consent && params.tcpa_consent_source ? { tcpa_consent_source: params.tcpa_consent_source } : {}),
        ...(params.tcpa_consent && params.tcpa_consent_text ? { tcpa_consent_text: params.tcpa_consent_text } : {}),
        ...(params.tcpa_consent && params.tcpa_consent_ip ? { tcpa_consent_ip: params.tcpa_consent_ip } : {}),
        ...(mergedEnrichmentProfile ? { enrichment_profile: mergedEnrichmentProfile } : {}),
        ...(mergedMetadata ? { metadata: mergedMetadata } : {}),
        updated_at: new Date().toISOString(),
      }))
      .eq('id', bestId)
      .eq('brokerage_id', params.brokerageId)
      .select('id')

    if (mergeError) {
      throw new Error(`Failed to merge contact ${bestId}: ${mergeError.message}`)
    }
    if (!Array.isArray(mergedRows) || mergedRows.length === 0) {
      throw new Error(`Failed to merge contact ${bestId}: the update matched no row in brokerage ${params.brokerageId}`)
    }
    const mergedId: string = bestId

    await sentinelWrite(supabase as never, supabase.from('lifecycle_events').insert({
      brokerage_id: params.brokerageId,
      entity_type: 'contact',
      entity_id: mergedId,
      event_type: KernelEvent.CONTACT_DEDUP_MERGED,
      metadata: { score: bestScore, source: params.source },
    }), { table: "lifecycle_events", flow: "lifecycle_events_echo", reason: "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped" })

    await bestEffortEffect('merge notification fan-out', () => notify({
      event: KernelEvent.CONTACT_DEDUP_MERGED,
      brokerageId: params.brokerageId,
      entityType: 'contact',
      entityId: mergedId,
    }))

    await bestEffortEffect('enrichment queue', () => enrich({ brokerageId: params.brokerageId, contactId: mergedId, client: supabase }))

    // NO SECOND WELCOME, NO SECOND INVITE on a merge (wave 148 — "no duplicate welcome/invite/follow-up"): the person is
    // already known; the welcome ledger (agent_client_messages, ensureClientWelcome) and the portal invite belong to the
    // contact's creation, which already happened.
    const mergedPerson = await recordCapturePersonEvidence(supabase, params, bestId, 'merged', bestScore)
    return { contactId: mergedId, action: 'merged', ...mergedPerson, identity: { verdict: identity.verdict, reasons: identity.reasons, candidateIds: identity.candidateIds } }
  }

  // ── CREATE path ──────────────────────────────────────────────────────────
  // Resolve owner via the assignment helper so the same precedence applies
  // (owner hint → solo-agent → assignment_rules → load-balance fallback).
  // contacts.agent_id is agents.id per migration 111.
  // skipAutoAssign: honor an explicit owner hint if present, else leave ownership unset
  // (NAR Article 16 — never auto-poach a represented buyer). Otherwise resolve normally.
  let createAgentId: string | null
  // ASSIGNMENT ATTRIBUTION (round 38): WHICH policy picked the owner (matched
  // assignment_rules row / fallback method) is recorded on the CONTACT_CAPTURED
  // event below — the Track-B twin of assignment_log.rule_id on the lead path,
  // so the assignment-policy outcomes rail can grade rule-routed form/import
  // contacts too. Recording starts here; nothing earlier is retro-attributed.
  // Wave 148: the creating user rides the same attribution (assignment provenance).
  let createAttribution: { method: string; rule_id: string | null; creator_user_id: string | null; reason?: string | null } | null = null
  let createPaidTeamId: string | null = null
  let parkedPaidNote: string | null = null
  if (params.skipAutoAssign) {
    createAgentId = ownerAgentHint ?? null
  } else {
    const createAssignment = await resolveAgentForContact({
      brokerageId: params.brokerageId,
      ownerAgentId: ownerAgentHint,
      teamId: teamHint,
      source: params.source,
      // Wave 159 ZL — the client's own needs reach the assignment (ZIP → territory, then the them-first pick). Never a locale.
      propertyZipCode: params.zip_code ?? null, timeline: params.timeline ?? null,
      contactType: params.contact_type ?? null, propertyType: params.property_type ?? null,
      paidSource: params.paidSource ?? null,
      client: supabase,
    })
    createPaidTeamId = createAssignment.paidTeamId ?? null
    // A PAID person is never thrown away for want of an agent: they are parked with the brokerage and the lead desk is told.
    if (!createAssignment.agentId && (paidStamp || params.parkWhenUnassignable)) parkedPaidNote = createAssignment.reason ?? createAssignment.method
    else if (!createAssignment.agentId) {
      throw new Error(
        `captureContact: no eligible agent in brokerage ${params.brokerageId}`,
      )
    }
    createAgentId = createAssignment.agentId
    const why = [createAssignment.reason ?? null, paidSkipNote].filter(Boolean).join('; ') || null
    createAttribution = { method: createAssignment.method, rule_id: createAssignment.ruleId ?? null, creator_user_id: params.creatorUserId ?? null, ...(why ? { reason: why } : {}) }
  }

  const { data: created, error: createError } = await supabase
    .from('contacts')
    .insert({
      brokerage_id: params.brokerageId,
      agent_id: createAgentId, // agents.id (null when skipAutoAssign + no owner hint)
      first_name: params.first_name ?? null,
      last_name: params.last_name ?? null,
      email: params.email ?? null,
      phone: params.phone ?? null,
      phone_secondary: params.phone_secondary ?? null,
      address: params.address ?? null,
      city: params.city ?? null,
      state: params.state ?? null,
      zip_code: params.zip_code ?? null,
      mailing_address: params.mailing_address ?? null,
      mailing_city: params.mailing_city ?? null,
      mailing_state: params.mailing_state ?? null,
      mailing_zip: params.mailing_zip ?? null,
      ...(params.notes || lifetimeDeclineNote ? { notes: [params.notes ?? null, lifetimeDeclineNote].filter(Boolean).join('\n') } : {}),
      ...(params.contact_type ? { contact_type: params.contact_type } : {}),
      ...(typeTags.length ? { tags: typeTags } : {}),
      ...(params.lead_temperature ? { lead_temperature: params.lead_temperature } : {}),
      ...(params.lender_status ? { lender_status: params.lender_status } : {}),
      ...columns.firstTouch, ...columns.situation, ...columns.createOnly,
      ...(createPaidTeamId ? { team_id: createPaidTeamId } : {}),
      // Wave 159 (lane AL): STATED only — never a default from consent; readers that need a channel derive it at read time.
      preferred_channel: params.preferred_channel ?? null,
      source: params.source,
      tcpa_consent: params.tcpa_consent,
      tcpa_consent_date: params.tcpa_consent
        ? (params.tcpa_consent_date ?? new Date().toISOString())
        : null,
      ...(params.tcpa_consent && params.tcpa_consent_source ? { tcpa_consent_source: params.tcpa_consent_source } : {}),
      ...(params.tcpa_consent && params.tcpa_consent_text ? { tcpa_consent_text: params.tcpa_consent_text } : {}),
      ...(params.tcpa_consent && params.tcpa_consent_ip ? { tcpa_consent_ip: params.tcpa_consent_ip } : {}),
      ...(params.enrichmentProfile ? { enrichment_profile: params.enrichmentProfile } : {}),
      ...(params.language || params.metadata ? { metadata: { ...(params.metadata ?? {}), ...(params.language ? { captured_language: params.language } : {}) } } : {}),
      isa_reengage_allowed: params.isa_reengage_allowed ?? true,
      dnc_status: false,
    })
    .select('id')
    .single()

  if (createError || !created) {
    throw new Error(
      `Failed to create contact: ${createError?.message ?? 'no data returned'}`,
    )
  }

  const contactId = created.id
  if (parkedPaidNote) await bellLeadDeskForParkedPaid(supabase, params.brokerageId, contactId, params.first_name ?? null, parkedPaidNote)

  await sentinelWrite(supabase as never, supabase.from('lifecycle_events').insert({
    brokerage_id: params.brokerageId,
    entity_type: 'contact',
    entity_id: contactId,
    event_type: KernelEvent.CONTACT_CAPTURED,
    metadata: {
      source: params.source,
      ...(createAttribution ? { assignment: createAttribution } : {}),
    },
  }), { table: "lifecycle_events", flow: "lifecycle_events_echo", reason: "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped" })

  await bestEffortEffect('capture notification fan-out', () => notify({
    event: KernelEvent.CONTACT_CAPTURED,
    brokerageId: params.brokerageId,
    entityType: 'contact',
    entityId: contactId,
    // R-06 round 3 (law 5): the capture's SOURCE rides the event, so the reactor's enrichment receipt names what initiated it.
    metadata: { source: params.source ?? null },
  }))

  // Warm-capture portal invite. These sources are self-provided / consented (web_form / qr_scan /
  // business_card / widget / open_house / home_value_form / showing_request — NOT in
  // LEAD_CONVERSION_SOURCES, which are invited via handleLeadAssigned). Resolve the assigned agent's
  // users.id to attribute the invite; the core compliance-gates the OTP email on
  // email_opt_out / email_unsubscribed. Best-effort — never block contact creation.
  // Skipped when there is no owning agent (skipAutoAssign + no hint, e.g. a represented
  // buyer): there is no agent to attribute the invite to, and we must not invite them
  // into the listing agent's portal.
  //
  // WAVE 150 (lane 150PU, canary 4 — "portal invitation immediate, welcome video asynchronous"): the invite runs FIRST, the
  // moment the contact exists. It used to wait behind the welcome (a model-drafted letter) and the enrichment queue, so the
  // person's portal waited on an LLM. The grant is idempotent (one invite per contact, portal_contact_invites UNIQUE), so the
  // welcome's own ensurePortalAccess afterwards re-reads the same row. The owning agent's read is READ (it was
  // `const { data: agentRow }` — a refused read silently skipped the invite and nobody was told).
  try {
    const agentRead = createAgentId
      ? await supabase.from('agents').select('user_id').eq('id', createAgentId).maybeSingle()
      : { data: null, error: null }
    if (agentRead.error) console.error(`[captureContact] portal invite NOT sent for contact ${contactId}: the owning agent read was refused (${agentRead.error.message})`)
    const agentRow = agentRead.data as { user_id?: string | null } | null
    if (agentRow?.user_id) {
      // ONE EMAIL, HERE TOO. `ensureClientWelcome` ran a few lines above and, for
      // any contact type a manager picks up, it has already granted portal access
      // (sendMagicLink: false) and sent an agent-signed welcome carrying the portal
      // door. Re-inviting with the OTP mail armed put a SECOND, generic email on top
      // of it — the same duplicate the conversion lanes were carrying, and the
      // owner's them-first ruling forbids the generic one specifically. The invite
      // row itself is still (re)created either way: the grant and the email are
      // different things.
      //
      // ARMED BY EXACTLY THE COMPLEMENT of resolveWelcomeManagers — an EMPTY manager
      // set means no agent-signed welcome exists to carry the door, so the magic
      // link is the only thing that will ever tell this contact their portal is
      // there. One function decides on both lanes (§6).
      const { resolveWelcomeManagers } = await import('@/lib/kernel/client-welcome')
      await portalInvite({
        contactId,
        agentUserId: agentRow.user_id,
        sendMagicLink: resolveWelcomeManagers(params.contact_type ?? null).length === 0,
      })
    }
  } catch (err) {
    console.error('[captureContact] portal invite failed (non-fatal):', err)
  }

  // CLIENT WELCOME (concierge #1–2) — same gated draft on the direct-capture
  // path. Best-effort, never blocks capture. Idempotent per contact (the welcome
  // ledger), so a door that also hands off to deliverConversionWelcome cannot send two.
  await bestEffortEffect('client welcome', () => welcome(supabase, {
    id: contactId, brokerageId: params.brokerageId,
    contactType: params.contact_type ?? null,
    firstName: params.first_name ?? null, lastName: params.last_name ?? null,
  }, { origin: params.welcomeOrigin }))

  // TOMBSTONE (wave 159, lane 159T, R-06 round 2): the CREATE path queued enrichment HERE, directly, AND emitted
  // CONTACT_CAPTURED above, which the reactor enqueues again — two entry points for one "a new contact is enriched". The
  // direct enqueue is removed from this path (`enqueue: false`: the effect still SCORES). The ONE entry point is the
  // reactor's contact-create branch: SURVIVOR lib/kernel/event-reactor.ts:407 (`queueContactEnrichment({ … triggerType:
  // "contact_captured" … })`), reached through the `notify` fan-out above. When the reactor is held (platform halt / tenant
  // pause) or fails, the contact still exists — every write above landed first — and the nightly net
  // (contact-enrichment-core.ts listUnenrichedContacts) collects it. The MERGE path (a duplicate submission) emits no
  // CONTACT_CAPTURED, so its own enqueue stays there: one entry per capture either way.
  await bestEffortEffect('enrichment queue', () => enrich({ brokerageId: params.brokerageId, contactId, client: supabase, enqueue: false }))

  // THE PORTAL WELCOME VIDEO — LAST, and only for a contact with an owning agent (the video is that agent's). The spine
  // drafts and renders out of band; the person already has their portal and their welcome. A refusal (no avatar on file,
  // an excluded contact type) is a warning, never a failed capture.
  if (createAgentId) {
    const agentIdForVideo = createAgentId
    await bestEffortEffect('portal welcome video', () => welcomeVideo(supabase, { contactId, agentId: agentIdForVideo, brokerageId: params.brokerageId, origin: params.welcomeOrigin }))
  }

  // AN AMBIGUOUS PERSON (lane RF, owner §6): the contact stands, the possible duplicates are LINKED as candidates and the Data
  // Steward is told — never merged, never closed, and the other record's details never echoed (ids only).
  if (identity.verdict === 'ambiguous' || identity.verdict === 'unresolved') {
    if (unresolvedReason) console.warn(`[captureContact] identity unresolved — contact ${contactId} created, nothing merged: ${unresolvedReason}`)
    const review = await recordIdentityReview(supabase, {
      brokerageId: params.brokerageId, entity: { type: 'contact', id: contactId }, verdict: identity.verdict, reasons: identity.reasons,
      candidates: identity.candidateIds.map((id) => ({ type: 'contact' as const, id })), source: String(params.source ?? 'capture'),
    })
    for (const w of review.warnings) console.warn(`[captureContact] ${w}`)
  }

  const createdPerson = await recordCapturePersonEvidence(supabase, params, contactId, 'created', 1)
  return { contactId, action: 'created', ...createdPerson, identity: { verdict: identity.verdict, reasons: identity.reasons, candidateIds: identity.candidateIds } }
}

// ═════════════════════════════════════════════════════════════════════════════
// CONTRACT C8 — THE CONSENTED SUBMISSION (wave 147, lane 147A; owner ruling 1, 2026-10-31)
// ═════════════════════════════════════════════════════════════════════════════
//
// OWNER RULING, verbatim: "When a person enters their info on a form, etc. there is a consent box so these need to go in as a
// contact not a lead." An identifiable person who submits WITH the applicable consent is deduplicated onto the canonical
// Contact directly; the consent wording, timestamp, source, channel, permitted purposes and tenant are recorded; no intermediate
// lead exists for qualification. Anonymous, purchased or mined records keep the raw-lead / lead identity gates
// (lib/kernel/scraping.ts ingestRawSourceBatch → lib/lead-pipeline/canonical-lead-eligibility.ts) — this door REFUSES them with
// `route: 'raw_pipeline'` rather than minting a contact from a fragment.
//
// THE ONE SURVIVOR IS captureContact (above) — the public-capture dedup verdict 14 doors already call, with person identity,
// the welcome (ensureClientWelcome, wave 146C), the portal invite and the enrichment queue wired ONCE inside. C8 is the contract
// AROUND it, not a second pipeline:
//
//   tenant (the verified form owner — a forged body names a form, never a tenant) → identifiable? → idempotency key (tenant ×
//   identity × consent evidence) → withActionLedger `contact.consented_intake.record` (a replay re-reads, never re-acts) →
//   captureContact (dedupe → Contact upsert → welcome → enrichment queue → person evidence) → completeConsentedIntake: the
//   consent record (m889 scope through THE one consent writer), any same-person open LEAD in the tenant closed onto the contact
//   (the C2 boundary: communication ends in the lead table), emitKernelEvent(contact_consented_intake), the AI ISA desk told on
//   the bus (publishManagerSignal contact_consented_intake).
//
// WAVE 148 (lane 148B — owner ruling 4, "all seven doors that create contacts need to be on the same door"): the two doors that
// kept their OWN upsert in wave 147 (lib/kernel/lead-magnets.ts captureFormSubmission, lib/ads/ad-lead-intake.ts
// ingestConsentedAdLead) and the seven that inserted contacts their own way are all on this door now. The blocker — captureContact
// minted its own service client — is closed by the INJECTED-CLIENT CONTRACT (CaptureContactOptions.client / .effects): the
// capture rides the client the door gated with. completeConsentedIntake stays exported as the record half C8 runs.

/** The tables a consented form can be OWNED by — the tenant is read off the owning row, never taken from the body. */
// open_house_events (wave 147, lane 147Z): the kiosk sign-in's owning row — the event carries the tenant the attendee is filed under.
const CONSENT_FORM_OWNER_TABLES = ['lead_capture_forms', 'qr_codes', 'embed_widgets', 'chat_sessions', 'listings', 'agents', 'open_house_events'] as const
export type ConsentFormOwnerTable = (typeof CONSENT_FORM_OWNER_TABLES)[number]

/** One consent box on the submission. `family` is the box's channel family: 'phone' (TCPA — calls + texts) or 'email'. */
export interface ConsentGrantInput {
  /** 'phone' (TCPA — calls + texts), 'email', or 'mail' (direct mail — wave 148, the C15 component's fourth channel). */
  family: 'phone' | 'email' | 'mail'
  given: boolean
  /**
   * Wave 148 (C15): which BOX of the one consent component this grant is — 'service_delivery' or 'marketing'. Two boxes of
   * the same family (a service-delivery phone consent AND a marketing-text consent) are two consents with two wordings and
   * two purpose sets; the slot keeps their idempotency keys apart so the second is never replayed as the first.
   */
  slot?: string | null
  /** The exact wording the person saw beside the box. Null only when the door genuinely cannot say (recorded as unrecorded). */
  text: string | null
  /** The door's own version label for that wording (e.g. 'qr_landing:2026-10'). */
  textVersion?: string | null
  /** What the form itself offered (added to the purposes the wording names). */
  purposes?: readonly ConsentPurpose[]
  /**
   * Only for wording that REFERS to the methods the person provided ("…via the contact methods I provided") instead of naming
   * channels: the door names the channels those methods are. Otherwise omitted — the channels are what the wording names.
   */
  channels?: readonly ConsentChannel[]
  /**
   * WAVE 159 ROUND Y (Y9, addendum §4): what THIS box's row stores beside the door's evidence — which box, its unchecked → checked
   * event, the business it names and the purpose (C15 consentGrantsFor). Merged into the consent row's evidence, never trusted
   * over the server's own capture time or tenant.
   */
  evidence?: Readonly<Record<string, unknown>>
}

export interface ConsentedIntakeEvidence {
  /** When the person submitted (the submission's own time). Defaults to now. */
  capturedAt?: string | null
  /** The intake channel — 'web_form' | 'qr' | 'embed' | 'chat_widget' | 'landing_page' | 'portal_inquiry' | 'ad_form' | 'lead_magnet' | … */
  channel: string
  sourceUrl?: string | null
  /** The evidence pointer: ip, user agent, form / submission / session / QR id. A provider's own submission id goes in
   *  `submission_ref` and makes a webhook retry hit the same idempotency key exactly. */
  evidence: Record<string, unknown>
  /** The row that OWNS the form — its brokerage_id must equal the capture's tenant (cross-tenant refusal). */
  formOwner?: { table: ConsentFormOwnerTable; id: string } | null
  /**
   * Wave 148: the consent's SOURCE label when it differs from the contact's `source` (a lead magnet's contact source is the
   * arrival — 'landing_page' / 'website' — while its consent source has always been 'lead_magnet'). Default: params.source.
   */
  consentSource?: string | null
}

export type ConsentedIntakeParams =
  Omit<CaptureContactParams, 'tcpa_consent' | 'tcpa_consent_date' | 'tcpa_consent_text' | 'tcpa_consent_source'> & {
    consents: readonly ConsentGrantInput[]
    intake: ConsentedIntakeEvidence
  }

export type ConsentedIntakeRefusal = 'not_identifiable' | 'cross_tenant_form' | 'form_not_found' | 'form_owner_unreadable' | 'ledger_refused' | 'in_flight' | 'capture_failed'

export interface ConsentedIntakeResult {
  ok: boolean
  refused?: ConsentedIntakeRefusal
  reason?: string
  /** Set on a not_identifiable refusal: the record belongs in the raw pipeline (dedup → enrich → dedup → lead gate). */
  route?: 'raw_pipeline'
  /** The same submission was already recorded — nothing was re-done (no second contact, consent, welcome or signal). */
  replay?: boolean
  contactId?: string
  action?: 'created' | 'merged'
  personId?: string | null
  consentEventIds: { phone: string | null; email: string | null }
  /** Wave 148 (C15): every consent row written, keyed `<family>` or `<family>:<slot>` (the component writes one per box). */
  consentEventIdsBySlot?: Record<string, string | null>
  idempotencyKey?: string
  /** The open same-person leads in this tenant the intake closed onto the contact (leads.contact_id stamped). */
  leadsClosed: string[]
  /** Enrichment evidence: a pending / processing lead_enrichment_queue row exists for the contact after the capture. */
  enrichmentQueued?: boolean
  signalId?: string | null
  eventEmitted?: boolean
  /** False when the m889 scope columns were absent and the legacy consent row was written instead. */
  scopeStored?: boolean
  warnings: string[]
}

type IntakeClient = { from: (table: string) => any; rpc?: (...a: any[]) => any }

/** PURE — the identity half of the idempotency key: normalised email, else phone digits. */
function consentedIntakeIdentityKey(p: { email?: string | null; phone?: string | null }): string | null {
  const email = (p.email ?? '').trim().toLowerCase()
  if (email) return `e:${email}`
  const digits = (p.phone ?? '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '')
  return digits ? `p:${digits}` : null
}

/**
 * PURE — one consent per (tenant, identity, consent evidence). The evidence part is the provider's own submission reference
 * when the door has one (a webhook retry carries it verbatim), else the submission time; plus every box's family, answer and
 * wording hash, so a different box or different wording is a different consent.
 */
function consentedIntakeIdempotencyKey(input: {
  brokerageId: string
  identityKey: string
  source: string
  consents: readonly ConsentGrantInput[]
  submissionRef?: string | null
  capturedAt: string
}): string {
  const grants = [...input.consents]
    .map((g) => `${g.family}${g.slot ? `/${g.slot}` : ''}:${g.given ? 1 : 0}:${consentTextHash(g.text) ?? 'unrecorded'}`)
    .sort()
    .join('|')
  const evidence = (input.submissionRef ?? '').trim() || input.capturedAt
  return 'c8:' + createHash('sha256').update([input.brokerageId, input.identityKey, input.source, grants, evidence].join('§')).digest('hex').slice(0, 40)
}

/** Read the owning row's tenant. Fail closed: unreadable is a refusal, a different tenant is a refusal. */
async function verifyFormOwner(
  svc: IntakeClient, brokerageId: string, owner: { table: ConsentFormOwnerTable; id: string },
): Promise<{ ok: true } | { ok: false; refused: ConsentedIntakeRefusal; reason: string }> {
  if (!(CONSENT_FORM_OWNER_TABLES as readonly string[]).includes(owner.table)) {
    return { ok: false, refused: 'form_owner_unreadable', reason: `form owner table ${owner.table} is not a consent-form owner` }
  }
  const { data, error } = await svc.from(owner.table).select('id, brokerage_id').eq('id', owner.id).maybeSingle()
  if (error) return { ok: false, refused: 'form_owner_unreadable', reason: `form owner read refused: ${error.message}` }
  if (!data) return { ok: false, refused: 'form_not_found', reason: `${owner.table} ${owner.id} not found` }
  const ownerTenant = (data as { brokerage_id?: string | null }).brokerage_id ?? null
  if (!ownerTenant || ownerTenant !== brokerageId) {
    return { ok: false, refused: 'cross_tenant_form', reason: `${owner.table} ${owner.id} belongs to another tenant — a form owned by one brokerage never creates a contact in another` }
  }
  return { ok: true }
}

/** Did THIS request carry Global Privacy Control? (No request — a cron, a script — is "no signal", never a guess.) */
async function consentedRequestSentGpc(): Promise<boolean> {
  try {
    const { headers } = await import('next/headers')
    const { readGpcSignal } = await import('@/lib/lead-intelligence/visitor-identity-resolver')
    return readGpcSignal(await headers())
  } catch {
    return false
  }
}

/** The network address (first x-forwarded-for hop, else x-real-ip) and browser of THIS request, filled into the intake evidence
 *  only where the door recorded none. No request scope → the params unchanged. */
async function withRequestClientEvidence(params: ConsentedIntakeParams): Promise<ConsentedIntakeParams> {
  const ev = params.intake.evidence ?? {}
  const needIp = typeof ev.ip !== 'string', needUa = typeof ev.user_agent !== 'string'
  if (!needIp && !needUa) return params
  try {
    const { headers } = await import('next/headers')
    const h = await headers()
    const ip = (h.get('x-forwarded-for')?.split(',')[0] ?? h.get('x-real-ip') ?? '').trim().slice(0, 64) || null
    const ua = (h.get('user-agent') ?? '').trim().slice(0, 500) || null
    if (!(needIp && ip) && !(needUa && ua)) return params
    return { ...params, intake: { ...params.intake, evidence: { ...ev, ...(needIp && ip ? { ip } : {}), ...(needUa && ua ? { user_agent: ua } : {}), client_evidence_from: 'this request' } } }
  } catch {
    return params
  }
}

/** PURE — the 10-digit NANP form of a phone (a leading 1 dropped), or null when it is not one. */
function tenDigitPhone(p: string | null | undefined): string | null {
  const d = String(p ?? '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '')
  return d.length === 10 ? d : null
}


/**
 * THE one lead-closure loop: each open lead is carried and linked onto the contact (carryLeadHistoryToContact), marked
 * inactive (deactivateLead — owner: "old lead needs to be marked as unactive"), and a referral that named it as
 * referred_lead_id now names the contact too, so the referral pipeline follows the person. Two callers: the consented
 * capture's step (b) below (a lead who fills out a form), and lib/referrals/referral-record.ts promoteReferralLeadOnDirectContact (a referred lead who
 * contacts the agent directly). A refusal is a warning; it never throws and never undoes the contact.
 * CALLERS PASS ONLY CONFIRMED LEADS (wave 159 Dec 22, lane RF): every caller asks THE identity verdict first
 * (confirmOpenLeadsForPerson / bestCaptureMatch) — this loop closes what it is given and never judges identity itself.
 * BOTH PHONES CARRIED (owner §5 step 3, "history and both phones carried"): a phone the lead holds and the contact does not is
 * filled onto the contact — fill-if-empty only, never overwriting an identifier the contact already holds.
 */
export async function closeLeadsOntoContact(
  svc: IntakeClient,
  input: { brokerageId: string; contactId: string; leadIds: string[] },
): Promise<{ closed: string[]; warnings: string[] }> {
  const out = { closed: [] as string[], warnings: [] as string[] }
  const ids = [...new Set(input.leadIds.filter(Boolean))]
  if (ids.length === 0) return out
  const { carryLeadHistoryToContact } = await import('@/lib/contact-promotion/history-carry')
  const { deactivateLead } = await import('@/lib/contact-promotion/lead-deactivator')
  for (const leadId of ids) {
    const carried = await carryLeadHistoryToContact(svc, { leadId, contactId: input.contactId, brokerageId: input.brokerageId })
    if (!carried.linked) { out.warnings.push(`lead ${leadId} NOT closed onto the contact: ${carried.warnings.join('; ')}`); continue }
    const off = await deactivateLead(svc, leadId)
    if (!off.success) out.warnings.push(`lead ${leadId} linked but not deactivated: ${off.error ?? 'unknown'}`)
    out.closed.push(leadId)
    const { error } = await svc.from('referrals').update({ referred_contact_id: input.contactId })
      .eq('brokerage_id', input.brokerageId).eq('referred_lead_id', leadId).is('referred_contact_id', null)
    if (error) out.warnings.push(`referral for lead ${leadId} not re-pointed at the contact: ${error.message}`)
    out.warnings.push(...await carryLeadPhonesOntoContact(svc, { brokerageId: input.brokerageId, contactId: input.contactId, leadId }))
  }
  return out
}

/** Fill-if-empty: the closed lead's phones land on the contact's empty phone slots (the primary first). Warnings only. */
async function carryLeadPhonesOntoContact(svc: IntakeClient, p: { brokerageId: string; contactId: string; leadId: string }): Promise<string[]> {
  const { data: lead, error: leadErr } = await svc.from('leads').select('phone, phone_secondary').eq('id', p.leadId).eq('brokerage_id', p.brokerageId).maybeSingle()
  if (leadErr) return [`lead ${p.leadId} phones not carried (lead read refused: ${leadErr.message})`]
  const { data: contact, error: cErr } = await svc.from('contacts').select('phone, phone_secondary').eq('id', p.contactId).eq('brokerage_id', p.brokerageId).maybeSingle()
  if (cErr) return [`lead ${p.leadId} phones not carried (contact read refused: ${cErr.message})`]
  if (!lead || !contact) return []
  const l = lead as { phone?: string | null; phone_secondary?: string | null }
  const c = contact as { phone?: string | null; phone_secondary?: string | null }
  const held = new Set([tenDigitPhone(c.phone), tenDigitPhone(c.phone_secondary)].filter((d): d is string => !!d))
  const incoming = [l.phone, l.phone_secondary].filter((x): x is string => !!String(x ?? '').trim() && !!tenDigitPhone(x) && !held.has(tenDigitPhone(x)!))
  const patch: Record<string, string> = {}
  for (const ph of incoming) {
    if (!String(c.phone ?? '').trim() && !patch.phone) patch.phone = ph
    else if (!String(c.phone_secondary ?? '').trim() && !patch.phone_secondary) patch.phone_secondary = ph
  }
  if (!Object.keys(patch).length) return []
  const { data: rows, error } = await svc.from('contacts').update(patch).eq('id', p.contactId).eq('brokerage_id', p.brokerageId).select('id')
  if (error) return [`lead ${p.leadId} phones not carried onto the contact: ${error.message}`]
  if (!Array.isArray(rows) || rows.length === 0) return [`lead ${p.leadId} phones not carried: the contact update matched no row`]
  return []
}

/**
 * THE CONFIRMED OPEN LEADS of a person — the C2 finder narrows (findOpenLeadsForPerson: every email, both phones, either side),
 * then THE identity verdict judges each candidate against the person (judgeSamePerson). Wave 159 Dec 22 (lane RF, owner §6):
 * the finder used to BE the verdict, so a household member who shared the phone had their lead closed onto someone else.
 *   matched   — each lead whose evidence says it IS this person (closable);
 *   ambiguous — possible duplicates (a shared email under conflicting names, a phone with no name to compare) — linked for
 *               review, never closed;
 *   unresolved — a candidate read was refused: nothing is confirmed and nothing may be closed on it.
 * Leads judged a different person (a shared phone under another name) appear in neither list — they stay open, untouched.
 */
export async function confirmOpenLeadsForPerson(
  svc: IntakeClient,
  input: { brokerageId: string; person: IdentityPerson; emails?: ReadonlyArray<string | null | undefined>; phones?: ReadonlyArray<string | null | undefined> },
): Promise<{ matched: string[]; ambiguous: string[]; unresolved: boolean; warnings: string[] }> {
  const out = { matched: [] as string[], ambiguous: [] as string[], unresolved: false, warnings: [] as string[] }
  const found = await findOpenLeadsForPerson(svc, {
    brokerageId: input.brokerageId,
    emails: [input.person.email, ...(input.emails ?? [])],
    phones: [input.person.phone, input.person.phone_secondary, ...(input.phones ?? [])],
  })
  out.warnings.push(...found.warnings)
  if (found.warnings.some((w) => /refused/.test(w))) out.unresolved = true
  if (found.ids.length === 0) return out
  const { data: rows, error } = await svc.from('leads').select('id, first_name, last_name, email, phone, phone_secondary')
    .eq('brokerage_id', input.brokerageId).is('contact_id', null).in('id', found.ids)
  if (error) { out.unresolved = true; out.warnings.push(`open-lead identity read refused (no lead closed): ${error.message}`); return out }
  for (const row of (rows ?? []) as Array<Record<string, any>>) {
    const j = judgeSamePerson(input.person, row)
    if (j.verdict === 'match') out.matched.push(String(row.id))
    else if (j.verdict === 'ambiguous') out.ambiguous.push(String(row.id))
  }
  if (out.unresolved) { out.ambiguous.push(...out.matched); out.matched = [] }
  return out
}

/**
 * AN IDENTITY REVIEW — the Data Steward's exception for a person the verdict could not settle (ambiguous / unresolved). The
 * candidate link rides the CONTACT's own metadata (`identity_review`: verdict, reasons, candidate ids, source, when) and the
 * exception is published on the governed bus (identity_review_escalated, data_steward → ai_isa: the Arbiter clarifies before
 * any outreach). IDS ONLY — never another person's name, email or phone (IR-L1). Best-effort: a refusal is a warning.
 */
export async function recordIdentityReview(
  svc: CaptureClient,
  p: {
    brokerageId: string
    entity: { type: 'contact' | 'lead'; id: string }
    verdict: 'ambiguous' | 'unresolved'
    reasons: string[]
    candidates: Array<{ type: 'contact' | 'lead'; id: string }>
    source: string
  },
): Promise<{ signalId: string | null; warnings: string[] }> {
  const warnings: string[] = []
  const review = { verdict: p.verdict, reasons: p.reasons, candidates: p.candidates, source: p.source, recorded_at: new Date().toISOString() }
  if (p.entity.type === 'contact') {
    try {
      const { data: row, error } = await svc.from('contacts').select('metadata').eq('id', p.entity.id).eq('brokerage_id', p.brokerageId).maybeSingle()
      if (error) warnings.push(`identity review not linked on the contact (read refused: ${error.message})`)
      else if (row) {
        const prior = ((row as { metadata?: Record<string, unknown> | null }).metadata ?? {}) as Record<string, unknown>
        const { data: up, error: upErr } = await svc.from('contacts').update({ metadata: { ...prior, identity_review: review } })
          .eq('id', p.entity.id).eq('brokerage_id', p.brokerageId).select('id')
        if (upErr) warnings.push(`identity review not linked on the contact: ${upErr.message}`)
        else if (!Array.isArray(up) || up.length === 0) warnings.push('identity review not linked: the contact update matched no row')
      }
    } catch (e) {
      warnings.push(`identity review link threw: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  let signalId: string | null = null
  try {
    const { publishManagerSignal } = await import('@/lib/kernel/manager-signals')
    const sig = await publishManagerSignal({
      brokerageId: p.brokerageId, fromManager: 'data_steward', toManager: 'ai_isa', signalType: 'identity_review_escalated',
      message: p.verdict === 'unresolved'
        ? 'Identity could not be checked (a record read was refused) — the intake is kept; nothing was merged or closed. Retry the check before any outreach.'
        : `Possible duplicate person (${p.candidates.length} candidate record${p.candidates.length === 1 ? '' : 's'}) — kept separate; nothing was merged or closed. Clarify before outreach; never reveal the other record.`,
      entityType: p.entity.type, entityId: p.entity.id, contactId: p.entity.type === 'contact' ? p.entity.id : null,
      payload: review,
    }, svc as never)
    signalId = sig.ok ? sig.signalId ?? null : null
    if (!sig.ok) warnings.push(`identity review not published: ${sig.reason ?? 'unknown'}`)
  } catch (e) {
    warnings.push(`identity review publish threw: ${e instanceof Error ? e.message : String(e)}`)
  }
  return { signalId, warnings }
}

/**
 * THE C2 CANDIDATE FINDER — the OPEN leads (contact_id NULL) in this brokerage that share an email or a phone with the person,
 * so a lead who fills out a form can be closed onto the contact (owner, 2026-12-21: "when a lead fills out one of the forms, they
 * should be classified as a contact not a lead"; 2026-12: "phones should be included if they both are listed"). CANDIDATES ONLY
 * (wave 159 Dec 22, lane RF, owner §6: "Finding a candidate is distinct from proving that the record refers to the same
 * person"): nothing closes on this list — confirmOpenLeadsForPerson above asks the identity verdict of each.
 *   - email: case-insensitive (the contact dedupe's own escape), confirmed exactly here;
 *   - phone: leads.phone_digits is a GENERATED all-digits column, so "+1 555…" is stored as 11 digits — both forms match;
 *   - the lead's phone_secondary has no digits column: an in-order digit pattern narrows it and the digits are confirmed here.
 * Never throws: a refused read is a warning and closes nothing (the contact is unaffected).
 */
export async function findOpenLeadsForPerson(
  svc: IntakeClient,
  input: { brokerageId: string; emails: ReadonlyArray<string | null | undefined>; phones: ReadonlyArray<string | null | undefined> },
): Promise<{ ids: string[]; warnings: string[] }> {
  const ids = new Set<string>()
  const warnings: string[] = []
  const emails = [...new Set(input.emails.map((e) => String(e ?? '').trim().toLowerCase()).filter((e) => e.includes('@')))]
  const phones = [...new Set(input.phones.map(tenDigitPhone).filter((d): d is string => d !== null))]
  for (const e of emails) {
    const { data, error } = await svc.from('leads').select('id, email').eq('brokerage_id', input.brokerageId).is('contact_id', null)
      .ilike('email', e.replace(/[\\%_]/g, (c) => `\\${c}`)).limit(5)
    if (error) { warnings.push(`open-lead email read refused (no lead closed by email): ${error.message}`); continue }
    for (const r of (data ?? []) as Array<{ id: string; email: string | null }>) if ((r.email ?? '').trim().toLowerCase() === e) ids.add(r.id)
  }
  if (phones.length) {
    const { data, error } = await svc.from('leads').select('id').eq('brokerage_id', input.brokerageId).is('contact_id', null)
      .in('phone_digits', [...phones, ...phones.map((d) => `1${d}`)]).limit(10)
    if (error) warnings.push(`open-lead phone read refused (no lead closed by phone): ${error.message}`)
    for (const r of (data ?? []) as Array<{ id: string }>) ids.add(r.id)
    for (const d of phones) {
      const { data: sec, error: secErr } = await svc.from('leads').select('id, phone_secondary').eq('brokerage_id', input.brokerageId)
        .is('contact_id', null).ilike('phone_secondary', `%${d.split('').join('%')}`).limit(5)
      if (secErr) { warnings.push(`open-lead secondary-phone read refused: ${secErr.message}`); continue }
      for (const r of (sec ?? []) as Array<{ id: string; phone_secondary: string | null }>) if (tenDigitPhone(r.phone_secondary) === d) ids.add(r.id)
    }
  }
  return { ids: [...ids], warnings }
}

/**
 * THE C8 ENTRY. Every consented public door calls this (the door census is in the lane-147A notes). Never throws on a refusal —
 * it answers with `refused`; a capture failure (no eligible agent, a refused insert) is `capture_failed` with the reason.
 */
export async function captureConsentedContact(
  params: ConsentedIntakeParams,
  opts: { client?: IntakeClient; effects?: CaptureContactEffects } = {},
): Promise<ConsentedIntakeResult> {
  const base: ConsentedIntakeResult = { ok: false, consentEventIds: { phone: null, email: null }, leadsClosed: [], warnings: [] }
  const svc: IntakeClient = opts.client ?? createServiceClient()

  // 1 — IDENTIFIABLE. A fragment (no name, or no email and no phone) is not a person we can put on a contact: it keeps the
  //     raw-lead gates. Refused, routed — never silently created.
  const hasName = !!((params.first_name ?? '').trim() || (params.last_name ?? '').trim())
  const identityKey = consentedIntakeIdentityKey(params)
  if (!hasName || !identityKey) {
    return { ...base, refused: 'not_identifiable', route: 'raw_pipeline', reason: 'not identifiable (a name AND an email or phone are required) — route it through the raw pipeline' }
  }

  // 2 — TENANT. The capture's brokerage must be the form owner's (the door read it off the owning row; this re-reads it).
  if (params.intake.formOwner) {
    const owner = await verifyFormOwner(svc, params.brokerageId, params.intake.formOwner)
    if (!owner.ok) return { ...base, refused: owner.refused, reason: owner.reason }
  }

  const capturedAt = params.intake.capturedAt ?? new Date().toISOString()
  // WAVE 159 ROUND Y (lane Y9, addendum §4: each consent stores the network address and browser "where disclosed" — the website
  // acknowledgment discloses both). A door that passed none of its own gets THIS request's (the browser that sent the form); a door
  // that passed its own keeps them. Outside a request (a cron, a proof) there are none: null, never a guess.
  params = await withRequestClientEvidence(params)
  const submissionRef = typeof params.intake.evidence?.submission_ref === 'string' ? (params.intake.evidence.submission_ref as string) : null
  const idempotencyKey = consentedIntakeIdempotencyKey({
    brokerageId: params.brokerageId, identityKey, source: String(params.source), consents: params.consents, submissionRef, capturedAt,
  })

  // 3 — REPLAY rides the action ledger's own idempotency (the claim on this key → 23505 → the winner's row → replay, never a
  //     second act). The consent writer's party-scoped key match is the second layer (an unledgered degrade still writes one
  //     consent per key), and m889's unique index the race backstop.
  // WAVE 159 · ROUND Z · LANE ZA2 (punch list P4; 159Y9 risk 2): the legacy contacts.tcpa_consent flag is stamped only from a phone
  // BOX the person actually ticked — Box A (service texts and calls), Box B (marketing), a door's own slot-less consent box, or the
  // c15:2026-11-01 REQUIRED service box (it named texts about the request). Since c15:2026-12-07 the component's SERVICE LINE is a
  // NOTICE, not a box: it records a call back from a person only (consentGrantsFor: channels ['voice'], never 'sms') — the person
  // typed a number and ticked nothing for texts — so a phone-only submission leaves the flag false. The notice is identified
  // positively (the service slot with its channels named and no texts among them); a grant of any other shape stamps as before.
  // The consent rows themselves are unchanged (the notice's row is still recorded as what it is); only the one Boolean a screen
  // or an older reader might trust is narrowed. Never a backfill.
  const isReplyNotice = (g: ConsentGrantInput) => g.slot === 'service_delivery' && Array.isArray(g.channels) && !g.channels.includes('sms')
  const phoneGrant = params.consents.find((g) => g.family === 'phone' && g.given && !isReplyNotice(g)) ?? null
  const { withActionLedger } = await import('@/lib/kernel/action-ledger')
  const result = await withActionLedger<ConsentedIntakeResult>(
    {
      brokerageId: params.brokerageId,
      action: 'contact.consented_intake.record',
      actor: { type: 'system', userId: null },
      subject: { type: 'person', ref: identityKey.startsWith('e:') ? 'email' : 'phone' },
      idempotencyKey,
      reasonCode: 'CONVERSATION_RESPONSE',
      reasonDetail: `consented ${params.intake.channel} submission via ${String(params.source)}`.slice(0, 500),
      riskClass: 'LOW_RISK_WRITE',
      channel: params.intake.channel,
      systemSource: 'consented_intake',
      detail: {
        source: params.source, intake_channel: params.intake.channel, source_url: params.intake.sourceUrl ?? null,
        consents: params.consents.map((g) => ({ family: g.family, ...(g.slot ? { slot: g.slot } : {}), given: g.given, text_hash: consentTextHash(g.text), text_version: g.textVersion ?? null })),
        form_owner: params.intake.formOwner ?? null,
      },
    },
    async () => {
      let captured: CaptureContactResult
      try {
        // THE INJECTED-CLIENT CONTRACT (wave 148): the capture rides the SAME client this intake gated the tenant with —
        // the door's service client, or a proof's in-memory client — never a second one minted inside captureContact.
        captured = await captureContact({
          ...params,
          tcpa_consent: !!phoneGrant,
          tcpa_consent_date: phoneGrant ? capturedAt : null,
          tcpa_consent_text: phoneGrant?.text ?? null,
          tcpa_consent_source: phoneGrant ? (params.intake.consentSource ?? String(params.source)) : null,
          tcpa_consent_ip: phoneGrant && typeof params.intake.evidence?.ip === 'string' ? (params.intake.evidence.ip as string) : null,
        }, { client: svc, effects: opts.effects, onIdentityUnresolved: 'create' })
      } catch (e) {
        return { ...base, refused: 'capture_failed' as const, reason: e instanceof Error ? e.message : String(e), idempotencyKey }
      }
      const done = await completeConsentedIntake(svc, {
        brokerageId: params.brokerageId, contactId: captured.contactId, action: captured.action,
        personId: captured.personId ?? null, agentId: params.ownerAgentId ?? null,
        firstName: params.first_name ?? null, lastName: params.last_name ?? null, identityVerdict: captured.identity?.verdict ?? null,
        email: params.email ?? null, phone: params.phone ?? null,
        source: params.intake.consentSource ?? String(params.source), consents: params.consents, intake: { ...params.intake, capturedAt }, idempotencyKey,
        creatorUserId: params.creatorUserId ?? null,
      })
      // WAVE 157 (157R.2 round 2, D07): THE PRIVACY EVIDENCE OF THIS CAPTURE, for the CONTACT subject — which approved notice version
      // was presented with this consent form and what the person consented to. Tenant = this capture's verified tenant; contact = the
      // one this capture resolved (never a body value). No approved notice → nothing written (no row claims a notice was shown) and
      // the capture is not blocked; the consent fields above are exactly as before. Best-effort: a miss is a named warning.
      try {
        const { recordContactCaptureEvidence } = await import('@/lib/privacy/privacy-notice-evidence')
        const ev = await recordContactCaptureEvidence(svc, {
          brokerageId: params.brokerageId, contactId: captured.contactId,
          givenFamilies: params.consents.filter((g) => g.given).map((g) => g.family), door: `${params.intake.channel} (${String(params.source)})`,
          ip: typeof params.intake.evidence?.ip === 'string' ? (params.intake.evidence.ip as string) : null,
          userAgent: typeof params.intake.evidence?.user_agent === 'string' ? (params.intake.evidence.user_agent as string) : null,
          now: new Date(capturedAt),
        })
        done.warnings.push(...ev.warnings)
      } catch (e) {
        done.warnings.push(`privacy evidence not recorded: ${e instanceof Error ? e.message : String(e)}`)
      }
      // WAVE 159 (lane 159E1): GLOBAL PRIVACY CONTROL ON THE SUBMISSION ITSELF. The browser that sent this form also sent the
      // signal, so the profile we now know belongs to it carries the opt-out of sale / sharing — the SAME marker a fulfilled
      // opt-out request records (lib/lead-intelligence/visitor-identity-resolver.ts recordRecognitionOptOut): no ad-audience
      // upload (lib/ads/audience-eligibility.ts) and no website recognition of this person from now on. The boxes the person
      // ticked are untouched — the signal is not a withdrawal of a consent to be contacted. The signal is the door's evidence
      // (`evidence.gpc`) or this request's own `Sec-GPC` header; outside a request there is none. A refused marker write is a
      // named warning on the result (the capture the person asked for still stands).
      try {
        const gpc = params.intake.evidence?.gpc === true || await consentedRequestSentGpc()
        if (gpc) {
          const { recordRecognitionOptOut } = await import('@/lib/lead-intelligence/visitor-identity-resolver')
          const marked = await recordRecognitionOptOut(svc, { brokerageId: params.brokerageId, contactIds: [captured.contactId], leadIds: [] })
          if (!marked.ok) done.warnings.push(`Global Privacy Control opt-out of sale / sharing NOT recorded: ${marked.error}`)
        }
      } catch (e) {
        done.warnings.push(`Global Privacy Control opt-out of sale / sharing NOT recorded: ${e instanceof Error ? e.message : String(e)}`)
      }
      return { ...done, ok: true, contactId: captured.contactId, action: captured.action, personId: captured.personId ?? null, idempotencyKey }
    },
    {
      settle: (r) => r.ok
        ? { status: 'executed', outcome: `contact_${r.action}`, provider: 'contact_capture', providerRef: r.contactId ?? null }
        : { status: 'failed', outcome: r.refused ?? 'failed', error: r.reason ?? null },
      replay: (claim) => {
        if (claim.kind === 'refused') return { ...base, refused: 'ledger_refused', reason: `the action ledger refused the claim (${claim.error}) — nothing was captured (fail closed)`, idempotencyKey }
        if (claim.kind === 'in_flight') return { ...base, refused: 'in_flight', reason: 'this exact submission is being recorded right now — not captured twice', idempotencyKey }
        const contactId = claim.entry.provider_ref ?? undefined
        return { ...base, ok: !!contactId, replay: true, contactId, idempotencyKey, ...(contactId ? {} : { refused: 'capture_failed' as const, reason: `an earlier attempt settled ${claim.entry.status} (${claim.entry.outcome ?? 'no outcome'})` }) }
      },
    },
    { client: svc },
  )
  if (result.replay && result.contactId) result.consentEventIds = await consentIdsForKey(svc, params.brokerageId, result.contactId, idempotencyKey)
  return result
}

/** The consent rows an earlier attempt wrote under this key (`<key>:phone` / `<key>:email`) on this contact — party-scoped `*`
 *  read matched here (a filter naming the m889 column would be refused before it is applied). Unreadable → nulls, said by the caller. */
async function consentIdsForKey(
  svc: IntakeClient, brokerageId: string, contactId: string, idempotencyKey: string,
): Promise<ConsentedIntakeResult['consentEventIds']> {
  try {
    const { data, error } = await svc.from('contact_consent_events').select('*').eq('brokerage_id', brokerageId).eq('contact_id', contactId).limit(200)
    if (error || !data) return { phone: null, email: null }
    const rows = data as Array<{ id: string; idempotency_key?: string | null }>
    return {
      phone: rows.find((r) => r.idempotency_key === `${idempotencyKey}:phone`)?.id ?? null,
      email: rows.find((r) => r.idempotency_key === `${idempotencyKey}:email`)?.id ?? null,
    }
  } catch {
    return { phone: null, email: null }
  }
}

/**
 * THE PERSON'S SITUATION from an untrusted body (owner ruling 12 — app/components/forms/SituationFields.tsx posts it). PURE and
 * strict: only the live CHECK vocabularies pass (contacts.contact_type buyer · seller · both; contacts.timeline buckets), the
 * representation answer becomes the NAR Article 16 disclosure the listing door already honours. Anything else is dropped —
 * never guessed, never a protected characteristic.
 */
const SITUATION_INTENTS = new Set(['buyer', 'seller', 'both'])
const SITUATION_TIMELINES = new Set(['immediate', '1-3_months', '3-6_months', '6-12_months', '12+_months', 'researching'])
export function situationFromBody(raw: unknown): { contact_type?: string; timeline?: string; working_with_agent?: boolean } {
  if (!raw || typeof raw !== 'object') return {}
  const r = raw as Record<string, unknown>
  return {
    ...(typeof r.intent === 'string' && SITUATION_INTENTS.has(r.intent) ? { contact_type: r.intent } : {}),
    ...(typeof r.timeline === 'string' && SITUATION_TIMELINES.has(r.timeline) ? { timeline: r.timeline } : {}),
    ...(typeof r.working_with_agent === 'boolean' ? { working_with_agent: r.working_with_agent } : {}),
  }
}

/**
 * WHO A C15 CONSENT NAMES — ONE rule for every door and every page that renders the component (CLAUDE.md §6): the form's
 * BROKERAGE by name (the legal entity the person is agreeing to hear from — the wording reads "<brokerage> and its agents",
 * the kiosk's long-standing precedent: sign-in-kiosk.tsx "prefers brokerages.name — the actual entity"), else the form's agent
 * by full name, else "our brokerage". A page that renders ConsentBoxes resolves its `brandName` through this same function
 * (or the same read), so the words the person reads and the words the server re-renders for the ledger are identical.
 */
export async function resolveConsentBrand(svc: CaptureClient, owner: { agentId?: string | null; brokerageId?: string | null }): Promise<string> {
  if (owner.brokerageId) {
    const { data: b } = await svc.from('brokerages').select('name').eq('id', owner.brokerageId).maybeSingle()
    const name = String((b as { name?: string | null } | null)?.name ?? '').trim()
    if (name) return name
  }
  if (owner.agentId) {
    const { data: a } = await svc.from('agents').select('user_id').eq('id', owner.agentId).maybeSingle()
    const userId = (a as { user_id?: string | null } | null)?.user_id ?? null
    if (userId) {
      const { data: u } = await svc.from('users').select('first_name, last_name').eq('id', userId).maybeSingle()
      const name = [(u as { first_name?: string | null } | null)?.first_name, (u as { last_name?: string | null } | null)?.last_name].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim()
      if (name) return name
    }
  }
  return 'our brokerage'
}

/**
 * The pre-148 bare checkbox (a cached home-value client). Phone consent is given ONLY when the box was ticked AND the
 * words the browser says it showed are the words this server records — consent to other text is not consent (wave 160 F1c).
 */
export function legacyBoxPhoneConsent(ticked: unknown, clientText: unknown, recordedText: string): { given: boolean; textMatched: boolean } {
  const textMatched = typeof clientText === "string" && clientText.trim() === recordedText
  return { given: ticked === true && textMatched, textMatched }
}

/**
 * CONTRACT C15 → C8 (wave 148, lane 148B): THE ONE CONSENT COMPONENT'S SUBMISSION, turned into the grants C8 records.
 *
 * The browser sends only BOOLEANS and a door key (lib/kernel/compliance/consent-component.ts ConsentComponentSubmission). The
 * wording stored on each consent row is RE-RENDERED here from the same pure function the component rendered, with the brand
 * the SERVER read off the form owner — never text the browser supplied. A browser that rendered a different brand is recorded
 * as evidence (`rendered_brand_mismatch`), not believed. A missing or malformed submission yields `submission: null` and NO
 * grants: the door then records no consent (consent is never fabricated, ruling 3).
 */
export function consentGrantsFromComponent(
  raw: unknown,
  ctx: { door: ConsentDoorKey; brandName: string | null | undefined; provided: { email: boolean; phone: boolean; address?: boolean; emailAddress?: string | null } },
): { submission: ConsentComponentSubmission | null; grants: ConsentGrantInput[]; wordingHash: string | null; evidence: Record<string, unknown> } {
  const submission = parseConsentSubmission(raw)
  if (!submission) return { submission: null, grants: [], wordingHash: null, evidence: { consent_component: 'absent_or_malformed' } }
  // The door key is the SERVER's (the route knows which door it is); a submission naming another door is evidence only.
  // The words of the version the page RENDERED (the current one, or an earlier one from a page open across a C15 bump).
  const wording = consentComponentWording({ door: ctx.door, brandName: ctx.brandName, version: submission.version })
  // WAVE 159 ROUND Y (Y9, addendum §4: "Never substitute one sender's permission for another's"). The page told the person ONE
  // business would contact them; the server knows which business owns this form. When they differ (a page rendered for another
  // brokerage, or the platform's name on a tenant's form, or a tenant's name on another tenant's), the person agreed to hear from
  // someone else — so NO permission is recorded for this business: every box reads as not given, and the evidence says why. The
  // request itself still reaches the business (the capture is not refused); only the permissions are.
  const senderDiffers = submission.rendered_brand !== wording.brandName
  // The platform's own door is never a tenant's (a platform_inquiry submission arriving at a tenant door is another sender too).
  const platformOnTenant = submission.door === 'platform_inquiry' && ctx.door !== 'platform_inquiry'
  const refused = senderDiffers || platformOnTenant
  const grants = consentGrantsFor(submission, wording, ctx.provided).map((g): ConsentGrantInput => ({
    family: g.family, slot: g.slot, given: refused ? false : g.given, text: g.text, textVersion: g.textVersion,
    purposes: canonicalConsentPurposes(g.purposes), channels: g.channels,
    evidence: {
      ...(g.evidence ?? {}),
      business_identity: wording.brandName,
      purpose: g.slot === 'service_delivery' || g.slot === 'service_updates' ? 'service' : 'marketing',
      ...(g.family === 'email' && ctx.provided.emailAddress ? { recipient_email: ctx.provided.emailAddress.trim().toLowerCase() } : {}),
    },
  }))
  const evidence: Record<string, unknown> = {
    consent_component: wording.version,
    ...(wording.version !== CONSENT_COMPONENT_VERSION ? { consent_component_current: CONSENT_COMPONENT_VERSION } : {}),
    ...(wording.serviceIsNotice ? { service_line: 'notice' } : {}),
    consent_door: ctx.door,
    service_delivery: submission.service_delivery,
    ...(wording.boxA !== null ? { box_a_service_updates: submission.service_updates === true } : {}),
    marketing: submission.marketing,
    offered: submission.offered,
    business_identity: wording.brandName,
    ...(submission.door !== ctx.door ? { submitted_door_mismatch: submission.door } : {}),
    ...(senderDiffers ? { rendered_brand_mismatch: submission.rendered_brand } : {}),
    ...(refused ? { permissions_refused: 'the page named a different business than the one that owns this form — no permission is recorded for either' } : {}),
  }
  return { submission, grants, wordingHash: consentTextHash(consentWordingText(wording)), evidence }
}

/**
 * THE C8 RECORD HALF — after the Contact exists. Never throws; every best-effort step that did not land is named in `warnings`
 * (nobody checked never reads as checked and fine).
 *
 * WAVE 148 (148Z — lane 148B Outside-lane 4): UN-EXPORTED. It was exported "for the two doors that still own their upsert";
 * lane 148B moved both onto the full entry, so its ONLY caller is captureConsentedContact above (in this file) and the export
 * read as an orphan (scripts/orphan-export-guard.ts: 1 unreferenced export). No capability is removed — every door reaches it
 * through captureConsentedContact. The integrator re-baselines scripts/orphan-export-baseline.json deliberately.
 */
async function completeConsentedIntake(
  svc: IntakeClient,
  input: {
    brokerageId: string
    contactId: string
    action: 'created' | 'merged'
    personId?: string | null
    /** agents.id of the owner, when known (the consent row's agent_id). */
    agentId?: string | null
    /** Wave 159 Dec 22 (lane RF): the submitted name — the identity verdict's fallback when the contact read is refused. */
    firstName?: string | null
    lastName?: string | null
    /** The capture's own identity verdict — `unresolved` (its candidate read was refused) closes NO lead (IR-X1). */
    identityVerdict?: IdentityVerdict | null
    email?: string | null
    phone?: string | null
    source: string
    consents: readonly ConsentGrantInput[]
    intake: ConsentedIntakeEvidence
    /** The C8 key; a door with its own upsert passes its own stable key (e.g. its submission id). */
    idempotencyKey?: string | null
    /** False when the door already stamped the contact's tcpa_* columns itself (default: false — captureContact did). */
    stampPartyColumns?: boolean
    /** Wave 148 (C15 creator_user_id): the agent/user who created the form — recorded on every consent row's evidence. */
    creatorUserId?: string | null
  },
): Promise<Omit<ConsentedIntakeResult, 'ok'>> {
  const out: Omit<ConsentedIntakeResult, 'ok'> = { consentEventIds: { phone: null, email: null }, leadsClosed: [], warnings: [] }
  const capturedAt = input.intake.capturedAt ?? new Date().toISOString()
  const ev = input.intake.evidence ?? {}
  const ip = typeof ev.ip === 'string' ? ev.ip : null
  const ua = typeof ev.user_agent === 'string' ? ev.user_agent : null

  // (a) THE CONSENT RECORD — one row per GIVEN box, through THE one consent writer, with the m889 scope. A box left unticked is
  //     not a withdrawal (a returning consented contact who skips it this time keeps what they gave before) and writes nothing.
  const { persistContactConsent } = await import('@/lib/kernel/compliance/require-contact-consent')
  for (const g of input.consents) {
    if (!g.given) continue
    // `<family>` for a door with one box per family (unchanged keys for every pre-148 door); `<family>:<slot>` per C15 box.
    const slotKey = g.slot ? `${g.family}:${g.slot}` : g.family
    const text = (g.text ?? '').trim() || `[consent wording not recorded by ${input.source}]`
    const w = await persistContactConsent({
      brokerageId: input.brokerageId, agentId: input.agentId ?? null, contactId: input.contactId,
      channel: g.family, consentText: text, consentSource: input.source, consented: true,
      ipAddress: ip, userAgent: ua, stampPartyColumns: input.stampPartyColumns ?? false, client: svc,
      scope: {
        textVersion: g.textVersion ?? (g.text ? null : 'unrecorded'),
        purposes: canonicalConsentPurposes([...(g.purposes ?? []), ...purposesNamedInConsentText(g.text)]),
        // An EMAIL box is an email consent by the door's own declaration (the widget's separate box); a PHONE box grants
        // exactly the channels its wording names (calls / texts — and email or mail when the same sentence names them).
        channels: g.channels ? [...g.channels] : g.family === 'email' ? ['email'] : g.family === 'mail' ? ['direct_mail'] : channelsNamedInConsentText(g.text),
        sourceUrl: input.intake.sourceUrl ?? null,
        // Wave 159 (159E1, OC-22): a phone grant records the number it covers — the TCPA gate matches a send against it.
        // Wave 159 round Y (Y9): the box's own evidence (its unchecked → checked event, the business it names, the purpose) rides
        // beside the door's; the door's tenant, IP / user agent and the server's capture time stay the authoritative fields.
        evidence: { ...(g.evidence ?? {}), ...ev, intake_channel: input.intake.channel, form_owner: input.intake.formOwner ?? null, ...(g.slot ? { consent_box: g.slot } : {}), ...(input.creatorUserId ? { creator_user_id: input.creatorUserId } : {}), ...(g.family === 'phone' ? { [CONSENT_PHONE_COVERED_KEY]: consentPhoneDigits(input.phone) } : {}), ...(g.family === 'email' && input.email ? { recipient_email: input.email.trim().toLowerCase() } : {}) },
        idempotencyKey: input.idempotencyKey ? `${input.idempotencyKey}:${slotKey}` : null,
        personId: input.personId ?? null,
        capturedAt,
      },
    }).catch((e: unknown) => ({ ok: false, error: e instanceof Error ? e.message : String(e), consentEventId: null } as const))
    if (g.family !== 'mail' && !out.consentEventIds[g.family]) out.consentEventIds[g.family] = w.consentEventId
    out.consentEventIdsBySlot = { ...(out.consentEventIdsBySlot ?? {}), [slotKey]: w.consentEventId }
    if ('scopeStored' in w && w.scopeStored === false) out.scopeStored = false
    else if (w.consentEventId && out.scopeStored !== false) out.scopeStored = true
    if (!w.consentEventId) out.warnings.push(`${g.family} consent row NOT recorded: ${('error' in w && w.error) || 'the consent ledger refused it'}`)
  }

  // (b) THE C2 BOUNDARY — a same-person LEAD still open in THIS tenant (a scrape found them first) is closed onto the contact:
  //     leads.contact_id + converted_at through THE one link writer (history-carry), then deactivateLead. From here the lead
  //     table is provenance only; every lead-keyed sender already refuses a row with contact_id (conversion-finality).
  //     Owner ruling 2026-12-21: "when a lead fills out one of the forms, they should be classified as a contact not a lead".
  //     The person's CANDIDATE leads are gathered by EVERY email and phone the captured contact now holds (the merged row, not
  //     only this form's fields) against both phones of the lead — findOpenLeadsForPerson. Wave 159 Dec 22 (lane RF, owner §6:
  //     "Correct the unresolved form path that closes another household member's Lead on phone equality alone"): a candidate is
  //     closed only when THE identity verdict says it is this person (confirmOpenLeadsForPerson → judgeSamePerson). A household
  //     member sharing the phone under another name keeps an open lead; a possible duplicate is linked for review, never closed.
  if (input.identityVerdict === 'unresolved') {
    out.warnings.push('identity unresolved (the contact dedupe read was refused) — no lead closed; the Data Steward retries the check')
  } else try {
    const { data: held, error: heldErr } = await svc.from('contacts').select('first_name, last_name, email, phone, phone_secondary')
      .eq('id', input.contactId).eq('brokerage_id', input.brokerageId).maybeSingle()
    if (heldErr) out.warnings.push(`contact identifiers read refused (matching on this form's fields only): ${heldErr.message}`)
    const h = (held ?? {}) as { first_name?: string | null; last_name?: string | null; email?: string | null; phone?: string | null; phone_secondary?: string | null }
    const confirmed = await confirmOpenLeadsForPerson(svc, {
      brokerageId: input.brokerageId,
      person: { first_name: h.first_name ?? input.firstName ?? null, last_name: h.last_name ?? input.lastName ?? null, email: h.email ?? input.email ?? null, phone: h.phone ?? input.phone ?? null, phone_secondary: h.phone_secondary ?? null },
      emails: [input.email, h.email],
      phones: [input.phone, h.phone, h.phone_secondary],
    })
    out.warnings.push(...confirmed.warnings)
    const closed = await closeLeadsOntoContact(svc, { brokerageId: input.brokerageId, contactId: input.contactId, leadIds: confirmed.matched })
    out.warnings.push(...closed.warnings)
    out.leadsClosed.push(...closed.closed)
    if (confirmed.ambiguous.length || confirmed.unresolved) {
      const review = await recordIdentityReview(svc, {
        brokerageId: input.brokerageId, entity: { type: 'contact', id: input.contactId },
        verdict: confirmed.unresolved ? 'unresolved' : 'ambiguous',
        reasons: confirmed.unresolved ? ['open_lead_read_refused', 'no_lead_closed'] : ['possible_duplicate_open_lead', 'no_lead_closed'],
        candidates: confirmed.ambiguous.map((id) => ({ type: 'lead' as const, id })), source: input.source,
      })
      out.warnings.push(...review.warnings)
    }
  } catch (e) {
    out.warnings.push(`lead closure threw (contact unaffected): ${e instanceof Error ? e.message : String(e)}`)
  }

  // (c) ENRICHMENT EVIDENCE — captureContact queued Customer 360 enrichment through the survivor (queueContactEnrichment: the
  //     budget gates, live-deal suppression and freshness live there). Read back, not assumed.
  try {
    const { data: q, error: qErr } = await svc.from('lead_enrichment_queue').select('id')
      .eq('contact_id', input.contactId).in('status', ['pending', 'processing']).limit(1)
    if (qErr) out.warnings.push(`enrichment queue unreadable: ${qErr.message}`)
    else out.enrichmentQueued = ((q ?? []) as unknown[]).length > 0
  } catch (e) {
    out.warnings.push(`enrichment read threw: ${e instanceof Error ? e.message : String(e)}`)
  }

  const purposes = canonicalConsentPurposes(input.consents.filter((g) => g.given).flatMap((g) => [...(g.purposes ?? []), ...purposesNamedInConsentText(g.text)]))
  const channels = [...new Set(input.consents.filter((g) => g.given).flatMap((g) => g.channels ? [...g.channels] : g.family === 'email' ? ['email' as const] : g.family === 'mail' ? ['direct_mail' as const] : channelsNamedInConsentText(g.text)))]
  const metadata = {
    consent_event_ids: out.consentEventIds, purposes, channels, source: input.source, intake_channel: input.intake.channel,
    capture_action: input.action, leads_closed: out.leadsClosed, idempotency_key: input.idempotencyKey ?? null, person_id: input.personId ?? null,
  }

  // (d) THE KERNEL EVENT (auditOnly — the row with lineage; the reactor has no rule).
  try {
    const { emitKernelEvent } = await import('@/lib/kernel/emit')
    const r = await emitKernelEvent({
      event: KernelEvent.CONTACT_CONSENTED_INTAKE, brokerageId: input.brokerageId, entityType: 'contact', entityId: input.contactId,
      contactId: input.contactId, auditOnly: true, metadata, client: svc,
    })
    out.eventEmitted = !!(r as { inserted?: boolean }).inserted
    if (!out.eventEmitted) out.warnings.push(`contact_consented_intake event not written: ${(r as { error?: string | null }).error ?? 'unknown'}`)
  } catch (e) {
    out.eventEmitted = false
    out.warnings.push(`contact_consented_intake emit threw: ${e instanceof Error ? e.message : String(e)}`)
  }

  // (e) THE ARBITER'S DESK IS TOLD — Data Steward → AI ISA on the governed bus, idempotent per open (to, type, contact).
  try {
    const { publishManagerSignal } = await import('@/lib/kernel/manager-signals')
    const consentWords = channels.length ? channels.join(' / ') : 'no channel named in the wording'
    const sig = await publishManagerSignal({
      brokerageId: input.brokerageId, fromManager: 'data_steward', toManager: 'ai_isa', signalType: 'contact_consented_intake',
      message: `A person ${input.action === 'created' ? 'joined' : 'came back'} through ${input.intake.channel} with consent (${consentWords}${purposes.length ? `; about ${purposes.join(', ')}` : ''}) — they are a CONTACT now. Decide the next step from their consent record and intent; the welcome already went.`,
      entityType: 'contact', entityId: input.contactId, contactId: input.contactId, payload: metadata,
    }, svc as never)
    out.signalId = sig.ok ? sig.signalId ?? null : null
    if (!sig.ok) out.warnings.push(`arbiter signal not published: ${sig.reason ?? 'unknown'}`)
  } catch (e) {
    out.warnings.push(`arbiter signal threw: ${e instanceof Error ? e.message : String(e)}`)
  }
  return out
}

// ─── queueContactEnrichmentAndScore ──────────────────────────────────────────

export async function queueContactEnrichmentAndScore(params: {
  brokerageId: string
  contactId: string
}, opts: { client?: CaptureClient; notify?: typeof processKernelEvent; /** R-06 round 2: false = score only — the caller's
  *  event (CONTACT_CAPTURED → the reactor) is the one enqueue. Omitted = enqueue here (merge path, lead conversion). */ enqueue?: boolean } = {}): Promise<void> {
  // Wave 148: the capture's own client (the injected-client contract) — the queue row, the score and its echoes ride it.
  const supabase: any = opts.client ?? createServiceClient()
  // Wave 148Z (lane J2 hand-off): the score's fan-out is the door's `notify` effect (C8: "the side effects that mint their OWN
  // service client — the notification engine's fan-out"), never a direct processKernelEvent beside an injected client.
  const notify = opts.notify ?? processKernelEvent

  // Queue enrichment. This used to be a private copy of the queue write — one of
  // four in the repo, each with a different set of guards. The pending/processing
  // idempotency check this copy had was ported onto the survivor,
  // lib/enrichment/contact-enrichment-core.ts:queueContactEnrichment, which adds
  // the freshness check this copy lacked and the owner's live-deal suppression
  // rule that none of the four had. It also emits CONTACT_ENRICHMENT_QUEUED
  // through emitKernelEvent, which does the lifecycle_events insert AND the
  // reactor fan-out in one call — the pair of calls here could drift apart.
  //
  // The SCORING half below is this function's own capability and stays.
  if (opts.enqueue !== false) {
    await (await import("@/lib/enrichment/contact-enrichment-core")).queueContactEnrichment({
      brokerageId: params.brokerageId,
      contactId: params.contactId,
      triggerType: 'contact_captured',
      ...(opts.client ? { supabase: opts.client as never } : {}),
    })
  }

  // Score immediately with available data (re-scored after enrichment completes). Tenant-pinned, and a refused read is SAID
  // (it used to be dropped) — the queue row above already landed, so this is a missing score, never a failed queue.
  const { data: contact, error: contactReadError } = await supabase
    .from('contacts')
    .select('*')
    .eq('id', params.contactId)
    .eq('brokerage_id', params.brokerageId)
    .maybeSingle()

  if (contactReadError) {
    console.error(`[queueContactEnrichmentAndScore] the enrichment queue row landed; the immediate score did not (contact read refused: ${contactReadError.message})`)
    return
  }
  if (!contact) return

  const scoreResult = calculateLeadScore(contact)

  await sentinelWrite(supabase, supabase.from('lead_score_history').insert({
    contact_id: params.contactId,   // contact_id NOT lead_id
    lead_id: null,
    brokerage_id: params.brokerageId,
    score: scoreResult.finalScore,
    scoring_factors: scoreResult.factors,
    explanation: scoreResult.explanation,
    scored_at: new Date().toISOString(),
  }), { table: "lead_score_history", flow: "lead_score_history_write", reason: "score history row; the score itself is returned" })

  await sentinelWrite(
    supabase,
    supabase
      .from('contacts')
      .update({ last_scored_at: new Date().toISOString() })
      .eq('id', params.contactId),
    {
      table: 'contacts',
      flow: 'contact_capture_score_recency_stamp',
      brokerageId: params.brokerageId,
      reason:
        'round-robin recency stamp for the scorer; the score itself is already on lead_score_history above and re-scoring is idempotent, so a lost stamp costs an early re-score, not a fact',
    },
  )

  await sentinelWrite(supabase, supabase.from('lifecycle_events').insert({
    brokerage_id: params.brokerageId,
    entity_type: 'contact',
    entity_id: params.contactId,
    event_type: KernelEvent.CONTACT_SCORED,
    metadata: { score: scoreResult.finalScore },
  }), { table: "lifecycle_events", flow: "lifecycle_events_echo", reason: "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped" })

  // The fan-out is best-effort AFTER the queue row and the score landed. A failure here used to escape and be logged by the
  // caller as "enrichment queue failed" — a lie: the queue row was there. It is now named for what it is.
  try {
    await notify({
      event: KernelEvent.CONTACT_SCORED,
      brokerageId: params.brokerageId,
      entityType: 'contact',
      entityId: params.contactId,
    })
  } catch (err) {
    console.error(`[queueContactEnrichmentAndScore] score notification fan-out failed — the enrichment queue row and the score landed: ${err instanceof Error ? err.message : String(err)}`)
  }
}

/**
 * THE IDENTITY VERDICT — the Data Steward's one same-person decision for every intake path (wave 159 Dec 22, lane RF, owner §6).
 * Callers: captureContact's dedup (every form, QR, widget, import, staff add), the referral landing and the direct-book referral
 * workflow (lib/referrals/referral-record.ts), the form-to-Contact lead closure (confirmOpenLeadsForPerson), and the inbound
 * direct-inquiry promotion. HISTORY: moved here from captureContact's dedup loop (wave 159 round QZ) after the Vercel review on
 * bf3da4526 found a referral pointed at whichever contact shared ANY key (a household phone sent it to the spouse); the wave-148
 * exact-email rule lived here as a score floor. That fuzzy score at DEDUP_THRESHOLD was a single number that (a) REJECTED the
 * owner's corroborated alternate-email case (same full name + same phone, a new email scored 0.65) and (b) ACCEPTED a shared
 * email under conflicting names. It is replaced by an EVIDENCE MODEL; the score is kept only as the match's evidence strength.
 *
 * PER CANDIDATE (judgeSamePerson) — names folded to their letters (foldNameForMatch: "José" = "Jose"; a hyphenated or married
 * surname that keeps one of the names is compatible), emails case-insensitive, phones on ten digits across BOTH phone fields:
 *   - a unique email with no conflicting name                                  → match
 *   - the same email under a different first name                              → ambiguous (household / shared address)
 *   - the same email, same first name, a changed surname, and a shared phone   → match (surname change corroborated)
 *   - the same full name + a shared phone, email different or missing          → match (corroborated alternate email)
 *   - a shared phone under a different first name                              → new (a separate household member)
 *   - a shared phone with nothing else to compare (no name, or only a first name) → ambiguous (uncorroborated)
 *   - nothing shared                                                           → new
 * OVER CANDIDATES (bestCaptureMatch): exactly one match and no other plausible record → match; several plausible records →
 * ambiguous; a refused candidate read (candidates === null) → unresolved; otherwise new. One exception, for a sender known only
 * by a phone (an inbound text): a phone held by exactly ONE record is that record (phone_only_single_holder) — a phone shared by
 * two records is ambiguous (owner: "authenticated provider ingress is not proof that a shared sender number uniquely identifies
 * a person"). No threshold, no protected trait, no name origin: the judgement reads first_name, last_name, email, phone and
 * phone_secondary and nothing else. `samePerson` (verdict === 'match') is kept for callers that ask a yes/no.
 */
export type IdentityVerdict = 'match' | 'new' | 'ambiguous' | 'unresolved'
export interface IdentityPerson {
  first_name?: string | null
  last_name?: string | null
  email?: string | null
  phone?: string | null
  phone_secondary?: string | null
}
export interface CaptureMatch {
  /** The matched record (verdict 'match' only). */
  id: string | null
  /** The match's evidence strength (fuzzy name + email + phone, floored at the merge threshold for a match); 0 otherwise. */
  score: number
  samePerson: boolean
  verdict: IdentityVerdict
  reasons: string[]
  /** The plausible records behind an `ambiguous` verdict (ids only — never their details). */
  candidateIds: string[]
}

type NameRelation = 'same' | 'partial' | 'surname_differs' | 'conflict' | 'unknown'
function nameTokens(v: string | null | undefined): string[] { return foldNameForMatch(v).split(' ').filter(Boolean) }
function nameRelation(a: IdentityPerson, b: IdentityPerson): NameRelation {
  const af = nameTokens(a.first_name), bf = nameTokens(b.first_name)
  if (!af.length || !bf.length) return 'unknown'
  if (af[0] !== bf[0]) return 'conflict'
  const al = nameTokens(a.last_name), bl = nameTokens(b.last_name)
  if (!al.length || !bl.length) return 'partial'
  const subset = (x: string[], y: string[]) => x.every((t) => y.includes(t))
  return subset(al, bl) || subset(bl, al) ? 'same' : 'surname_differs'
}
function personPhones(p: IdentityPerson): Set<string> {
  return new Set([tenDigitPhone(p.phone), tenDigitPhone(p.phone_secondary)].filter((d): d is string => !!d))
}

/** PURE — one candidate judged against the incoming person (see the verdict's header for the table). */
function judgeSamePerson(incoming: IdentityPerson, candidate: IdentityPerson): { verdict: 'match' | 'new' | 'ambiguous'; reasons: string[] } {
  const c: IdentityPerson = { first_name: candidate.first_name, last_name: candidate.last_name, email: candidate.email, phone: candidate.phone, phone_secondary: candidate.phone_secondary }
  const name = nameRelation(incoming, c)
  const ie = String(incoming.email ?? '').trim().toLowerCase(), ce = String(c.email ?? '').trim().toLowerCase()
  const email: 'same' | 'differs' | 'absent' = ie && ce ? (ie === ce ? 'same' : 'differs') : 'absent'
  const ip = personPhones(incoming), cp = personPhones(c)
  const phone: 'shared' | 'differs' | 'absent' = ip.size && cp.size ? ([...ip].some((d) => cp.has(d)) ? 'shared' : 'differs') : 'absent'
  const r = (verdict: 'match' | 'new' | 'ambiguous', ...reasons: string[]) => ({ verdict, reasons: [`email_${email}`, `phone_${phone}`, `name_${name}`, ...reasons] })
  if (email === 'same') {
    if (name === 'conflict') return r('ambiguous', 'shared_email_conflicting_names')
    if (name === 'surname_differs') return phone === 'shared' ? r('match', 'surname_change_corroborated_by_phone') : r('ambiguous', 'shared_email_surname_differs')
    return r('match', 'unique_email_no_conflicting_name')
  }
  if (phone === 'shared') {
    if (name === 'conflict') return r('new', 'shared_phone_different_person')
    if (name === 'same') return r('match', email === 'differs' ? 'name_and_phone_corroborate_alternate_email' : 'name_and_phone_corroborate')
    if (name === 'unknown' && !ie && !String(incoming.first_name ?? '').trim() && !String(incoming.last_name ?? '').trim()) return r('ambiguous', 'phone_only')
    return r('ambiguous', 'shared_phone_uncorroborated')
  }
  return r('new', 'no_shared_identifier')
}

/** THE verdict over a candidate set (`null` = the candidate read was refused → unresolved). */
export function bestCaptureMatch(
  candidates: Array<Record<string, any>> | null,
  incoming: IdentityPerson,
): CaptureMatch {
  if (candidates === null) return { id: null, score: 0, samePerson: false, verdict: 'unresolved', reasons: ['candidate_read_refused', 'identity_not_confirmed'], candidateIds: [] }
  const seen = new Map<string, Record<string, any>>()
  for (const c of candidates) if (c?.id && !seen.has(String(c.id))) seen.set(String(c.id), c)
  const judged = [...seen.values()].map((c) => ({ c, j: judgeSamePerson(incoming, c) }))
  const matches = judged.filter((x) => x.j.verdict === 'match')
  const plausible = judged.filter((x) => x.j.verdict === 'ambiguous')
  const strength = (c: Record<string, any>) => calculateFuzzyMatch(
    { first_name: incoming.first_name ?? '', last_name: incoming.last_name ?? '', email: incoming.email ?? '', phone: tenDigitPhone(incoming.phone) ?? '' },
    { first_name: c.first_name ?? '', last_name: c.last_name ?? '', email: c.email ?? '', phone: tenDigitPhone(c.phone) ?? '' },
  ).score
  if (matches.length === 1 && plausible.length === 0) {
    const m = matches[0]
    return { id: String(m.c.id), score: Math.max(strength(m.c), DEDUP_THRESHOLD), samePerson: true, verdict: 'match', reasons: m.j.reasons, candidateIds: [String(m.c.id)] }
  }
  // A sender known only by a phone, held by exactly one record (and no other plausible one): that record.
  if (matches.length === 0 && plausible.length === 1 && plausible[0].j.reasons.includes('phone_only') && judged.filter((x) => x.j.reasons.includes('phone_shared')).length === 1) {
    const m = plausible[0]
    return { id: String(m.c.id), score: DEDUP_THRESHOLD, samePerson: true, verdict: 'match', reasons: [...m.j.reasons, 'phone_only_single_holder'], candidateIds: [String(m.c.id)] }
  }
  if (matches.length + plausible.length > 0) {
    const ids = [...matches, ...plausible].map((x) => String(x.c.id))
    const reasons = matches.length + plausible.length > 1
      ? ['multiple_plausible_candidates', ...new Set([...matches, ...plausible].flatMap((x) => x.j.reasons.slice(3)))]
      : plausible[0].j.reasons
    return { id: null, score: 0, samePerson: false, verdict: 'ambiguous', reasons, candidateIds: ids }
  }
  return { id: null, score: 0, samePerson: false, verdict: 'new', reasons: judged.length ? ['no_candidate_is_this_person', ...new Set(judged.flatMap((x) => x.j.reasons.slice(3)))] : ['no_candidates'], candidateIds: [] }
}

/**
 * PURE — the verdict's own FIRST-NAME rule, asked on its own (wave 159 Dec 23, lane ID): true when both records carry a first name
 * and the first names differ once folded (foldNameForMatch). Not a second matcher — it is nameRelation's 'conflict', exported so a
 * caller holding a record ANOTHER process named (the lead promotion's leads.duplicate_of_contact_id, written by a pipeline that
 * scored names fuzzily) can refuse to honour that naming for a different person before it asks bestCaptureMatch.
 */
export function identityNamesConflict(a: IdentityPerson, b: IdentityPerson): boolean {
  return nameRelation(a, b) === 'conflict'
}

// ─── THE TIERED IDENTITY (wave 159 Dec 23, lane ID — owner: "correct the remaining household identity-matching defect") ─────────
// The intake paths that resolve a person against MORE THAN ONE table — the inbound call (app/api/voice/twilio/inbound/route.ts),
// the provider router for texts and e-mail (app/api/providers/inbound/route.ts) and the raw-lead pipeline
// (lib/lead-pipeline/pipeline-processor.ts findBestMatch) — each had its own decision: the oldest/only row, a count of rows, or
// the highest fuzzy score. They now RETRIEVE with the verdict's own finders (findCaptureCandidates: e-mail case-insensitive, both
// phone fields; findOpenLeadsForPerson: the open leads on the same keys) and DECIDE with bestCaptureMatch, tier by tier, contacts
// first (the router's documented precedence — "contacts are primary"): a tier whose verdict is `match` is the answer; `ambiguous`
// or `unresolved` HOLDS (attach to nobody, merge nothing, mint nobody — the caller records the candidate ids); `new` falls through
// to the next tier (a spouse on the household phone is not the caller, so the spouse's open lead is asked next, on its own).

export type IdentityTier = 'contact' | 'lead' | 'raw'
export interface IdentityTierCandidates {
  type: IdentityTier
  /** The tier's candidate rows; `null` = the read was refused (unresolved — never "nobody"). */
  rows: Array<Record<string, any>> | null
  /** Why the read was refused (machine text for the log; never shown to a contact). */
  refusal?: string
}
export type TieredIdentity =
  | { kind: 'match'; type: IdentityTier; id: string; row: Record<string, any>; verdict: CaptureMatch }
  | { kind: 'none'; reasons: string[] }
  | { kind: 'held'; verdict: 'ambiguous' | 'unresolved'; candidates: Array<{ type: IdentityTier; id: string }>; reasons: string[]; reason: string }

/** PURE — THE verdict (bestCaptureMatch) asked tier by tier, in the order given. See the section header. */
export function judgeIdentityTiers(tiers: ReadonlyArray<IdentityTierCandidates>, person: IdentityPerson): TieredIdentity {
  const seenReasons: string[] = []
  for (const t of tiers) {
    const v = bestCaptureMatch(t.rows, person)
    if (v.verdict === 'unresolved') return { kind: 'held', verdict: 'unresolved', candidates: [], reasons: v.reasons, reason: t.refusal ?? `${t.type} candidate read refused` }
    if (v.verdict === 'match' && v.id) {
      const row = (t.rows ?? []).find((r) => String(r?.id) === v.id) ?? { id: v.id }
      return { kind: 'match', type: t.type, id: v.id, row, verdict: v }
    }
    if (v.verdict === 'ambiguous') {
      return {
        kind: 'held', verdict: 'ambiguous', candidates: v.candidateIds.map((id) => ({ type: t.type, id })), reasons: v.reasons,
        reason: `more than one ${t.type === 'contact' ? 'contact' : t.type === 'lead' ? 'open lead' : 'raw record'} may be this person, or one shares a key without proof`,
      }
    }
    seenReasons.push(...v.reasons)
  }
  return { kind: 'none', reasons: seenReasons.length ? [...new Set(seenReasons)] : ['no_candidates'] }
}

/**
 * The CONTACT and OPEN-LEAD candidates of one person in one tenant, read with the verdict's own finders (never a `.maybeSingle()`,
 * never an `.or()` string carrying a raw sender value, never a case-sensitive e-mail). `leads`: 'open' = contact_id NULL (the
 * inbound call's old rule), 'open_active' = also is_active (the provider router's old rule), 'none' = contacts only. Never throws:
 * a refused read is the tier's `rows: null` and the verdict reads it as unresolved.
 */
export async function findIdentityTiers(
  svc: CaptureClient,
  p: { brokerageId: string; email?: string | null; phone?: string | null; phone_secondary?: string | null; leads?: 'open' | 'open_active' | 'none' },
): Promise<IdentityTierCandidates[]> {
  const tiers: IdentityTierCandidates[] = []
  try {
    tiers.push({ type: 'contact', rows: await findCaptureCandidates(svc, p.brokerageId, { email: p.email, phone: p.phone, phone_secondary: p.phone_secondary }) })
  } catch (e) {
    tiers.push({ type: 'contact', rows: null, refusal: e instanceof Error ? e.message : String(e) })
    return tiers
  }
  if ((p.leads ?? 'open') === 'none') return tiers
  try {
    const found = await findOpenLeadsForPerson(svc, { brokerageId: p.brokerageId, emails: [p.email], phones: [p.phone, p.phone_secondary] })
    if (found.warnings.length) { tiers.push({ type: 'lead', rows: null, refusal: found.warnings.join('; ') }); return tiers }
    if (found.ids.length === 0) { tiers.push({ type: 'lead', rows: [] }); return tiers }
    const { data, error } = await svc.from('leads').select('*').eq('brokerage_id', p.brokerageId).is('contact_id', null).in('id', found.ids)
    if (error) { tiers.push({ type: 'lead', rows: null, refusal: `open-lead candidate read refused: ${error.message}` }); return tiers }
    const rows = ((data ?? []) as Array<Record<string, any>>).filter((r) => r?.id && (p.leads !== 'open_active' || r.is_active === true))
    tiers.push({ type: 'lead', rows })
  } catch (e) {
    tiers.push({ type: 'lead', rows: null, refusal: e instanceof Error ? e.message : String(e) })
  }
  return tiers
}

/**
 * THE SENDER — a person who reaches the office by a call, a text or an e-mail, known only by the address it came from (wave 159
 * Dec 23, lane ID). The provider ingress authenticates the PROVIDER, not the person (owner §6: "Authenticated provider ingress is
 * not proof that a shared sender number uniquely identifies a person"). Judged with NO name: a placeholder label such as
 * "Caller 0101" is not a name and is never compared (it would read as a first-name conflict and call everyone "new"). One record
 * holding the number or the e-mail is that record (phone_only_single_holder / unique_email_no_conflicting_name); two records on
 * a household number are AMBIGUOUS — the caller attaches the message to neither and records the candidate ids; a refused read is
 * UNRESOLVED — the caller captures nobody.
 */
export async function resolveSenderIdentity(
  svc: CaptureClient,
  p: { brokerageId: string; email?: string | null; phone?: string | null; leads?: 'open' | 'open_active' | 'none' },
): Promise<TieredIdentity> {
  const email = String(p.email ?? '').trim().toLowerCase() || null
  // A withheld or malformed caller id ("Anonymous", a short code) is no key at all — never asked as a literal phone value.
  const phone = String(p.phone ?? '').replace(/\D/g, '').length >= 10 ? String(p.phone).trim() : null
  if (!email && !phone) return { kind: 'none', reasons: ['no_sender_key'] }
  const tiers = await findIdentityTiers(svc, { brokerageId: p.brokerageId, email, phone, leads: p.leads ?? 'open' })
  const verdict = judgeIdentityTiers(tiers, { email, phone })
  // THE HOUSEHOLD ACROSS TABLES: the sender has no name, so a contact that alone holds the key is that person only if every OPEN
  // LEAD on the same key is the same person as that contact (an unlinked duplicate of them). A lead under another first name on
  // the household number means the number is SHARED — ambiguous, attached to neither. Asked with the same verdict, record to record.
  if (verdict.kind === 'match' && verdict.type === 'contact') {
    const leadTier = tiers.find((t) => t.type === 'lead')
    if (leadTier && leadTier.rows === null) return { kind: 'held', verdict: 'unresolved', candidates: [], reasons: ['candidate_read_refused', 'identity_not_confirmed'], reason: leadTier.refusal ?? 'open-lead candidate read refused' }
    const c = verdict.row
    const holder: IdentityPerson = { first_name: c.first_name, last_name: c.last_name, email: c.email, phone: c.phone, phone_secondary: c.phone_secondary }
    const others = (leadTier?.rows ?? []).filter((l) => bestCaptureMatch([l], holder).verdict !== 'match')
    if (others.length > 0) {
      return {
        kind: 'held', verdict: 'ambiguous', reasons: ['sender_key_shared_across_records', ...verdict.verdict.reasons],
        candidates: [{ type: 'contact', id: verdict.id }, ...others.map((l) => ({ type: 'lead' as const, id: String(l.id) }))],
        reason: 'the sender\'s number or e-mail is held by a contact AND by an open lead under another name — a shared household key',
      }
    }
  }
  return verdict
}
