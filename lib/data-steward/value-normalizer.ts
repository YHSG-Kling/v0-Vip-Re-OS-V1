// lib/data-steward/value-normalizer.ts
//
// Data Steward — VALUE normalization for imports. Field-name mapping gets data into
// the right column; this gets the right VOCABULARY into that column. Another CRM's
// "Hot Lead!", "SELLER", "Txt Only", "Pre-Approved!!" must land as our canonical
// 'hot' / 'seller' / 'sms' / 'pre_approved' or reporting and automated runs
// (scorers, ISA routing, segments) silently miss the record forever.
//
// Two tiers:
//   Tier 1 (this module, pure): exact + synonym-table matching. Free, instant,
//     deterministic — covers the common CRM exports.
//   Tier 2 (ai-value-matcher.ts): ONE batched AI call per import run for values
//     tier 1 can't resolve. The AI may only pick from the canonical list below —
//     anything else is rejected by sanitizeEnumValue, so a hallucinated value can
//     never reach a column (the DB check constraint is the last line of defense,
//     not the first).
//
// Unresolved values are NEVER written to the column — the caller preserves them in
// notes, so nothing is dropped and a human (or a later steward pass) can reconcile.
//
// VOCABULARIES ARE GROUNDED IN THE LIVE SCHEMA (do not extend casually):
//   contact_type     — contacts_contact_type_check
//   lead_temperature — contacts_lead_temperature_check
//   lender_status    — contacts_lender_status_check
//   preferred_channel — captureContact's TS contract ('phone'|'email'|'sms')
// buyer_stage / status / lifecycle_state are intentionally NOT importable — they
// are kernel-managed state machines a foreign CRM's labels must not fight.

import { CONTACT_TYPES, LIFETIME_CUSTOMER_TYPE, classifyContactType } from "@/lib/contact-types"

export interface EnumVocabulary {
  /** The canonical values — must mirror the live check constraint exactly. */
  canonical: readonly string[]
  /** Lower-cased synonym → canonical. Keys are matched after trim/lowercase/strip-punct. */
  synonyms: Record<string, string>
  /**
   * RELAYS — spellings an import names that are NOT a value of this column, handed on (never stored) to the ONE writer
   * that reads them elsewhere. contact_type only (wave 159, lane CT — m1361): a relationship spelling ('SOI', 'referral
   * source', 'realtor') becomes 'sphere' / 'referral_partner' and a vendor spelling ('contractor') becomes 'vendor';
   * captureContact's classifyContactType (lib/contact-types.ts) turns the first into a contacts.tags TAG with type NULL
   * and REFUSES the second (a vendor is not a consumer contact, OC-16). normalizeEnumValue never returns a relay — it is
   * not a value of the column — and sanitizeEnumValue never admits one; only normalizeRowEnums hands it back, in `relayed`.
   */
  relays?: Record<string, string>
}

