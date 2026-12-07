// lib/lead-pipeline/social-identity-resolve.ts
//
// LANE 72B — owner verbatim (wave 72): "we use peopledata for finding a
// person's name etc. from raw leads that may come in from the scrapers
// especially from posts or behavioral signal intent online."
//
// THE GAP THIS FILLS: lib/lead-pipeline/social-sourcer.ts's normalizers
// (normalizeRedditPost, normalizeInstagramPost, …) already capture a scraped
// post's `username` on NormalizedScrapedRecord (lib/lead-pipeline/raw-record-
// types.ts), and isViableRecord() already treats username ALONE as enough to
// create a raw_scraped_leads row — but a record with ONLY a handle (no name,
// email or phone, the exact shape a Reddit/Instagram/Facebook post-author
// signal arrives in) had nowhere to go from there: PeopleData Labs'
// person/enrich endpoint identifies by NAME, EMAIL, PHONE or PROFILE (a
// social-profile URL) — never by a bare platform username — and nothing in
// this repo turned a scraped `username` + its source platform into the
// profile URL that endpoint needs.
//
// PURE — no network, no DB. Exercised directly by
// scripts/peopledata-identity-resolve-simulator.ts.

/** Sources whose normalizer's `username` is a per-platform HANDLE that maps
 *  onto a public profile URL PDL's `profile` param can match against. Every
 *  other SourceKey (property-site chatter, phrase-intent search results,
 *  BatchData quicklists, first-party site/email signals, …) has no handle
 *  concept at all — `deriveSocialProfileUrl` returns null for those rather
 *  than guessing a URL shape PDL was never going to match. */
const PROFILE_URL_BUILDERS: Record<string, (handle: string) => string> = {
  reddit_intent: (h) => `https://www.reddit.com/user/${h}`,
  reddit_relocation: (h) => `https://www.reddit.com/user/${h}`,
  instagram_intent: (h) => `https://www.instagram.com/${h}`,
  facebook_group: (h) => `https://www.facebook.com/${h}`,
  facebook_marketplace: (h) => `https://www.facebook.com/${h}`,
  facebook_recommend_realtor: (h) => `https://www.facebook.com/${h}`,
  linkedin_relocation: (h) => `https://www.linkedin.com/in/${h}`,
  // tiktok_intent's handle → profile-URL builder retired with the SourceKey (lane 84C; owner
  // 2026-09-26 "don't need tiktok." — tombstone in source-intent-map.ts's SourceKey union).
}

/** PURE. Turns a scraped `source` + `username` into the social-profile URL
 *  PDL's person/enrich `profile` param expects, or null when the source has
 *  no known profile-URL shape (never guessed) or the handle is empty/already
 *  a full URL (passed through unchanged — a normalizer that already captured
 *  a full profile link should never be re-wrapped). */
export function deriveSocialProfileUrl(source: string | null | undefined, username: string | null | undefined): string | null {
  const handle = (username ?? '').trim()
  if (!handle) return null
  if (/^https?:\/\//i.test(handle)) return handle
  // Strip a leading '@' — every platform's own share links omit it, and PDL's
  // profile matcher is asked for a URL, not a handle string.
  const cleanHandle = handle.replace(/^@/, '')
  if (!cleanHandle) return null
  const key = (source ?? '').trim().toLowerCase()
  const build = PROFILE_URL_BUILDERS[key]
  return build ? build(cleanHandle) : null
}

// ── WAVE 159 (159G follow-up) — A HANDLE IS NOT A NAME ────────────────────────────────────────────────────────────────────────
// Owner (OC-25): Reddit stays for content AND users. The acceptance gate forbids "unsolicited identification / identity by
// guessing". A public handle and the person's own first-person statement are a PERSON SIGNAL — the raw row keeps both, and
// lib/intent/movement-signals.ts classifyEvidenceSignal puts it on the promotion path with consent required and nothing sent.
// A provider match that attaches a real name, e-mail or phone to that handle is an INFERENCE, so:
//   · it is asked for at the provider's TOP confidence tier only (a lower match is not returned, so it is not billed), and a
//     match that still arrives below that tier is DISCARDED before anything is built from it — nothing is stored;
//   · every field a kept match lands is stamped `person.identity_inferred` with its source (enrichment_profile.field_provenance,
//     THE ONE provenance shape — the contact card shows the stamp beside the value, and lead→contact promotion copies it);
//   · it reaches outreach only through the dispatcher's normal consent, suppression and over-touch gates: nothing reads the
//     stamp to skip one.
// Until the owner rules whether such a match may be stored at all, this is the strictest reading that keeps the lane open.

/** PeopleData scores a match 1–10 (`likelihood`, lib/external/peopledata-client.ts mapPeopleDataPerson); 10 is its top tier. */
export const HANDLE_IDENTITY_TOP_LIKELIHOOD = 10
/** The provenance capability every field a handle match lands carries (enrichment-column-map.ts FieldProvenance.capability). */
export const IDENTITY_INFERRED_CAPABILITY = 'person.identity_inferred'

export type HandleIdentityVerdict =
  | { keep: false; reason: string }
  | { keep: true; reason: string; stamp: { source: string; capability: typeof IDENTITY_INFERRED_CAPABILITY; purpose: 'enrichment'; matchConfidence: number } }

/** PURE. May a provider match found through a public handle (its profile URL) be stored? Only at the provider's top tier;
 *  anything else — a lower score, or no score at all — is discarded. */
export function decideHandleIdentityMatch(m: { provider: string; likelihood: number | null | undefined; profileUrl: string | null | undefined }): HandleIdentityVerdict {
  const l = typeof m.likelihood === 'number' && Number.isFinite(m.likelihood) ? m.likelihood : null
  if (l === null) return { keep: false, reason: `the ${m.provider} match found through a public handle reported no confidence — discarded, nothing stored` }
  if (l < HANDLE_IDENTITY_TOP_LIKELIHOOD) return { keep: false, reason: `the ${m.provider} match found through a public handle scored ${l} of ${HANDLE_IDENTITY_TOP_LIKELIHOOD}, below the top tier — discarded, nothing stored` }
  return {
    keep: true,
    reason: `top-tier ${m.provider} match (${l} of ${HANDLE_IDENTITY_TOP_LIKELIHOOD}) found through ${m.profileUrl ?? 'a public handle'} — stored as an inferred identity`,
    stamp: { source: m.provider, capability: IDENTITY_INFERRED_CAPABILITY, purpose: 'enrichment', matchConfidence: l / 10 },
  }
}
