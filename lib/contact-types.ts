// lib/contact-types.ts
// ─────────────────────────────────────────────────────────────────────────────
// THE CONTACT-TYPE VOCABULARY. ONE DEFINITION, DEFINED SO IT CANNOT DRIFT.
//
// OWNER, on contact_type admitting three spellings of one idea: "collapse".
// OWNER: "vocabulary needs to be defined to prevent drifting."
//
// PURE — no I/O, no `server-only` — so scripts/contact-vocabulary-guard.ts can
// import it directly and hold it against the live database.
//
// ── CONTACT INTENT IS buyer | seller | both — NOTHING ELSE (owner ruling 3, 2026-11-03; wave 149, lane 149A) ──
// VERBATIM: "Intent is more the contact persona's situation." — contact INTENT is buyer, seller or both; `prospect` is a
// PLATFORM person (a potential VIPAgents subscriber, platform_prospects), never a tenant lead type; the tenant acquisition
// ladder is raw lead → lead → contact (raw_scraped_leads → leads → contacts), so `lead` is a TABLE, never a contact's type.
//
// THE CANONICAL INTENT FIELD is `contacts.contact_type` restricted to CONTACT_INTENTS (and `leads.lead_type` on the lead row,
// read through `normalizeContactIntent`). `contact_type` also carries ONE RELATIONSHIP class that is NOT intent —
// lifetime_customer — kept, because it answers "who is this person to us", which intent does not. (Until m1361 it carried
// four more: sphere, vendor, referral_partner, other — see the m1361 tombstone in CONTACT_TYPES below for where each went.)
// A contact whose intent is not yet known has contact_type NULL ("we have not learned it"), never a made-up label. The
// situation itself (first-time buyer, probate, relocation …) is the PERSONA (contacts.contact_persona).
//
// TOMBSTONE (149A, m935): 'lead' and 'prospect' leave CONTACT_TYPES and the live CHECK. No survivor VALUE — each one stood for
// "intent unknown" (→ NULL) on a tenant contact; the platform-prospect concept already lives in `platform_prospects`
// (lib/platform/**). Backfill in m935: a linked lead's buyer/seller/both lead_type, else NULL.
//
// ── WHAT THE DATABASE ADMITS (project hrvaqgvukzxfskkcrwbt; m1361, APPLIED 2026-12-16) ──
//
//   contacts_contact_type_check CHECK ((contact_type IS NULL) OR (contact_type = ANY (ARRAY[
//     'buyer','seller','both','lifetime_customer'])))
//
// (ELEVEN values at m563; 'investor' left in m593; 'lead' / 'prospect' left in m935 → EIGHT; m1361 removed 'sphere',
// 'vendor', 'referral_partner' and 'other' → FOUR, the owner's OC-14 ruling.) m563 removed the twelfth, 'client', on the OWNER RULING:
// "client isn't a type". That ruling REVERSES what m539 and this file built two
// waves earlier — m539 deliberately KEPT 'client' while collapsing the lifetime
// spellings, and 'client' was the first member of both rosters below. It is
// recorded as a reversal, not quietly absorbed.
//
// WHY IT WENT (§6). `contact_type` answers ONE question — which side of a
// transaction is this person on — and every other value answers it. 'client'
// answered a DIFFERENT one ("are they represented?"), which every row can already
// answer more precisely as buyer / seller / both / investor. So it was a second
// spelling with the side thrown away. THE REPRESENTATION FACT IS NOT LOST: it
// lives on contacts.STATUS ('representation' / 'active_transaction' /
// 'under_contract' — the vocabulary lib/kernel/compliance.ts::REPRESENTATION_LOCK_STATES
// gates outbound messaging on) and on contacts.LIFECYCLE_STATE. Neither moved.
//
// Before m539 the CHECK also admitted 'lifetime' and 'past_client' — THREE spellings of
// "a person we have already closed with". CLAUDE.md §6: two spellings of one idea
// are a defect, because a scorer cannot match a writer across them. It had already
// cost behaviour here — migration 433 renamed past_client → lifetime_customer and
// left the `contact_type === 'lifetime'` readers behind, so canonical past clients
// were silently classed as BUYERS and got the wrong reel, voicemail and portal
// persona.
//
// ── THE ASYMMETRY THAT MAKES THIS SAFE ──────────────────────────────────────
// READERS stay TOLERANT: a row imported from a CRM sync, a legacy export or a
// hand-typed CSV may still say `past_client`, and `canonicalContactType` maps it
// forward rather than dropping the person on the floor.
// WRITERS and DB FILTERS must name only a SURVIVOR: the database refuses a
// retired spelling on write (23514) and matches nothing on read, and supabase-js
// RESOLVES both — the row is lost, or the query is empty, in silence.
// scripts/contact-vocabulary-guard.ts enforces exactly that split.
//
// TOMBSTONE: app/lib/contact-types.ts was a byte-identical copy of this file's
// first eight lines with no importer anywhere. Deleted; this file is the survivor.

// Type-only: the kernel persona registry (erased at build — this file stays pure and dependency-free at runtime).
import type { Persona } from "@/lib/kernel/types"

/** Every contact_type the live `contacts_contact_type_check` admits (m1361: the three intents + lifetime_customer — the owner's four). */
export const CONTACT_TYPES = [
  // TOMBSTONE (wave 149, lane 149A — owner ruling 3, m935): 'lead' and 'prospect' stood here. A lead is a TABLE on the
  // acquisition ladder (leads), not a contact's type; a prospect is a PLATFORM person (platform_prospects). Neither is an
  // intent. No survivor value: a contact whose intent is unknown carries contact_type NULL.
  // TOMBSTONE (§1): 'client' stood here and was REMOVED by m563 on the owner
  // ruling "client isn't a type". It has NO single survivor value — see the
  // header — so it is not re-pointed anywhere; the representation fact it
  // half-carried survives on contacts.status / contacts.lifecycle_state.
  "lifetime_customer",
  // TOMBSTONE (wave 159, lane CT — owner ruling OC-14, m1361 APPLIED 2026-12-16): 'sphere', 'vendor', 'referral_partner'
  // and 'other' stood here. The live CHECK no longer admits them, so a writer naming one is now a COMPILE error here and a
  // 23514 there. None maps onto a TYPE — each has its survivor elsewhere (m1361 backfilled every row the same way):
  //   'sphere' / 'referral_partner' → contact_type NULL + the TAG of the same spelling on contacts.tags, which is what
  //       classifyContactType (below) reads a legacy spelling as and what captureContact writes; a reader that means the
  //       sphere selects LIFETIME_ROSTER / SPHERE_ROSTER below (lifetime_customer by type OR the tag), never the type.
  //   'vendor' → not a consumer contact at all (OC-16): classifyContactType's `notAConsumerContact: "vendor"`, which
  //       captureContact refuses; a vendor lives under Vendors (vendors.category). m1361 tagged any legacy row
  //       'vendor_review' for a person to move.
  //   'other' → no survivor VALUE: it named nothing. NULL ("Type not set", CONTACT_TYPE_NOT_SET_LABEL) is the honest value.
  // RETIRED_CONTACT_TYPES deliberately gains none of the four: that table maps a spelling onto a TYPE, and m1361 maps
  // these onto no type. Reading stays tolerant through classifyContactType; only storing narrowed.
  // TOMBSTONE (§1/§6): 'investor' stood here and was RETIRED by m593 on the
  // owner ruling "investor is a persona and not a contact type". SURVIVOR for
  // the situation: contacts.contact_persona = 'investor' (m589); the SIDE a
  // legacy investor-typed row belonged to is 'buyer' (m593's backfill), which
  // is what RETIRED_CONTACT_TYPES maps the spelling to below.
  "buyer",
  "seller",
  "both",
] as const

export type ContactType = (typeof CONTACT_TYPES)[number]

/** CONTACT INTENT — owner ruling 3 (2026-11-03): buyer, seller or both. Nothing else is an intent. */
export const CONTACT_INTENTS = ["buyer", "seller", "both"] as const satisfies readonly ContactType[]
export type ContactIntent = (typeof CONTACT_INTENTS)[number]

/**
 * The contact_type values that are a RELATIONSHIP class, not an intent (who the person is to us). ONE since m1361 —
 * lifetime_customer; the four that stood beside it (sphere, vendor, referral_partner, other) left the column (see the
 * tombstone in CONTACT_TYPES). Kept as a list, not collapsed onto LIFETIME_CUSTOMER_TYPE, because it is the second half
 * of a PARTITION the vocabulary guards hold: CONTACT_TYPES = CONTACT_INTENTS + RELATIONSHIP_CONTACT_TYPES, exactly.
 */