export const ENUM_VOCABULARIES: Record<string, EnumVocabulary> = {
  contact_type: {
    canonical: [
      // m539 collapsed lifetime / lifetime_customer / past_client onto one survivor.
      // m563 REMOVED 'client' entirely (owner: "client isn't a type").
      // This list is the WRITE side: a value outside the live CHECK is refused (23514)
      // and supabase-js resolves the refusal, so the whole imported row is lost silently.
      // m1361 (APPLIED 2026-12-16) narrowed it to the owner's four — buyer, seller, both, lifetime_customer.
      ...CONTACT_TYPES,
    ],
    synonyms: {
      // TOMBSTONE (wave 149, lane 149A — owner ruling 3, m935): `'new lead' | 'cold lead' | 'web lead' | 'internet lead' → 'lead'`
      // and `'potential client' | 'potential' | 'possible client' → 'prospect'` stood here. Neither target is a contact_type any
      // more ('lead' is the acquisition-ladder TABLE, 'prospect' a PLATFORM person) and neither states an intent, so they are
      // not re-pointed: normalizeEnumValue returns { value: null } and the row is filed with contact_type NULL ("intent not yet
      // known") — the same measured decision as the 'client' trio below. Intent survivors: lib/contact-types.ts CONTACT_INTENTS.
      // TOMBSTONE (§1). `'active client' | 'current client' | 'customer' → 'client'`
      // stood here. m563 removed 'client' from contacts_contact_type_check, so all
      // three had become synonyms pointing at a value the DATABASE REFUSES (23514) —
      // and PGRST/postgres refuses the ENTIRE row, so an import row carrying
      // "Active Client" would have been dropped wholesale, silently.
      //
      // THEY ARE NOT RE-POINTED, and that is the same measured decision m563 itself
      // made about the backfill: the correct target depends on the row (a represented
      // buyer is 'buyer', a seller 'seller', a dual-sided move 'both', a closed deal
      // 'lifetime_customer') and this table cannot see the row. Deleting them makes
      // normalizeEnumValue return { value: null, method: null }, which puts the raw
      // string on `unresolved` for the tier-2 matcher and the operator — the vocabulary
      // "we could not read this", which is the fact worth surfacing. Guessing 'buyer'
      // would file a seller under the wrong desk and never be noticed.
      // SURVIVOR of the representation fact: contacts.status / contacts.lifecycle_state.
      // TOMBSTONE (wave 159 Dec 22, lane RF — owner §3/§4, with lane CV's gate): `'past customer' | 'previous client' |
      // 'closed client' | 'past client' | 'sold' | 'lifetime' | 'lifetime customer' → lifetime_customer` stood here. An
      // imported label is not completed-business evidence ("lifetime_customer means a past client with completed business
      // evidence"), so those spellings are no longer synonyms of the type: normalizeRowEnums reports them as a LIFETIME ASK
      // (`lifetimeAsk`, below — never resolved, never relayed, never sent to the AI matcher) and the import files the row with
      // NO type + the 'lifetime_review' tag, or routes it to the verified-close writer when a recorded closed transaction in
      // this tenant names the person (lib/kernel/lifetime-conversion.ts settleLifetimeAskOnRecordedClose, called by the import).
      // MOVED to `relays` below (wave 159, lane CT — m1361): the 'sphere' synonyms (soi, sphere of influence, friend,
      // family, personal). m1361 took 'sphere' out of contacts_contact_type_check, so as SYNONYMS they named a value the
      // database refuses; as relays they still reach captureContact, which files them as the 'sphere' TAG.
      'home buyer': 'buyer', 'homebuyer': 'buyer', 'purchaser': 'buyer', 'buying': 'buyer',
      'first time buyer': 'buyer',
      'home seller': 'seller', 'homeowner selling': 'seller', 'selling': 'seller',
      'listing client': 'seller', 'fsbo': 'seller',
      'buyer and seller': 'both', 'buyer/seller': 'both', 'buy and sell': 'both',
      // RE-POINTED 2026-08-31 (owner ruling: "investor is a persona and not a
      // contact type"; m593 retired 'investor' from contacts_contact_type_check,
      // so these three had become synonyms pointing at a value the DATABASE
      // REFUSES — the same silent-row-drop shape the 'client' tombstone above
      // records). Unlike the 'client' trio, the ruling gives these determinate
      // targets, so they are re-pointed rather than deleted: an investor BUYS
      // (side = buyer; m593's own backfill maps investor→buyer), and a landlord
      // is an owner sourced as a potential SELLER of their rental
      // (lib/lead-pipeline/source-intent-map.ts, quoted at
      // lib/contact-promotion/contact-creator.ts:motivationToContactType).
      // RESIDUAL, recorded: the investing FACT survives on
      // contact_persona='investor' (m589), which a single-field contact_type
      // synonym cannot set — an import path that wants the persona carried must
      // map it separately.
      'real estate investor': 'buyer', 'flipper': 'buyer', 'landlord': 'seller',
      // MOVED to `relays` below (wave 159, lane CT — m1361): the referral-partner synonyms (referral, referral source,
      // partner, and the 2026-09-01 agent / realtor / broker / real estate agent) and the vendor synonyms (contractor,
      // service provider). Neither target is a contact_type since m1361.
      // DELIBERATELY NO SYNONYMS for three spellings the old dead mapper
      // (services/aiMappingService.ts STANDARD_CONTACT_TYPES, deleted — survivor
      // lib/contact-types.ts CONTACT_TYPES) used to admit. Each refuses for the
      // same reason the 'client' tombstone above records — the honest outcome is
      // normalizeEnumValue → {value:null} → unresolved + notes:
      //   'lender'     — a settlement-service counterparty the RESPA gate
      //                  classifies on the vendor/partner ledgers
      //                  (vendors.category='lender' /
      //                  referral_partners.partner_type='mortgage_broker');
      //                  folding onto 'vendor' would lose that distinction.
      //   'commercial' — a property attribute, belongs on
      //                  contacts.property_type='commercial'; a single-field
      //                  contact_type mapping cannot set a second column — the
      //                  same residual the investor re-point above records.
      //   'tc'         — a staff role: users.user_type='tc' +
      //                  contacts.tc_user_id, never a contact_type.
    },
    // m1361 (wave 159, lane CT): the spellings that USED to be synonyms of 'sphere' / 'referral_partner' / 'vendor' — and
    // those three spellings themselves, which used to be canonical — are RELAYS now: same spelling in, same spelling out
    // to captureContact, which reads it through classifyContactType (the tag, or the vendor refusal). Behaviour of the
    // import is unchanged; what changed is that none of them is claimed to be a value of contacts.contact_type any more.
    // 'other' is deliberately NOT a relay: it names nothing (m1361 → NULL), so it stays unresolved and is kept in notes.
    relays: {
      'sphere': 'sphere', 'soi': 'sphere', 'sphere of influence': 'sphere', 'friend': 'sphere', 'family': 'sphere',
      'personal': 'sphere',
      'referral_partner': 'referral_partner', 'referral partner': 'referral_partner',
      // Wave 159 Dec 22 (lane RF, owner §4): TOMBSTONE of 'referral' / 'referral source' / 'partner' → 'referral_partner'. A
      // "Referral" cell does not say whether the person is the one referred, the referrer or a paid partner; those spellings
      // are HELD by normalizeRowEnums (classifyContactType → referralUnclassified) and the import decides from the row's
      // evidence (app/actions/lead-import/import-actions.ts classifyImportReferral) — never relayed onto the partner tag.
      // ADDED 2026-09-01: an external real-estate agent in a contact book is a
      // referral partner (the roster's own concept for "agent as a contact").
      // CAVEAT, recorded: an INTERNAL agent must never arrive through a CSV
      // import — those are agents-table rows, not contacts. If one is
      // mislabelled in an import it lands as a harmless referral_partner
      // TAG, which beats a silent unresolved.
      // CHANGED 2026-12-21 (owner): "sphere of influence like a friend, agent not lifetime" — an agent in a contact
      // book is SPHERE OF INFLUENCE. A referral PARTNER is the one who sends a referral for a cut of the commission
      // (a referral_partners row, chosen in the referral pipeline's "Referred by" picker), not every agent you know.
      'agent': 'sphere', 'realtor': 'sphere',
      'broker': 'sphere', 'real estate agent': 'sphere',
      'vendor': 'vendor', 'contractor': 'vendor', 'service provider': 'vendor',
    },
  },
  lead_temperature: {
    canonical: ['hot', 'warm', 'cold'],
    synonyms: {
      'hot lead': 'hot', 'very hot': 'hot', 'urgent': 'hot', 'a': 'hot', 'a lead': 'hot',
      'high': 'hot', 'high priority': 'hot', '🔥': 'hot',
      'warm lead': 'warm', 'b': 'warm', 'b lead': 'warm', 'medium': 'warm', 'nurture': 'warm',
      'cold lead': 'cold', 'c': 'cold', 'c lead': 'cold', 'low': 'cold', 'long term': 'cold',
      'ice cold': 'cold', 'dormant': 'cold',
    },
  },
  lender_status: {
    canonical: ['cash', 'pre_approved', 'needs_pre_approval', 'unknown'],
    synonyms: {
      'cash buyer': 'cash', 'all cash': 'cash', 'paying cash': 'cash', 'no financing': 'cash',
      'pre-approved': 'pre_approved', 'preapproved': 'pre_approved', 'pre approved': 'pre_approved',
      'approved': 'pre_approved', 'has lender': 'pre_approved', 'pre-qualified': 'pre_approved',
      'prequalified': 'pre_approved', 'pre qual': 'pre_approved',
      'needs financing': 'needs_pre_approval', 'needs lender': 'needs_pre_approval',
      'not approved': 'needs_pre_approval', 'no lender': 'needs_pre_approval',
      'needs pre-approval': 'needs_pre_approval', 'not pre-approved': 'needs_pre_approval',
      'n/a': 'unknown', 'tbd': 'unknown', 'not sure': 'unknown',
    },
  },
  preferred_channel: {
    canonical: ['phone', 'email', 'sms'],
    synonyms: {
      'call': 'phone', 'phone call': 'phone', 'voice': 'phone', 'call me': 'phone',
      'cell': 'phone', 'mobile': 'phone', 'telephone': 'phone',
      'e-mail': 'email', 'email me': 'email', 'mail': 'email',
      'text': 'sms', 'txt': 'sms', 'txt only': 'sms', 'text only': 'sms',
      'text message': 'sms', 'message': 'sms', 'imessage': 'sms', 'whatsapp': 'sms',
    },
  },
}

