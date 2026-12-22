// lib/campaigns/contact-sources.ts
// ─────────────────────────────────────────────────────────────────────────────
// THE CANONICAL contacts.source VOCABULARY — the key a campaign sequence is
// selected by.
//
// OWNER RULING: "the home value and lead magnet contacts should have a source and
// the campaign sequence should be keyed on source. persona column should be
// present. the campaigns should be automatically keyed off when the contact signs
// up for those campaigns automatically (autonomous)."
//
// WHY THIS MODULE HAD TO COME FIRST. contacts.source is free text — no CHECK — so
// nothing stopped one feature writing it two ways. The home-value capture does
// exactly that: app/actions/home-value.ts inserts a contact with
// source: "home_value" in one branch and source: "home_value_tool" in another.
// Keying a sequence on a value the writers do not agree on cannot work: half the
// captures would silently never enrol. So the sources are pinned here, both
// writers use the constant, and the loose spellings already in the database are
// mapped forward by normalizeContactSource() rather than orphaned.
//
// TWO AXES, NOT ONE. See below — contact_type (buyer/seller/both/lifetime_customer)
// and persona (first_time/divorce/probate/fsbo/downsize/…) are independent, and m294
// corrects an earlier migration of mine that conflated them.

import { LIFETIME_CUSTOMER_TYPE, isLifetimeRelationshipType, isRelationshipOnly } from "@/lib/contact-types"

/** Canonical capture sources that a campaign sequence can be keyed on. */
export const CONTACT_SOURCE_HOME_VALUE = "home_value"
export const CONTACT_SOURCE_LEAD_MAGNET = "lead_magnet"

export const CAMPAIGN_KEYED_SOURCES = [
  CONTACT_SOURCE_HOME_VALUE,
  CONTACT_SOURCE_LEAD_MAGNET,
] as const

export type CampaignKeyedSource = (typeof CAMPAIGN_KEYED_SOURCES)[number]

/**
 * Loose spellings already written into contacts.source, mapped onto the canonical
 * key. `home_value_tool` is the one home-value's second insert branch produced.
 * Lead-magnet callers may pass `lead_magnet:<magnet_type>`; the prefix is the key.
 */
const SOURCE_ALIASES: Record<string, CampaignKeyedSource> = {
  home_value: CONTACT_SOURCE_HOME_VALUE,
  home_value_tool: CONTACT_SOURCE_HOME_VALUE,
  home_value_page: CONTACT_SOURCE_HOME_VALUE,
  home_valuation: CONTACT_SOURCE_HOME_VALUE,
  lead_magnet: CONTACT_SOURCE_LEAD_MAGNET,
}

/**
 * PURE — the canonical campaign key for a raw contacts.source value, or null when
 * the source is not one a sequence is keyed on (website, referral, sphere, …).
 * Null is the honest answer: it means "no keyed campaign for this contact",
 * not "enrol them in something arbitrary".
 */
export function normalizeContactSource(raw: string | null | undefined): CampaignKeyedSource | null {
  const t = (raw ?? "").trim().toLowerCase()
  if (!t) return null
  if (SOURCE_ALIASES[t]) return SOURCE_ALIASES[t]
  // `lead_magnet:home_valuation` and friends — the prefix before ':' is the key.
  const prefix = t.split(":")[0]
  return SOURCE_ALIASES[prefix] ?? null
}

// ── The TWO audience axes ────────────────────────────────────────────────────
//
// OWNER: "persona is like a first time home buyer, divorce, probate, expired,
// fsbo, downsizer, senior, etc and contact type is seller, buyer, both,
// lifetime."
//
// They are INDEPENDENT and a campaign needs both. A downsizing seller and a
// first-time buyer are different campaigns — and so are a downsizing seller and
// a divorcing seller. lib/agents/campaign-orchestrator.ts already composes each
// campaign by "trigger + persona + consent state"; this is that persona.

/**
 * WHO they are to us. campaign_sequences.contact_type (m294, narrowed by m539).
 *
 * The COARSE axis of the contacts.contact_type vocabulary, not a second one:
 * `contactTypeForContact` below maps a stored contacts.contact_type onto it. m539
 * retired `lifetime` in favour of `lifetime_customer` on BOTH columns, so the two
 * agree — leaving the coarse axis spelling it `lifetime` would have rebuilt the
 * exact drift that migration removed, one table over (CLAUDE.md §6).
 */