export const RELATIONSHIP_CONTACT_TYPES = ["lifetime_customer"] as const satisfies readonly ContactType[]

/**
 * The ONE intent reader for every spelling a writer has used ("buying" / "selling" on the lead desk, "buyer and seller" in an
 * import, a lead_type of "buyer"). Returns null when the value states no intent ("unknown", "prospect", "lead", "investor" — an
 * investor is a PERSONA — "distress" — a situation). Readers that hold a contact_type use `contactIntentOf`.
 */
const INTENT_SPELLINGS: Readonly<Record<string, ContactIntent>> = Object.freeze({
  buyer: "buyer", buying: "buyer", buy: "buyer", purchaser: "buyer", "home buyer": "buyer", homebuyer: "buyer",
  seller: "seller", selling: "seller", sell: "seller", "home seller": "seller",
  both: "both", "buyer and seller": "both", "buyer/seller": "both", "buy and sell": "both", "buying and selling": "both", dual: "both",
})
export function normalizeContactIntent(raw: string | null | undefined): ContactIntent | null {
  const t = String(raw ?? "").trim().toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " ")
  return t ? INTENT_SPELLINGS[t] ?? null : null
}

/** PURE — the intent a stored contact_type carries, or null (a relationship class, NULL, or an unreadable spelling). */
export function contactIntentOf(contactType: string | null | undefined): ContactIntent | null {
  const c = canonicalContactType(contactType)
  return c !== null && (CONTACT_INTENTS as readonly string[]).includes(c) ? (c as ContactIntent) : null
}

const CONTACT_TYPE_SET = new Set<string>(CONTACT_TYPES)

/** The canonical "we have already closed with this person" contact_type. */
export const LIFETIME_CUSTOMER_TYPE = "lifetime_customer" as const

/**
 * Audience-segment string used by app-layer filters (campaigns, automations, AI
 * prompts) and by the `lifetime_customers` ad source rule. NOT a contact_type and
 * NOT DB-enforced — a different function, deliberately spelled differently so the
 * two are never confused at a call site.
 */
export const LIFETIME_CUSTOMER_SEGMENT = "lifetime_customers" as const

/**
 * RETIRED SPELLINGS → their survivor. THE ONLY PLACE a retired spelling is named.
 *
 * `lifetime` and `past_client` were removed from the CHECK by m539; `past_seller`
 * never was a legal contact_type at all (it was written by the listing-close path
 * before migration 433 and is kept here so an old row still reads correctly).
 *
 * A guard asserts that NO key here is a value the live CHECK still admits, and
 * that EVERY value here is one it does — so this table can never quietly become a
 * map onto something the database also refuses.
 *
 * `client` (removed from the CHECK by m563) IS DELIBERATELY NOT A KEY HERE, and
 * that is the whole difference between a COLLAPSE and a REMOVAL. m539 collapsed
 * three spellings onto a survivor every row could be mapped to. m563 removed a
 * value whose correct replacement DEPENDS ON THE ROW — a represented buyer is
 * 'buyer', a seller 'seller', a dual-sided move 'both', a closed deal
 * 'lifetime_customer' — so there is nothing honest to put on the right-hand side.
 * `canonicalContactType('client')` therefore returns NULL, which is exactly what
 * the doc below says null means: "we could not read this", a fact worth finding,
 * rather than a silent mislabelling of a represented client as a past one.
 */
export const RETIRED_CONTACT_TYPES: Readonly<Record<string, ContactType>> = Object.freeze({
  lifetime: LIFETIME_CUSTOMER_TYPE,
  past_client: LIFETIME_CUSTOMER_TYPE,
  past_seller: LIFETIME_CUSTOMER_TYPE,
  // m593: the retired investor TYPE maps to its side; the situation it really
  // named lives on contact_persona='investor' (m589) and is written by the
  // creators — the tolerant reader only decides the side.
  investor: "buyer",
})

/**
 * PURE — the storable contact_type for any spelling, or `null` when the value is
 * not a contact_type at all.
 *
 * Returning `null` rather than guessing is deliberate: an unrecognised value is
 * NOT quietly mapped to `other`, because "we could not read this" and "this person
 * declared no type" are different facts and only the first one is a bug worth
 * finding. Callers that need a fallback pick it themselves, visibly.
 */
export function canonicalContactType(contactType: string | null | undefined): ContactType | null {
  const t = (contactType ?? "").trim().toLowerCase()
  if (!t) return null
  if (CONTACT_TYPE_SET.has(t)) return t as ContactType
  return RETIRED_CONTACT_TYPES[t] ?? null
}

/** PURE — is this a contact_type the database will accept, exactly as written? */
export function isStorableContactType(contactType: string | null | undefined): contactType is ContactType {
  return CONTACT_TYPE_SET.has((contactType ?? "").trim().toLowerCase())
}

/**
 * PURE — canonical test for "is this contact_type the lifetime customer".
 *
 * Deliberately TOLERANT of the retired spellings (see the asymmetry note above):
 * it reads stored data, it does not author it. Every persona resolver in the OS
 * goes through this — reel persona, situational voicemail, portal role, the sphere
 * agent — so that a legacy row cannot get a buyer's script.
 */
export function isLifetimeCustomerType(contactType: string | null | undefined): boolean {
  return canonicalContactType(contactType) === LIFETIME_CUSTOMER_TYPE
}

/**
 * contact_type values that mean an ESTABLISHED, POST-CLOSE relationship — the
 * roster the sphere/referral/win-back/audience lanes all select on.
 *
 * ── ONE SET, FOUR PLACES THAT USED TO SPELL IT SEPARATELY (CLAUDE.md §1, §6) ──
 * This lived, independently, as:
 *   lib/campaigns/contact-sources.ts   LIFETIME_CONTACT_TYPES (tuple, 5 values)
 *   lib/kernel/returning-customer.ts   LIFETIME_CONTACT_TYPES (Set, 5 values)
 *   lib/kernel/referral-radar.ts       PAST_CLIENT_TYPES      (tuple, 5 values)
 *   app/api/cron/lifetime-npv-forecast-rollup/route.ts LIFETIME_CONTACT_TYPES
 *                                                             (3 values — different!)
 * Four copies, three of which named `lifetime`/`past_client`, which m539 retired:
 * every one of those `.in("contact_type", …)` / `.or("contact_type.eq.…")` filters
 * was about to start selecting on values the column can never hold. The fourth had
 * already drifted to a different membership, so the "lifetime roster" meant three
 * different populations depending on which lane you asked.
 *
 * All four now import THIS. Every member is admitted by the live CHECK, and the
 * guard proves it.
 *
 * ── m563 SHRANK THIS ROSTER FROM THREE TO TWO, AND THAT IS A BEHAVIOUR CHANGE ──
 * 'client' was the first member and the owner ruled it out of the vocabulary
 * entirely. It is REMOVED here rather than left to rot, because the database now
 * refuses it on write and matches nothing on read — and supabase-js RESOLVES both
 * (CLAUDE.md §3), so a filter naming it would narrow silently, not loudly.
 *
 * WHAT THAT ACTUALLY CHANGES: every `.in("contact_type", LIFETIME_CONTACT_TYPES)`
 * reader below now selects {lifetime_customer, sphere} instead of
 * {client, lifetime_customer, sphere}. On hrvaqgvukzxfskkcrwbt the selected
 * population is UNCHANGED — the live census is buyer 2, lifetime_customer 1,
 * seller 1, with ZERO rows on 'client' and zero on 'sphere' — so the roster
 * resolves to the same one row it did before. The change is real in code and
 * nil in data today; it will not stay nil once tenants have volume.
 *
 * ── m1361 MOVED 'sphere' OFF THE TYPE AND ONTO THE TAG (wave 159, lane CT) ──
 * The live CHECK now admits four values and 'sphere' is not one of them, so this TYPE
 * list is lifetime_customer alone. The sphere did not leave the roster — it moved
 * columns: a sphere contact is contact_type NULL + contacts.tags ∋ 'sphere' (what
 * captureContact writes and what m1361 backfilled). The ROSTER is therefore TWO
 * halves (lane CT put this list + the 'sphere' tag on LIFETIME_ROSTER), and a
 * reader that means the relationship book selects THE ROSTER
 * (`.or(contactRosterOrFilter(…))`, `isOnContactRoster`), never this list alone.
 * Lane CV (below) moved that tag to SPHERE_MANAGER_ROSTER: LIFETIME_ROSTER is this list alone. A reader that means PAST CLIENTS ONLY (people we closed with — the
 * ads "Your past clients" audience, lib/ads/audience-source-rules.ts) keeps this
 * list alone.
 *
 * ── 2026-12-22 (wave 159, lane CV — owner §3): THE SPHERE IS NOT LIFETIME HISTORY ──
 * OWNER, verbatim: "Never classify an ordinary friend, family member, sphere member or known professional as a Lifetime
 * Customer solely from their relationship." / "Sphere is not lifetime history." / "A sphere-only record must not be treated
 * as a proven lifetime customer merely because it previously received sphere/lifetime nurture."
 * Lane CT's m1361 work kept the pre-m1361 population of the lifetime roster by putting the 'sphere' TAG beside the type, so
 * every lifetime reader — the referral radar's "your past client", the returning-customer "a past client is active again",
 * the lifetime NPV forecast, the twin's lifetime count, the lifetime campaign sequence, the anniversary/memory video — read
 * a sphere friend as a past client. That pin is MOVED: LIFETIME_ROSTER is now this TYPE list alone (proven completed
 * business — the type is conferred only by the verified-close writers, lib/kernel/lifetime-conversion.ts and
 * lib/application/listing-lifecycle.ts). The Sphere Manager still LOOKS AFTER every sphere member: a reader that means
 * "who the Sphere Manager owns" (routing, the work-my-sphere list) selects SPHERE_MANAGER_ROSTER below, which names the
 * same people the old lifetime roster did and claims no history about any of them.
 */