/**
 * Wave 159 Dec 22 (lane RF, owner §3/§4): the contact_type spellings that ASK for Lifetime Customer — the former synonyms above
 * and the type's own spellings. None of them is evidence: lifetime_customer is conferred by the verified-close writers alone
 * (lib/kernel/lifetime-conversion.ts promoteDealContactsToLifetime), so an import reports them as a lifetime ask.
 */
const LIFETIME_ASK_SPELLINGS: ReadonlySet<string> = new Set([
  'past customer', 'previous client', 'closed client', 'past client', 'sold', 'lifetime', 'lifetime customer',
  LIFETIME_CUSTOMER_TYPE,
])

/** Fields the import path treats as enum-normalizable. */
export const NORMALIZABLE_ENUM_FIELDS = Object.keys(ENUM_VOCABULARIES)

function canon(raw: string): string {
  // trim, lowercase, collapse whitespace, strip trailing/leading punctuation noise
  return raw.trim().toLowerCase().replace(/[!.]+$/g, '').replace(/\s+/g, ' ').trim()
}

export interface NormalizeResult {
  /** The canonical value, or null when unresolved (caller keeps raw in notes). */
  value: string | null
  /** How it resolved — 'exact' | 'synonym' | null (unresolved). */
  method: 'exact' | 'synonym' | null
}