export const CAMPAIGN_CONTACT_TYPES = ["buyer", "seller", "both", LIFETIME_CUSTOMER_TYPE] as const
export type CampaignContactType = (typeof CAMPAIGN_CONTACT_TYPES)[number]

/** Strict admit/reject for an AUTHORED audience — app/actions/campaign-sequences.ts createCampaignSequence refuses an unknown value (lane 93D2). Readers of a stored contact still normalize via contactTypeForContact. */
export function isCampaignContactType(v: string | null | undefined): v is CampaignContactType {
  return !!v && (CAMPAIGN_CONTACT_TYPES as readonly string[]).includes(v)
}

/**
 * WHAT SITUATION brought them to the market. Mirrors the `Persona` union in
 * lib/kernel/types.ts exactly — one vocabulary, two places that must agree, and
 * scripts/campaign-auto-enroll-simulator.ts pins them together.
 */
// `investor` is the fourteenth member — OWNER RULING (2026-08-31), verbatim:
// "investor is a persona and not a contact type." m589 (APPLIED) widened
// contacts_contact_persona_check to admit it. NOTE for the integrator: the
// campaign_sequences persona CHECK still lists thirteen — m591 (WRITTEN, not
// applied) widens it so the two columns stay one vocabulary.
export const CAMPAIGN_PERSONAS = [
  "first_time", "relocated", "luxury", "fsbo", "probate", "upsize",
  "downsize", "military", "divorce", "senior", "expired", "foreclosure",
  "investor", "other",
] as const
export type CampaignPersona = (typeof CAMPAIGN_PERSONAS)[number]

export function isCampaignPersona(v: string | null | undefined): v is CampaignPersona {
  return !!v && (CAMPAIGN_PERSONAS as readonly string[]).includes(v)
}

// TOMBSTONE (CLAUDE.md §1). `LIFETIME_CONTACT_TYPES` was declared HERE as a
// five-value tuple — and, independently, three more times: as a Set in
// lib/kernel/returning-customer.ts, as PAST_CLIENT_TYPES in
// lib/kernel/referral-radar.ts, and with a DIFFERENT membership in
// app/api/cron/lifetime-npv-forecast-rollup/route.ts. Three of the four named
// `lifetime` / `past_client`, which m539 retired, so their `.in("contact_type", …)`
// filters were about to select on values the column can never hold. The survivor is
// lib/contact-types.ts:LIFETIME_CONTACT_TYPES. Its readers (the ads source rule, the
// two simulators) now import it from there — one name, one import path.

/**
 * PURE — the campaign audience type for a contact, or NULL when the contact has none.
 *
 * Defaults to `buyer` for an UNTYPED contact with no relationship tag, matching the resolver engage-contact.ts already
 * uses for situational portal messages: an unknown type is treated as a buyer rather than dropped, so a capture never falls
 * out of the funnel. Retired spellings still resolve — a legacy `past_client` row is still a lifetime customer.
 *
 * MOVED PIN (wave 159, lane CV — owner §3, 2026-12-22: "Sphere is not lifetime history"). Lane CT enrolled a tag-only
 * sphere contact in the LIFETIME sequence — the post-close drip that speaks of the deal they closed with us, which a friend
 * never did. Now: only a lifetime customer by TYPE gets the lifetime audience, and a RELATIONSHIP-ONLY contact (sphere /
 * referral-partner tag, no type) gets NULL — the owner's "unknown type may stay unset" — so only a sequence that names no
 * contact_type admits them (auto-enroll.ts sequenceAdmitsAudience), and the Sphere Manager keeps the relationship. A
 * relationship-only contact is never defaulted to `buyer` either: the tag is positive evidence they are not a prospect.
 */
export function contactTypeForContact(contactType: string | null | undefined, tags?: readonly string[] | null): CampaignContactType | null {
  const t = (contactType ?? "").trim().toLowerCase()
  if (t === "seller") return "seller"
  if (t === "both") return "both"
  if (isLifetimeRelationshipType(t, tags)) return LIFETIME_CUSTOMER_TYPE // the TYPE alone decides — a tag never confers lifetime
  if (isRelationshipOnly(t, tags)) return null
  return "buyer"
}

/**
 * PURE — the contact_type a home-value capture implies. Someone asking what
 * their home is worth is a seller, whatever their type said on the way in — but
 * a known lifetime customer stays lifetime. A relationship-only contact (no type) who asks what their home is worth has
 * stated that intent themselves, so they are a seller for this capture's sequence too.
 */