export const LIFETIME_CONTACT_TYPES = [
  "lifetime_customer",
] as const satisfies readonly ContactType[]

/**
 * The TYPE half of the sphere/gifting/referral roster (SPHERE_ROSTER below), which
 * addresses the whole relationship book rather than only people who closed a deal
 * with us. Four members → three at m563; three → one at m1361, when 'sphere' and
 * 'referral_partner' moved off contact_type onto contacts.tags (SPHERE_RELATIONSHIP_TAGS).
 * Same TYPE membership as LIFETIME_CONTACT_TYPES today; the two rosters differ in
 * their TAG half — the referral partners ride the sphere roster, not the lifetime one.
 */
export const SPHERE_CONTACT_TYPES = [
  "lifetime_customer",
] as const satisfies readonly ContactType[]

// TOMBSTONE (wave 159, lane CV — owner §3, 2026-12-22): `LIFETIME_RELATIONSHIP_TAGS = ["sphere"]` stood here — the tag
// half that put every sphere member on the LIFETIME roster. A relationship never confers lifetime history, so the lifetime
// roster has no tag half any more. SURVIVOR for the population it carried (who the Sphere Manager looks after):
// SPHERE_MANAGER_TAGS / SPHERE_MANAGER_ROSTER below — same spelling, honest name, no history claimed.

/**
 * The contacts.tags spelling of a sphere-of-influence member (friend, family, a known agent / realtor / broker — owner
 * 2026-12-21: "sphere of influence like a friend, agent not lifetime"). The spelling is the one classifyContactType reads a
 * legacy type as (RELATIONSHIP_TAG_SPELLINGS) and captureContact writes — the vocabulary guard holds the two together.
 */
export const SPHERE_MANAGER_TAGS = ["sphere"] as const

/** m1361 — the contacts.tags spellings on the SPHERE roster: the sphere and the referral partners beside it. */
export const SPHERE_RELATIONSHIP_TAGS = ["sphere", "referral_partner"] as const

/** A relationship roster: a contact is on it when its TYPE is one of `types` OR its tags name one of `tags`. */
export interface ContactRoster {
  readonly types: readonly ContactType[]
  readonly tags: readonly string[]
}

/**
 * THE LIFETIME ROSTER — PROVEN past clients: lifetime_customer by TYPE, and nothing else (owner §3, 2026-12-22). No tag puts
 * a contact on it. (m1361 → 2026-12-22 it also carried the 'sphere' tag; that is the pin lane CV moved — see the tombstone
 * above.) Readers that SAY or RELY ON completed business read this: the referral radar's past-client pull, the lifetime
 * NPV forecast, the twin's lifetime count, the returning-customer loop.
 */
export const LIFETIME_ROSTER: ContactRoster = Object.freeze({ types: LIFETIME_CONTACT_TYPES, tags: [] as readonly string[] })

/**
 * THE SPHERE MANAGER'S BOOK — who the Sphere Manager LOOKS AFTER: every lifetime customer (by type) and every sphere member
 * (the 'sphere' tag). It is an OWNERSHIP roster, never a history claim: a sphere member on it is still NOT a lifetime
 * customer, and a reader that says "past client" must read LIFETIME_ROSTER instead. Referral partners are not on it — a
 * referral partner is the referral pipeline's (SPHERE_ROSTER, the wider relationship book, carries them).
 */
export const SPHERE_MANAGER_ROSTER: ContactRoster = Object.freeze({ types: LIFETIME_CONTACT_TYPES, tags: SPHERE_MANAGER_TAGS })

/** THE SPHERE ROSTER — the whole relationship book: lifetime_customer by type, or tagged 'sphere' / 'referral_partner'. (Before m1361: contact_type ∈ {lifetime_customer, sphere, referral_partner}.) */
export const SPHERE_ROSTER: ContactRoster = Object.freeze({ types: SPHERE_CONTACT_TYPES, tags: SPHERE_RELATIONSHIP_TAGS })

/**
 * PURE — the PostgREST `.or()` TERMS that select a roster: `contact_type.in.(…)` for the type half and ONE
 * `tags.cs.{tag}` (array contains) per tag for the tag half. One tag per term on purpose: a comma inside `{…}` is part
 * of the value to PostgREST, but a hand-split grammar (a proof's fake, a log reader) would cut there — one element per
 * term has no comma to mis-split, and ANY of the terms matching is exactly "the tags overlap the roster's tags".
 * Readers that add their own terms (the referral radar's nurture_status arm) spread these; the rest use
 * `contactRosterOrFilter`. The tenant predicate stays a separate `.eq("brokerage_id", …)` beside it — an `.or()` is ANDed
 * with every other filter on the query, never a replacement for one.
 */
export function contactRosterOrTerms(roster: ContactRoster): string[] {
  return [
    ...(roster.types.length ? [`contact_type.in.(${roster.types.join(",")})`] : []),
    ...roster.tags.map((t) => `tags.cs.{${t}}`),
  ]
}

/** PURE — the whole `.or()` filter string for a roster (see contactRosterOrTerms). */
export function contactRosterOrFilter(roster: ContactRoster): string {
  return contactRosterOrTerms(roster).join(",")
}

/**
 * PURE — the ROW form of the same roster: is this contact on it? Type half through canonicalContactType (tolerant of the
 * retired lifetime spellings); tag half from contacts.tags AND from the tag a legacy relationship TYPE spelling reads as
 * (classifyContactType — an imported or pre-m1361 'sphere' / 'referral_partner' row still lands on the roster it was on).
 */
export function isOnContactRoster(
  roster: ContactRoster,
  contact: { contact_type?: string | null; tags?: readonly string[] | null },
): boolean {
  const t = canonicalContactType(contact.contact_type)
  if (t !== null && (roster.types as readonly string[]).includes(t)) return true
  const tags = [...(Array.isArray(contact.tags) ? contact.tags : []), ...classifyContactType(contact.contact_type).tags]
  return tags.some((x) => roster.tags.includes(x))
}

/**
 * PURE — is this contact a PROVEN lifetime customer — on the LIFETIME ROSTER? Tolerant of the retired lifetime spellings.
 *
 * MOVED PIN (wave 159, lane CV — owner §3, 2026-12-22). Lane CT (m1361) made this read the 'sphere' TAG too, so a sphere
 * friend answered TRUE and every caller (the follow-up arbiter, Customer 360, movement signals, the experience planner, the
 * campaign audience, the returning-customer loop) treated them as a past client. A relationship never confers lifetime
 * history: `tags` is still accepted — so a caller holding the row hands it over and the guard can prove a 'sphere' /
 * 'referral_partner' tag changes NOTHING here — but only the TYPE decides. A caller that means "the Sphere Manager looks
 * after this person" asks isSphereManaged instead.
 */
export function isLifetimeRelationshipType(contactType: string | null | undefined, tags?: readonly string[] | null): boolean {
  return isOnContactRoster(LIFETIME_ROSTER, { contact_type: contactType, tags })
}