/** Tier 1: exact canonical match, then synonym table. Never guesses. */
export function normalizeEnumValue(field: string, raw: unknown): NormalizeResult {
  const vocab = ENUM_VOCABULARIES[field]
  if (!vocab || typeof raw !== 'string' || !raw.trim()) return { value: null, method: null }
  const c = canon(raw)
  if (vocab.canonical.includes(c)) return { value: c, method: 'exact' }
  // canonical values written with separators ("pre_approved" vs "pre approved")
  const underscored = c.replace(/[\s-]+/g, '_')
  if (vocab.canonical.includes(underscored)) return { value: underscored, method: 'exact' }
  const syn = vocab.synonyms[c]
  if (syn) return { value: syn, method: 'synonym' }
  return { value: null, method: null }
}

/**
 * Gate for tier-2 (AI) output: a proposed canonical value is accepted ONLY if it is
 * literally in the vocabulary. The AI matcher maps through this, so a hallucinated
 * or creative value can never reach a column.
 */
export function sanitizeEnumValue(field: string, proposed: unknown): string | null {
  const vocab = ENUM_VOCABULARIES[field]
  if (!vocab || typeof proposed !== 'string') return null
  const c = canon(proposed)
  return vocab.canonical.includes(c) ? c : null
}

/**
 * scoreToLeadTemperature — score (0–100) → CANONICAL lead_temperature.
 *
 * lead_temperature is a 3-band CHECK (hot/warm/cold) on contacts, leads, AND
 * communication_audit_log. The lead-pipeline urgency scale is 4-band (it adds 'cool'),
 * so a scorer that wrote its 4-band value straight into lead_temperature produced
 * 'cool' — which the CHECK constraint REJECTS, so the score update threw and the
 * score never persisted (silent for every mid-range 40–59 lead). This is the single
 * source for score→temperature so that can't happen: 'cool' collapses into 'cold'.
 */