export function contactTypeForSource(
  source: CampaignKeyedSource,
  contactType: string | null | undefined,
  tags?: readonly string[] | null,
): CampaignContactType | null {
  // tags: a capture that MERGES into a returning contact reads its row back — a relationship-only contact is never a lifetime audience.
  const resolved = contactTypeForContact(contactType, tags)
  if (source === CONTACT_SOURCE_HOME_VALUE && (resolved === "buyer" || resolved === null)) return "seller"
  return resolved
}

/**
 * contacts.contact_persona is free text and has ALREADY drifted from the Persona
 * union — live rows carry `first_time_buyer`, `luxury_buyer`, `listing_seller`,
 * `past_client`, none of which are Persona values. These map the drifted
 * spellings forward; a spelling that encodes a CONTACT TYPE rather than a
 * situation (listing_seller, past_client) has no persona and returns null, so it
 * is never mistaken for one.
 */
// `motivated_seller` is DELIBERATELY NOT A KEY here (owner invited a better
// treatment than the old motivated_seller persona, and this is it): it names
// URGENCY, not a situation, so it maps to NULL persona — no persona-specific
// campaign — never onto a distress persona by guess. The persona says the
// SITUATION (probate / divorce / foreclosure / expired / fsbo / senior already
// name the why), lead_temperature says the urgency, and the scraping pipeline's
// signal record (motivated_seller_signals, motivation_type — FENCED) keeps the
// fact. `investor` needs no alias: it is canonical since m589 and
// normalizeContactPersona passes it through via isCampaignPersona.
const PERSONA_ALIASES: Record<string, CampaignPersona> = {
  first_time_buyer: "first_time",
  firsttime: "first_time",
  first_time_seller: "first_time",
  luxury_buyer: "luxury",
  luxury_seller: "luxury",
  downsizer: "downsize",
  downsizing: "downsize",
  upsizer: "upsize",
  upsizing: "upsize",
  relocation: "relocated",
  veteran: "military",
  // WAVE 159 (lane 159T, OC-14): a PCS move is the military persona, never a contact type (the owner names "military/PCS").
  pcs: "military",
  military_pcs: "military",
  relocating: "relocated",
  pre_foreclosure: "foreclosure",
  expired_listing: "expired",
  for_sale_by_owner: "fsbo",
}

/**
 * PURE — the canonical persona for a raw contacts.contact_persona, or null when
 * the value names no situation. Null means "no persona-specific campaign", which
 * a persona-agnostic sequence still serves.
 */
export function normalizeContactPersona(raw: string | null | undefined): CampaignPersona | null {
  const t = (raw ?? "").trim().toLowerCase()
  if (!t) return null
  if (isCampaignPersona(t)) return t
  return PERSONA_ALIASES[t] ?? null
}

/**
 * PURE — every RAW `contacts.contact_persona` spelling that reads as this canonical
 * persona: the canonical value itself plus every alias that maps onto it.
 *
 * WHY THIS EXISTS AND WHY IT IS DERIVED. `normalizeContactPersona` is the reader —
 * it answers "what persona is this stored row?". A QUERY needs the inverse: "which
 * stored values do I have to ask the database for?". `contacts.contact_persona` is
 * free text with no CHECK and has genuinely drifted (live values on 2026-08-22:
 * first_time_buyer, luxury_buyer, listing_seller, past_client — not one of them a
 * canonical spelling), so a query written as `.in("contact_persona", ["luxury"])`
 * matches nothing and reports it as "no such clients" rather than as drift.
 *
 * It is computed by INVERTING `PERSONA_ALIASES` rather than restating it, so the
 * reader and the query can never disagree about which spellings belong to a
 * persona (CLAUDE.md §6). Adding an alias above automatically widens the query.
 *
 * The only caller today is the ad-audience persona basis
 * (lib/kernel/ads.ts syncAudience), which must not over-match: values that
 * `normalizeContactPersona` deliberately maps to NULL because they encode a
 * CONTACT TYPE rather than a situation (listing_seller, past_client) are absent
 * here too, by construction — they are not in the alias map.
 */
export function rawSpellingsForPersona(persona: CampaignPersona): string[] {
  const out = [persona as string]
  for (const [alias, canon] of Object.entries(PERSONA_ALIASES)) {
    if (canon === persona && !out.includes(alias)) out.push(alias)
  }
  return out
}