/**
 * PURE — does the Sphere Manager look after this contact (SPHERE_MANAGER_ROSTER: a lifetime customer by type, or a sphere
 * member by tag — from `tags`, or the tag a legacy 'sphere' TYPE spelling reads as)? OWNERSHIP, never history: a sphere
 * member answers TRUE here and FALSE to isLifetimeRelationshipType.
 */
export function isSphereManaged(contactType: string | null | undefined, tags?: readonly string[] | null): boolean {
  return isOnContactRoster(SPHERE_MANAGER_ROSTER, { contact_type: contactType, tags })
}

/**
 * PURE — a RELATIONSHIP-ONLY record: on the relationship book by a TAG (sphere / referral_partner, or the tag a legacy
 * spelling reads as) and NOT a lifetime customer and NOT a buyer / seller / both. The record the owner's §3 rule is about:
 * it may never be typed lifetime_customer, counted as one, or put in a lifetime audience by its relationship alone.
 */
export function isRelationshipOnly(contactType: string | null | undefined, tags?: readonly string[] | null): boolean {
  if (canonicalContactType(contactType) !== null) return false
  return isOnContactRoster(SPHERE_ROSTER, { contact_type: contactType, tags })
}

// ── LIFETIME IS CONFERRED BY A VERIFIED CLOSE, NEVER BY A DOOR (wave 159, lane CV — owner §3, 2026-12-22) ──────────────
// "lifetime_customer means a past client with completed business evidence." The evidence is the verified closing: the ONE
// lifetime writer (lib/kernel/lifetime-conversion.ts promoteDealContactsToLifetime, called by the transaction close and the
// payout release) and the listing-sold writer (lib/application/listing-lifecycle.ts) stamp BOTH contact_type and
// lifecycle_state = 'lifetime_customer' — and they are the only writers of that lifecycle_state (scripts/wave159-cv-guard.ts
// holds the census). Every OTHER writer — a capture door, an import row through captureContact, the CRM edit form — passes
// a requested lifetime type through `lifetimeTypeWriteVerdict`, which admits it only on that stamp.

/** The contacts.lifecycle_state the verified-close writers stamp beside contact_type (one fact, two columns — m539). */
export const LIFETIME_LIFECYCLE_STATE = LIFETIME_CUSTOMER_TYPE

/**
 * The contacts.tags flag a door leaves when it was ASKED for Lifetime Customer and holds no completed-business evidence:
 * the row is kept, the type is left unset, and a person resolves it (owner §4: "If evidence is insufficient, preserve the
 * row and flag classification for resolution"). Same shape as m1361's 'vendor_review'.
 */
export const LIFETIME_REVIEW_TAG = "lifetime_review" as const

export interface LifetimeTypeWriteVerdict {
  /** The type to store: the requested type, or null when a lifetime request had no evidence. */
  type: ContactTypeChoice | null
  /** Set when a lifetime request was declined — the tag to leave on the row (a door) or the reason to refuse (a form). */
  declined: { tag: typeof LIFETIME_REVIEW_TAG; reason: string } | null
}

/**
 * PURE — may a writer OTHER than the verified-close writers store this contact type? Anything but lifetime_customer passes
 * unchanged. lifetime_customer passes only when the row already carries the verified-close stamp (lifecycle_state =
 * 'lifetime_customer' — the writers above set it with the type), or is already stored as lifetime_customer (an edit that
 * keeps the type is not a new claim) — so a sphere friend, a relationship tag, a form field, an
 * imported label or an agent's click never makes a lifetime customer on its own. Declined requests come back type null.
 */
export function lifetimeTypeWriteVerdict(input: {
  requested: ContactTypeChoice | null
  /** The stored row, when there is one (a merge or an edit). A NEW contact has none — and therefore no evidence. */
  current?: { contact_type?: string | null; lifecycle_state?: string | null } | null
  tags?: readonly string[] | null
  /**
   * Wave 159 Dec 23 (lane FX-C — owner ruling 1/8, verbatim: "that would be a contact type lifetime customer"). THE SECOND
   * EVIDENCE KIND beside the verified-close stamp: an IMPORTED PRIOR CLOSE — the importing agent declared the rows their past
   * clients (or the row carries its own with-us flag) and the row names a closing date. Re-validated HERE (parseable, not in the
   * future); anything else admits nothing. Built only by importRowPriorCloseVerdict below. It is never a transactions row, never
   * production, never consent — and it does NOT write the verified-close stamp (lifecycle_state), which stays the brokerage's own
   * recorded close.
   */
  importedPriorClose?: { closedOn: string } | null
}): LifetimeTypeWriteVerdict {
  if (input.requested !== LIFETIME_CUSTOMER_TYPE) return { type: input.requested, declined: null }
  if ((input.current?.lifecycle_state ?? "") === LIFETIME_LIFECYCLE_STATE) return { type: LIFETIME_CUSTOMER_TYPE, declined: null }
  if (input.importedPriorClose && parseImportClosingDate(input.importedPriorClose.closedOn) !== null) return { type: LIFETIME_CUSTOMER_TYPE, declined: null }
  // KEEPING is not CONFERRING: a row already stored as lifetime_customer re-saved by the edit form keeps its type (refusing
  // would block every unrelated edit of that person). Such a row without the stamp is a DATA question, reported by the lane
  // CV live census (scripts/wave159-cv-guard.ts header), never silently re-typed by a form.
  if (canonicalContactType(input.current?.contact_type) === LIFETIME_CUSTOMER_TYPE) return { type: LIFETIME_CUSTOMER_TYPE, declined: null }
  const relationship = isOnContactRoster(SPHERE_ROSTER, { contact_type: null, tags: input.tags ?? null })
  return {
    type: null,
    declined: {
      tag: LIFETIME_REVIEW_TAG,
      reason: relationship
        ? "A sphere or referral relationship is not a Lifetime Customer. Lifetime Customer is set when a closed transaction is recorded for this person."
        : "Lifetime Customer is set when a closed transaction is recorded for this person — there is none on file yet.",
    },
  }
}

// ── A SPHERE MEMBER IS A CONTACT ONLY ONCE THEY BUY OR SELL WITH US (wave 159 Dec 22, lane SP) ─────────────────────────────
// Owner, 2026-12-22: "sphere is only a contact if they buy or sell with us, otherwise they are a partner." It refines lane CV's
// ruling ("a person is only classified as a contact type if they have ever done business with the agent/team/brokerage so there
// must be listed as a sphere of influence or partner"). The business is the SAME close evidence lifetime uses: the verified-close
// stamp or a stored lifetime type (lifetimeTypeWriteVerdict above), or a recorded closed transaction naming the person on either
// side of a deal (lib/kernel/lifetime-conversion.ts readClosedDealsForContact). Without it, the person is a PARTNER: filed in the
// partner store, never an untyped contact, never dropped.
//
// SURVIVOR (§6, one vocabulary per function) — public.referral_partners. FINDING: the contacts 'referral_partner' TAG (m1361's
// landing for the retired type) and the referral_partners table were two spellings of one idea, "a partner, not a client". A
// tagged contacts row is still a CONTACT — on the contact book, in its counts and production numbers — so the tag cannot say "not
// a contact"; the partner store can, and it is what referrals.partner_id, relationship_edges 'referral_partner', the referrer
// picker, the agreement watch and the reciprocity runner already read. No door writes the tag any more (captureContact routes it
// to the store; scripts/wave159-sp-guard.ts holds the census). SPHERE_RELATIONSHIP_TAGS keeps READING it, so a legacy row (live
// count 0 on 2026-12-22) is never mis-rostered.

// ── THE SPHERE KIND (wave 159 Dec 22, lane FX-B — owner: "Add sphere type", applied live as m1591) ─────────────────────────────
// A sphere partner is the KIND referral_partners.partner_type 'sphere' — the live CHECK admits it, and the m1591 CHECK
// referral_partners_sphere_carries_no_money refuses a 'paid' agreement, a commission split or a flat fee on such a row. Every
// reader and writer that asks "is this partner the agent's personal sphere?" asks `isSpherePartner` below — the per-agent
// dedupe (lib/referrals/referral-record.ts findPartnerCandidates), the close carry (matchSpherePartner), the stated-intent path
// (recordSpherePartnerIntent), the Sphere Manager's list (lib/sphere/next-best-actions.ts listSpherePartners), the business card,
// the partner card (app/dashboard/agent/referrals/page.tsx). agreement_type 'informal' goes back to meaning ONLY "no standing
// arrangement" for ANY partner; a sphere partner is written with it (it has no arrangement), but nothing reads it as the kind.
// TOMBSTONE (§1, §6): `SPHERE_PARTNER_AGREEMENT_TYPE = "informal"` stood here and marked a sphere partner by its AGREEMENT — the
// same value every professional partner may carry ("Informal — no standing arrangement", lib/referrals/partner-vocabulary.ts),
// so an inspector filed with no arrangement read as the agent's friend. SURVIVOR: SPHERE_PARTNER_TYPE + isSpherePartner, the next
// lines (lib/contact-types.ts). Live rows to move: 0 (read 2026-12-22 — referral_partners had 0 rows), so no backfill.