export function scoreToLeadTemperature(score: number): 'hot' | 'warm' | 'cold' {
  if (score >= 70) return 'hot'
  if (score >= 45) return 'warm'
  return 'cold'
}

export interface RowEnumResult {
  /** field → canonical value (only resolved fields present). */
  resolved: Record<string, string>
  /** field → a RELAY spelling (EnumVocabulary.relays) — not a value of the column; the caller hands it to the writer that
   *  reads it (contact_type → captureContact → classifyContactType: a TAG, or a vendor refusal). Never written to the column. */
  relayed: Record<string, string>
  /** Audit lines for values that were TRANSFORMED (raw ≠ canonical). */
  transforms: string[]
  /** Pairs tier 1 could not resolve — candidates for the batched AI matcher. */
  unresolved: Array<{ field: string; raw: string }>
  /** Wave 159 Dec 22 (lane RF): spellings kept OUT of both the relay and the AI matcher because they are ambiguous by
   *  owner ruling — today a contact_type cell reading "Referral" (who referred whom is decided from the row's evidence). */
  held?: Record<string, string>
  /** Wave 159 Dec 22 (lane RF, owner §3): the contact_type cell ASKED for Lifetime Customer ("Past Client", "Sold", …) — the raw
   *  value. Never resolved to the type (an imported label is not completed-business evidence) and never sent to the AI matcher. */
  lifetimeAsk?: string | null
}

/** Run tier-1 normalization over every enum field present in a mapped import row. */
export function normalizeRowEnums(mapped: Record<string, unknown>): RowEnumResult {
  const resolved: Record<string, string> = {}
  const relayed: Record<string, string> = {}
  const transforms: string[] = []
  const unresolved: Array<{ field: string; raw: string }> = []
  const held: Record<string, string> = {}
  let lifetimeAsk: string | null = null

  for (const field of NORMALIZABLE_ENUM_FIELDS) {
    const raw = mapped[field]
    if (typeof raw !== 'string' || !raw.trim()) continue
    if (field === 'contact_type' && (LIFETIME_ASK_SPELLINGS.has(canon(raw)) || LIFETIME_ASK_SPELLINGS.has(canon(raw).replace(/[\s-]+/g, '_')))) {
      lifetimeAsk = raw.trim()
      transforms.push(`${field}: imported "${raw.trim()}" asks for Lifetime Customer — no type set; Lifetime Customer is set when a closed transaction is recorded for this person`)
      continue
    }
    if (field === 'contact_type' && classifyContactType(raw).referralUnclassified) {
      held[field] = raw.trim()
      transforms.push(`${field}: imported "${raw.trim()}" says referral but not who — held for classification from the row's evidence`)
      continue
    }
    const r = normalizeEnumValue(field, raw)
    const relays = ENUM_VOCABULARIES[field]?.relays
    // Same two spellings normalizeEnumValue tries for a canonical value: as written, then with separators as '_'
    // ("referral-partner" → 'referral_partner', which matched EXACTLY before m1361).
    const relay = r.value || !relays ? undefined : relays[canon(raw)] ?? relays[canon(raw).replace(/[\s-]+/g, '_')]
    if (r.value) {
      resolved[field] = r.value
      if (canon(raw) !== r.value) {
        transforms.push(`${field}: imported "${raw.trim()}" → "${r.value}"`)
      }
    } else if (relay) {
      // Not a value of the column, and never guessed onto one by the AI matcher: handed on to the writer that reads it.
      relayed[field] = relay
      transforms.push(`${field}: imported "${raw.trim()}" is not a ${field} — kept as "${relay}"`)
    } else {
      unresolved.push({ field, raw: raw.trim() })
    }
  }
  return { resolved, relayed, transforms, unresolved, held, lifetimeAsk }
}