/** referral_partners.partner_type of a sphere-of-influence partner (friend, family, neighbor) — THE kind (m1591). */
export const SPHERE_PARTNER_TYPE = "sphere" as const

/** PURE — THE ONE PREDICATE: is this partner row the agent's personal sphere (partner_type 'sphere')? Fails closed (no row → no). */
export function isSpherePartner(row: { partner_type?: string | null } | null | undefined): boolean {
  return String(row?.partner_type ?? "").trim() === SPHERE_PARTNER_TYPE
}

/** Lane FX-C (owner ruling 4, "Link and flag owner"): the LEAD-timeline fact a business-card scan of an open brokerage lead writes
 *  (public.activities.activity_type — no CHECK on it, live; entity 'lead', metadata.partner_id the partner the card filed). The
 *  writer is lib/referrals/referral-record.ts linkScannedCardToOpenLeads; the reader at conversion is
 *  lib/contact-promotion/contact-creator.ts (a linked SPHERE partner closes out onto the contact). One spelling (CLAUDE.md §6). */
export const MET_IN_PERSON_ACTIVITY_TYPE = "met_in_person" as const

/** The agreement a sphere partner is written with: none standing ('informal'). Never 'paid', never a fee (m1591). */
export const SPHERE_PARTNER_WRITTEN_AGREEMENT = "informal" as const

/** The note line a sphere partner who is a real estate agent the person knows carries (the profession; the KIND stays 'sphere'). */
export const SPHERE_AGENT_YOU_KNOW_NOTE = "An agent you know (a real estate agent) — sphere of influence, not a referral agreement."

/** The relationship tags that, without business evidence, file a person in the partner store instead of the contact book. */
export const PARTNER_ROUTED_TAGS: readonly string[] = SPHERE_RELATIONSHIP_TAGS

export interface SphereTagWriteVerdict {
  /** The ask carries a relationship tag (sphere / referral_partner) — the rule applies. */
  applies: boolean
  /** May a contacts row be written (created or merged)? Only on business evidence, for a typed (buyer / seller / both) ask, or
   *  onto a person ALREADY in the book with a type (a buyer mid-deal stays a contact; the sphere tag still waits for the close). */
  contact: boolean
  /** The tags the contact may carry: the ask's other tags, plus 'sphere' only with business evidence. Never 'referral_partner'. */
  contactTags: string[]
  /** File (or find) the person in the partner store — the relationship kept where it belongs. */
  partner:
    | { kind: "sphere"; partnerType: typeof SPHERE_PARTNER_TYPE; agreementType: typeof SPHERE_PARTNER_WRITTEN_AGREEMENT }
    | { kind: "referral_partner"; partnerType: null; agreementType: null }
    | null
  // TOMBSTONE (lane FX-C, owner ruling 1/8): `lifetimeReview: boolean` stood here — "only the import row's own words show the
  // close: Lifetime Customer waits for a recorded close". The row evidence is now an IMPORTED PRIOR CLOSE, lifetime evidence in its
  // own right, so the field could only ever be false (a write with no reader in lib/ or app/). SURVIVOR: lifetimeTypeWriteVerdict's
  // `importedPriorClose` (this file) types the row; a with-us row with no usable date is flagged by importRowPriorCloseVerdict
  // 'flag' → the import's settle step (lib/kernel/lifetime-conversion.ts settleLifetimeAskOnRecordedClose).
  /** Said to the person who asked (a form's message, an import's audit line, the partner row's note). */
  reason: string | null
}

/**
 * PURE — THE SPHERE RULE. May the 'sphere' relationship stand on a CONTACT? Only when the person has bought or sold with us
 * (evidence: `current` carries the verified-close stamp or a stored lifetime type, or `closedDeals` > 0). An import row that
 * itself records a closing with us (`rowStatesClose`, importRowCloseEvidence — a with-us signal AND a usable closing date: an
 * imported prior close, owner ruling 1/8) is also business. Otherwise the person is a PARTNER: `contact` false, `partner` set. A
 * 'referral_partner' ask always files the partner (the survivor); the tag itself never lands on a contact.
 */
export function sphereTagWriteVerdict(input: {
  tags: readonly string[] | null
  /** The type the door asked for (after classifyContactType); a buyer / seller / both ask is a contact on its own. */
  type?: ContactTypeChoice | null
  /** The matched stored contact, when the person is already in the book. A NEW person has none — and so no close. */
  current?: { contact_type?: string | null; lifecycle_state?: string | null } | null
  /** Recorded closed transactions naming the person (buyer, seller or client side). */
  closedDeals?: number
  /** The import row's own evidence of a completed buy/sell ("Close Date=2024-05-01"), when there is some. */
  rowStatesClose?: string | null
  /**
   * Wave 159 Dec 22 (lane SP2 — owner, asked "When a sphere friend says they want to buy, who gets them first?": "Their agent
   * directly"). The SECOND evidence kind: a sphere partner told their keeping agent they are buying / selling (/ both) and is
   * landed as that agent's assigned contact (lib/referrals/referral-record.ts recordSpherePartnerIntent) — they are now buying or
   * selling WITH us, so the relationship joins the contact. It is never close evidence: it types nobody lifetime (CV's rule).
   */
  statedIntent?: ContactIntent | null
}): SphereTagWriteVerdict {
  const tags = [...(input.tags ?? [])]
  const relationship = tags.filter((t) => PARTNER_ROUTED_TAGS.includes(t))
  if (relationship.length === 0) return { applies: false, contact: true, contactTags: tags, partner: null, reason: null }
  const verified = (input.current?.lifecycle_state ?? "") === LIFETIME_LIFECYCLE_STATE
    || canonicalContactType(input.current?.contact_type) === LIFETIME_CUSTOMER_TYPE
    || (input.closedDeals ?? 0) > 0
  // Lane FX-B (review P2-4): an import row's claim is never read for a referral PARTNER ask — a partner's closings are its own
  // production, not business with us.
  // Lane FX-C (owner ruling 1/8): the row evidence importRowCloseEvidence returns IS an imported prior close (a with-us signal AND
  // a usable closing date) — lifetime evidence (lifetimeTypeWriteVerdict importedPriorClose), so it is business, never a review.
  const claimed = !verified && !relationship.includes("referral_partner") && !!String(input.rowStatesClose ?? "").trim()
  const stated = !verified && !claimed && (CONTACT_INTENTS as readonly string[]).includes(String(input.statedIntent ?? ""))
  const business = verified || claimed || stated
  const typed = (input.type ?? null) !== null
  // Already a typed contact (a buyer or seller mid-deal): they stay a contact — the label never demotes anyone — but the 'sphere'
  // tag still waits for the close; the relationship is kept in the partner store and carried onto them when the deal closes.
  const alreadyTyped = canonicalContactType(input.current?.contact_type) !== null
  const sphereAsked = relationship.includes("sphere")
  const partnerAsked = relationship.includes("referral_partner")
  const contact = business || typed || alreadyTyped
  const contactTags = [...tags.filter((t) => !PARTNER_ROUTED_TAGS.includes(t)), ...(sphereAsked && business ? ["sphere"] : [])]
  const partner: SphereTagWriteVerdict["partner"] = partnerAsked
    ? { kind: "referral_partner", partnerType: null, agreementType: null }
    : sphereAsked && !business ? { kind: "sphere", partnerType: SPHERE_PARTNER_TYPE, agreementType: SPHERE_PARTNER_WRITTEN_AGREEMENT } : null
  const reason = !contact
    ? (partnerAsked
        ? "A referral partner is kept in Referral Partners, not in the contact book — no agreement or fee was created from this."
        : "Not added as a contact: someone in your sphere is a contact only once they buy or sell with you. Kept as a sphere partner (Referral Partners); they become a contact, keeping the sphere relationship, when a closed transaction is recorded for them.")
    : claimed
      ? `Kept as a contact with the sphere relationship: the import records a closing with you (${String(input.rowStatesClose).trim()}) — an imported prior close, never a transaction of this brokerage.`
      : stated && sphereAsked
        ? `A contact of their own agent, keeping the sphere relationship: they said they are ${input.statedIntent === "both" ? "buying and selling" : input.statedIntent === "seller" ? "selling" : "buying"} with you. Lifetime Customer waits for a recorded closed transaction.`
      : partnerAsked ? "A referral partner is kept in Referral Partners; the contact record does not carry the partner tag."
      : sphereAsked && !business ? "Already a contact; the sphere relationship is kept in Referral Partners and joins this contact when a closed transaction is recorded for them." : null
  return { applies: true, contact, contactTags, partner, reason }
}

/**
 * PURE — the PROFESSION a sphere spelling names: a known agent / realtor / broker is a real estate agent. Lane FX-B: it no longer
 * picks the partner_type (a sphere ask always files the KIND SPHERE_PARTNER_TYPE — personal, never a fee); the capture writes it
 * into the partner's note ("An agent you know"), which the Sphere Manager's list reads back.
 */
export function relationshipPartnerType(raw: string | null | undefined): "real_estate_agent" | "other" {
  const key = String(raw ?? "").trim().toLowerCase().replace(/[\s/&-]+/g, "_").replace(/_+/g, "_").replace(/^_|_$/g, "")
  return ["agent", "realtor", "real_estate_agent", "broker"].includes(key) ? "real_estate_agent" : "other"
}

/**
 * WHAT AN IMPORT ROW MAY CLAIM ABOUT BUSINESS WITH US (lane FX-B, review P2-4 — owner: "that would be a contact type lifetime
 * customer", answering whether past clients an agent CLOSED WITH, imported with a closing date, are contacts). Two signals, BOTH
 * required: an explicit WITH-US flag (the row says this person was our client) AND a parseable, not-future CLOSING date.
 * TOMBSTONE (§1): the single key list that stood here read a purchase / last-sale date (public record — anyone's sale) and a
 * closings / homes-sold count (an agent's OWN production) as "bought or sold with us", so a farm list or a list of agents made
 * contacts of strangers. Those columns are now NOT_EVIDENCE: kept and named in the row's note (importRowCloseUnproven), never
 * business on their own.
 * Lane FX-C (owner ruling 1/8): the with-us signal may also be the import's past-clients DECLARATION, and a sold / sale /
 * settlement date joined the closing list — beside a with-us signal it is the close; alone it is still nothing. Purchase /
 * last-sale dates and production counts stay never-evidence.
 */
const ROW_WITH_US_FLAG_KEYS = ["past_client", "bought_with_us", "sold_with_us", "client_closed"]
// Lane FX-C (owner ruling 1/8): BESIDE a with-us signal, the date may sit in a closing / close / closed, sold / sale or settlement
// column. WITHOUT one, no date column counts (importRowPriorCloseVerdict reads none of them).
const ROW_CLOSING_DATE_KEYS = ["close_date", "closed_date", "closing_date", "date_closed", "closed_on", "last_close_date", "last_closing_date", "last_closing", "sold_date", "sale_date", "date_sold", "settlement_date", "settled_date", "date_settled", "settlement"]
// Public record — anyone's purchase or last sale. Never evidence, not even beside a with-us signal.
const ROW_PUBLIC_RECORD_DATE_KEYS = ["purchase_date", "purchased_date", "date_purchased", "last_sale_date", "last_transaction_date"]
const ROW_PRODUCTION_COUNT_KEYS = ["closings", "closed_deals", "deals_closed", "transactions_closed", "closed_transactions", "number_of_closings", "past_transactions", "homes_bought", "homes_sold", "times_bought", "times_sold"]
/** The side the agent represented, when a column gives it (owner ruling 1/8: "side if given"). */
const ROW_SIDE_KEYS = ["side", "deal_side", "transaction_side", "client_side", "represented", "represented_side", "buyer_or_seller"]
/** The brokerage the close happened at, when the import names a PREVIOUS one (owner ruling 1/8: "prior brokerage"). */
const ROW_PRIOR_BROKERAGE_KEYS = ["prior_brokerage", "previous_brokerage", "former_brokerage", "closed_at_brokerage", "brokerage_at_closing"]
const ROW_NO_RE = /^(n|no|none|false|0|n\/a|na|-|never)$/i
const ROW_YES_RE = /^(y|yes|true|x|1)$/i

/** PURE — a closing-date cell read STRICTLY: YYYY-MM-DD or M/D/YYYY (M/D/YY → 20YY), a real calendar day, 1900 or later, not after
 *  `now`. Anything else is null (unparseable or future — not evidence). */
// internal helper — called in-file by lifetimeTypeWriteVerdict / importRowPriorCloseVerdict / importRowCloseUnproven (not exported)
function parseImportClosingDate(raw: unknown, now: Date = new Date()): string | null {
  const t = String(raw ?? "").trim()
  let y: number, m: number, d: number
  let hit = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(t)
  if (hit) { y = +hit[1]; m = +hit[2]; d = +hit[3] } else {
    hit = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(t)
    if (!hit) return null
    m = +hit[1]; d = +hit[2]; y = hit[3].length === 2 ? 2000 + +hit[3] : +hit[3]
  }
  const dt = new Date(Date.UTC(y, m - 1, d))
  if (y < 1900 || dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  if (dt.getTime() > today) return null
  return dt.toISOString().slice(0, 10)
}

function importRowCells(row: Record<string, unknown> | null | undefined): Array<{ label: string; key: string; text: string }> {
  const out: Array<{ label: string; key: string; text: string }> = []
  for (const [k, v] of Object.entries(row ?? {})) {
    if (v === null || v === undefined) continue
    const text = String(v).trim()
    if (!text || ROW_NO_RE.test(text)) continue
    out.push({ label: k.trim(), key: k.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, ""), text })
  }
  return out
}

// ── AN IMPORTED PRIOR CLOSE (wave 159 Dec 23, lane FX-C — owner ruling 1/8, verbatim: "that would be a contact type lifetime
// customer") ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Past clients the importing agent CLOSED WITH (at this brokerage or a previous one), imported with a closing date, land as
// contact_type lifetime_customer, assigned to the importing agent. THE WITH-US SIGNAL is one of: the import's ONE declaration
// ("These are my past clients — people I closed a sale or purchase with", app/dashboard/admin/import/page.tsx → runImport
// `pastClients`), or the row's own flag (Past Client / Bought With Us / Sold With Us = yes). With it, a parseable, not-future
// closing date is lifetime evidence (lifetimeTypeWriteVerdict importedPriorClose). Without it, no date column counts. A with-us row
// whose date is missing, unparseable or in the future is preserved and FLAGGED (never typed lifetime); a referral PARTNER row never.
// It is provenance on the contact (contacts.metadata IMPORTED_PRIOR_CLOSE_METADATA_KEY) — never a transactions row, never
// production / GCI, never a lead, never consent.

/** contacts.metadata key the imported prior close's provenance is stored under (captureContact writes it, fill-if-empty). */
export const IMPORTED_PRIOR_CLOSE_METADATA_KEY = "imported_prior_close" as const

export type ImportRowPriorCloseVerdict =
  | { kind: "evidence"; closedOn: string; side: ContactIntent | null; priorBrokerage: string | null; withUs: "declared" | "row_flag"; evidence: string }
  | { kind: "flag"; withUs: "declared" | "row_flag"; reason: string }
  | { kind: "none" }

function importRowSide(cells: ReadonlyArray<{ key: string; text: string }>): ContactIntent | null {
  const bought = cells.some((c) => c.key === "bought_with_us" && ROW_YES_RE.test(c.text))
  const sold = cells.some((c) => c.key === "sold_with_us" && ROW_YES_RE.test(c.text))
  if (bought && sold) return "both"
  if (bought) return "buyer"
  if (sold) return "seller"
  const cell = cells.find((c) => ROW_SIDE_KEYS.includes(c.key))
  const v = String(cell?.text ?? "").trim().toLowerCase()
  if (/^(both|dual|buyer and seller|buyer & seller|buy and sell)$/.test(v)) return "both"
  if (/^(buyer|buy|buying|bought|purchase|purchaser|buyer side|buyer's side)$/.test(v)) return "buyer"
  if (/^(seller|sell|selling|sold|sale|listing|listing side|seller side|seller's side)$/.test(v)) return "seller"
  return null
}

/**
 * PURE — THE IMPORT ACTION'S CORE for a past client (owner ruling 1/8). `declaredPastClients` is the import's ONE declaration (the
 * caller passes it only for a declaring AGENT's own, non-purchased list); `partnerRow` is a referral-partner row (never evidence);
 * `importingAgent` false (the importer has no agents row) turns a with-us row into a flag.
 *   evidence — a with-us signal AND a parseable, not-future closing date: closedOn (ISO), the side when a column gives it, the
 *              prior brokerage when the import names one, and the evidence sentence for the row's note;
 *   flag     — a with-us signal but the date is missing, unparseable or in the future: preserved, never typed lifetime;
 *   none     — no with-us signal (a public-record date or a production count alone is never evidence).
 */
export function importRowPriorCloseVerdict(
  row: Record<string, unknown> | null | undefined,
  opts: { declaredPastClients?: boolean; declaredPriorBrokerage?: string | null; partnerRow?: boolean; importingAgent?: boolean; now?: Date } = {},
): ImportRowPriorCloseVerdict {
  if (opts.partnerRow) return { kind: "none" }
  const now = opts.now ?? new Date()
  const cells = importRowCells(row)
  const flag = cells.find((c) => ROW_WITH_US_FLAG_KEYS.includes(c.key) && ROW_YES_RE.test(c.text))
  const withUs: "declared" | "row_flag" | null = flag ? "row_flag" : opts.declaredPastClients === true ? "declared" : null
  if (!withUs) return { kind: "none" }
  // "assigned to the importing agent" (owner ruling 1/8): a past client is an AGENT's — an import with no importing agent (a lead
  // desk seat with no agents row) keeps the row and flags it; nobody is guessed as the agent who closed.
  if (opts.importingAgent === false) return { kind: "flag", withUs, reason: "no importing agent to keep this past client (the import was run by a seat with no agent record)" }
  const date = cells.find((c) => ROW_CLOSING_DATE_KEYS.includes(c.key) && parseImportClosingDate(c.text, now) !== null)
  if (!date) {
    const bad = cells.find((c) => ROW_CLOSING_DATE_KEYS.includes(c.key))
    return {
      kind: "flag", withUs,
      reason: bad
        ? `the closing date (${bad.label}=${bad.text}) is not a usable date, or is in the future`
        : "no closing date on the row (a Close / Closing / Sold / Sale / Settlement Date column)",
    }
  }
  const named = cells.find((c) => ROW_PRIOR_BROKERAGE_KEYS.includes(c.key))?.text ?? String(opts.declaredPriorBrokerage ?? "").trim()
  return {
    kind: "evidence",
    closedOn: parseImportClosingDate(date.text, now) as string,
    side: importRowSide(cells),
    priorBrokerage: named ? named.slice(0, 120) : null,
    withUs,
    evidence: `${flag ? `${flag.label}=${flag.text}` : "Declared your past clients"}; ${date.label}=${date.text}`,
  }
}

/**
 * PURE — the import row's OWN evidence that this person closed WITH US: a with-us signal (the row's Past Client / Bought With Us /
 * Sold With Us = yes, or — lane FX-C — the import's past-clients declaration) AND a closing date that parses and is not in the
 * future. Returns the evidence sentence ("Past Client=Yes; Close Date=2024-05-01") or null. It is the evidence side of
 * importRowPriorCloseVerdict (one reading, two shapes). Never asked for a referral PARTNER row (the importer and the verdict both
 * refuse it).
 */
export function importRowCloseEvidence(row: Record<string, unknown> | null | undefined, now: Date = new Date(), opts: { declaredPastClients?: boolean } = {}): string | null {
  const v = importRowPriorCloseVerdict(row, { now, declaredPastClients: opts.declaredPastClients })
  return v.kind === "evidence" ? v.evidence : null
}

/**
 * PURE — what the row SAYS about past deals that is NOT evidence of business with us (preserve and flag, §4): a public-record
 * purchase / last-sale date, a production count, a with-us signal with no usable closing date, a closing date with no with-us
 * signal, or a closing date that does not parse / is in the future. Returns a sentence for the row's note, or null when there is
 * nothing.
 */
export function importRowCloseUnproven(row: Record<string, unknown> | null | undefined, now: Date = new Date(), opts: { declaredPastClients?: boolean } = {}): string | null {
  if (importRowCloseEvidence(row, now, opts)) return null
  const declared = opts.declaredPastClients === true
  const cells = importRowCells(row)
  const seen: string[] = []
  for (const c of cells) {
    if (ROW_PUBLIC_RECORD_DATE_KEYS.includes(c.key)) seen.push(`${c.label}=${c.text} (a sale on public record, not a deal with you)`)
    else if (ROW_PRODUCTION_COUNT_KEYS.includes(c.key) && Number(c.text.replace(/[^0-9.]/g, "")) > 0) seen.push(`${c.label}=${c.text} (someone's own production, not a deal with you)`)
    else if (ROW_CLOSING_DATE_KEYS.includes(c.key)) seen.push(parseImportClosingDate(c.text, now) ? `${c.label}=${c.text} (no Past Client / Bought With Us / Sold With Us flag on the row, and the import was not declared your past clients)` : `${c.label}=${c.text} (not a usable date, or in the future)`)
    else if (ROW_WITH_US_FLAG_KEYS.includes(c.key) && ROW_YES_RE.test(c.text)) seen.push(`${c.label}=${c.text} (no usable closing date on the row)`)
  }
  if (declared && !cells.some((c) => ROW_CLOSING_DATE_KEYS.includes(c.key) || (ROW_WITH_US_FLAG_KEYS.includes(c.key) && ROW_YES_RE.test(c.text)))) seen.push("declared your past client, but the row has no closing date")
  return seen.length ? `Not taken as business with you — kept for review: ${seen.join("; ")}.` : null
}

/**
 * THE TWO SIDES of a represented contact (wave 108 owner ruling: the Shopping Agent reads BUYER
 * contacts, the Listing Concierge reads SELLER contacts; a dual-sided move — 'both' — is on both).
 * DB filter lists (survivor spellings only); readers holding a row use the predicates below.
 */
export const BUYER_SIDE_CONTACT_TYPES = ["buyer", "both"] as const satisfies readonly ContactType[]
export const SELLER_SIDE_CONTACT_TYPES = ["seller", "both"] as const satisfies readonly ContactType[]
/** PURE — may this contact tour / shop (buyer | both)? Only a CONTACT tours; a lead converts first. */
export function isBuyerSideContactType(contactType: string | null | undefined): boolean {
  const c = canonicalContactType(contactType)
  return c !== null && (BUYER_SIDE_CONTACT_TYPES as readonly string[]).includes(c)
}

// ─────────────────────────────────────────────────────────────────────────────
// ── WAVE 159 (lane 159T, OC-14 / G159-04) — A CONTACT HAS EXACTLY ONE OF FOUR TYPES ──
//
// OWNER (2026-12-07, ADDENDUM §D): "Contact has ONE contact type from exactly Buyer; Seller; Buyer and Seller; Lifetime
// Customer. Other descriptions (military, investor, relocation, first-time buyer, divorce, property owner, senior, etc.) are
// personas/tags/signals/intent, not contact types." A Vendor is a vendor and a recruit is an agent-recruiting record —
// neither is a consumer Contact (OC-16).
//
// THE SPLIT THIS SECTION ENFORCES, beside the CHECK-mirroring roster above. Since m1361 (APPLIED 2026-12-16 — the owner's
// backfill + CHECK tightening, supabase/migrations/m1361-contact-type-is-one-of-four.sql) CONTACT_TYPES, the live CHECK and
// CONTACT_TYPE_CHOICES are the SAME four values; they stay two names because they answer two questions (what the column
// admits / what the owner's ruling lets a writer produce), and the vocabulary guard fails the moment they disagree:
//   • WRITERS and FILTERS offer only CONTACT_TYPE_CHOICES (the four). `writableContactType` is the one gate.
//   • READERS pass any stored or imported spelling through `classifyContactType` — the ONE mapping onto (one of the four,
//     or "not set") + persona + tags, so a legacy 'sphere' / 'vendor' / 'referral_partner' / 'other' spelling (an import,
//     an external feed, a pre-m1361 export) DISPLAYS correctly without being silently rewritten. Reading stays tolerant;
//     only storing narrowed.
//   • `notAConsumerContact` names the two classes that are never a consumer Contact (vendor, recruit): the capture
//     chokepoint (lib/contact-pipeline/contact-capture.ts captureContact) refuses to create one.
// The persona values are the KERNEL persona registry (lib/kernel/types.ts `Persona`); this section only maps legacy TYPE
// spellings onto it — the same kind of forward map RETIRED_CONTACT_TYPES is, not a second persona list.

/** THE FOUR contact types a writer may produce and a filter may offer (owner ruling OC-14). */
export const CONTACT_TYPE_CHOICES = ["buyer", "seller", "both", "lifetime_customer"] as const satisfies readonly ContactType[]
export type ContactTypeChoice = (typeof CONTACT_TYPE_CHOICES)[number]

/** Plain-English labels — a stored key is never rendered to a person. */
export const CONTACT_TYPE_LABELS: Readonly<Record<ContactTypeChoice, string>> = Object.freeze({
  buyer: "Buyer",
  seller: "Seller",
  both: "Buyer and Seller",
  lifetime_customer: "Lifetime Customer",
})
/** What a contact whose type is not (yet) one of the four reads as. */
export const CONTACT_TYPE_NOT_SET_LABEL = "Type not set"

/** The classes that are never a consumer Contact (OC-16): a vendor stays a vendor, a recruit stays a recruit. */
export type NotAConsumerContact = "vendor" | "recruit"

export interface ContactTypeReading {
  /** One of the four, or null ("not set" — never a made-up type). */
  type: ContactTypeChoice | null
  /** The kernel persona the legacy spelling carried (investor, military, relocated …), or null. */
  persona: Persona | null
  /** Relationship tags the legacy spelling carried (sphere, referral_partner, property_owner, vendor, recruit). */
  tags: string[]
  /** Set when the spelling names a vendor or a recruit — never created as a consumer Contact. */
  notAConsumerContact: NotAConsumerContact | null
  /** The plain-English label to show. */
  label: string
  /** Wave 159 Dec 22 (lane RF, owner §4): the spelling says "referral" without saying WHO — the referred person, the referrer
   *  or a paid referral partner. No type and no tag are guessed from it; the import classifies it from the row's evidence
   *  (classifyImportReferral) or keeps the row and flags it for a person to classify. */
  referralUnclassified?: boolean
}

/** Legacy / imported TYPE spellings that are really a PERSONA (+ the side they imply, when they imply one). */
const PERSONA_TYPE_SPELLINGS: Readonly<Record<string, { persona: Persona; side: ContactTypeChoice | null }>> = Object.freeze({
  investor: { persona: "investor", side: "buyer" },
  real_estate_investor: { persona: "investor", side: "buyer" },
  flipper: { persona: "investor", side: "buyer" },
  landlord: { persona: "investor", side: "seller" },
  military: { persona: "military", side: null },
  veteran: { persona: "military", side: null },
  pcs: { persona: "military", side: null },
  military_pcs: { persona: "military", side: null },
  relocation: { persona: "relocated", side: null },
  relocating: { persona: "relocated", side: null },
  relocated: { persona: "relocated", side: null },
  first_time: { persona: "first_time", side: "buyer" },
  first_time_buyer: { persona: "first_time", side: "buyer" },
  firsttime: { persona: "first_time", side: "buyer" },
  senior: { persona: "senior", side: null },
  divorce: { persona: "divorce", side: null },
  probate: { persona: "probate", side: "seller" },
  fsbo: { persona: "fsbo", side: "seller" },
  expired: { persona: "expired", side: "seller" },
  expired_listing: { persona: "expired", side: "seller" },
  foreclosure: { persona: "foreclosure", side: "seller" },
  pre_foreclosure: { persona: "foreclosure", side: "seller" },
  luxury: { persona: "luxury", side: null },
  luxury_buyer: { persona: "luxury", side: "buyer" },
  luxury_seller: { persona: "luxury", side: "seller" },
  downsize: { persona: "downsize", side: null },
  downsizer: { persona: "downsize", side: null },
  upsize: { persona: "upsize", side: null },
  upsizer: { persona: "upsize", side: null },
})

/** Legacy relationship-class spellings → a TAG (the person keeps their record; the type is not set). */
const RELATIONSHIP_TAG_SPELLINGS: Readonly<Record<string, string>> = Object.freeze({
  sphere: "sphere", sphere_of_influence: "sphere", soi: "sphere", friend: "sphere", family: "sphere", personal: "sphere",
  // Owner, 2026-12-21: "sphere of influence like a friend, agent not lifetime" — an agent you know is sphere of influence.
  agent: "sphere", realtor: "sphere", real_estate_agent: "sphere", broker: "sphere",
  // Only the EXPLICIT spelling is the tag. Wave 159 Dec 22 (lane RF, owner §4: "A source column reading `Referral` is
  // ambiguous … Never automatically file a referred person as a referral partner"): TOMBSTONE of `referral`, `referral_source`
  // and `partner` → referral_partner — they moved to REFERRAL_AMBIGUOUS_SPELLINGS below (no type, no tag, flagged).
  referral_partner: "referral_partner",
  property_owner: "property_owner", homeowner: "property_owner", owner: "property_owner",
  other: "other",
})

/** Spellings that say "referral" without saying who the person is in it (owner §4) — never a type, never the partner tag. */
const REFERRAL_AMBIGUOUS_SPELLINGS: ReadonlySet<string> = new Set(["referral", "referral_source", "referred", "partner"])

/** Spellings that name a vendor or a recruit — never a consumer Contact. */
const NOT_CONSUMER_SPELLINGS: Readonly<Record<string, NotAConsumerContact>> = Object.freeze({
  vendor: "vendor", contractor: "vendor", service_provider: "vendor", lender: "vendor", title: "vendor", title_agent: "vendor",
  recruit: "recruit", recruiting: "recruit", recruit_prospect: "recruit", agent_recruit: "recruit", candidate: "recruit",
  recruiting_candidate: "recruit",
})

/**
 * PURE — THE ONE MAPPING from any stored or imported contact-type spelling onto the owner's four types + persona + tags.
 * Every reader that shows or filters a contact type goes through this; every writer stores only `reading.type`.
 * An unreadable spelling is type null ("Type not set") — never guessed onto a side.
 */
export function classifyContactType(raw: string | null | undefined): ContactTypeReading {
  const t = String(raw ?? "").trim().toLowerCase()
  const key = t.replace(/[\s/&-]+/g, "_").replace(/_+/g, "_").replace(/^_|_$/g, "")
  const out = (type: ContactTypeChoice | null, extra: Partial<Omit<ContactTypeReading, "type" | "label">> = {}): ContactTypeReading => ({
    type,
    persona: extra.persona ?? null,
    tags: (extra.tags ?? []).filter((x) => x !== "other"),
    notAConsumerContact: extra.notAConsumerContact ?? null,
    label: type ? CONTACT_TYPE_LABELS[type] : CONTACT_TYPE_NOT_SET_LABEL,
  })
  if (!key) return out(null)
  if ((CONTACT_TYPE_CHOICES as readonly string[]).includes(key)) return out(key as ContactTypeChoice)
  const notConsumer = NOT_CONSUMER_SPELLINGS[key]
  if (notConsumer) return out(null, { notAConsumerContact: notConsumer, tags: [notConsumer] })
  const persona = PERSONA_TYPE_SPELLINGS[key]
  if (persona) return out(persona.side, { persona: persona.persona })
  const tag = RELATIONSHIP_TAG_SPELLINGS[key]
  if (tag) return out(null, { tags: [tag] })
  if (REFERRAL_AMBIGUOUS_SPELLINGS.has(key)) return { ...out(null), referralUnclassified: true }
  // The retired lifetime spellings (lifetime / past_client / past_seller) — the tolerant reader above.
  const retired = canonicalContactType(t)
  if (retired && (CONTACT_TYPE_CHOICES as readonly string[]).includes(retired)) return out(retired as ContactTypeChoice)
  const intent = normalizeContactIntent(t)
  if (intent) return out(intent)
  return out(null)
}

/** PURE — the value a WRITER may store for this spelling: one of the four, or null. Never sphere / vendor / other. */
export function writableContactType(raw: string | null | undefined): ContactTypeChoice | null {
  return classifyContactType(raw).type
}

/** PURE — is this EXACTLY one of the four (what a strict writer such as an edit form admits)? */
export function isContactTypeChoice(v: string | null | undefined): v is ContactTypeChoice {
  return (CONTACT_TYPE_CHOICES as readonly string[]).includes(String(v ?? ""))
}

/** PURE — the plain-English label for any stored spelling (old rows display correctly, nothing is rewritten). */
export function contactTypeLabel(raw: string | null | undefined): string {
  return classifyContactType(raw).label
}
