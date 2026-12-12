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
// TOMBSTONE (wave 159 round Y, lane Y10 — owner ruling DG-06; the integrator: "ZERO automated Reddit calls and no handle→person
// resolution. … This SUPERSEDES the earlier 'keep Reddit for scraping content and users' ruling (Dec 9 precedence)"): the
// `reddit_intent` / `reddit_relocation` builders (handle → https://www.reddit.com/user/<handle>, the PDL `profile` a Reddit handle
// was looked up by) are DELETED, and every Reddit source key is refused BEFORE the full-URL pass-through below
// (NO_HANDLE_IDENTITY_SOURCES), so neither a handle nor a pasted profile link can start a lookup. There is no survivor for the
// lookup — the capability is withdrawn; the Reddit normalizers (lib/lead-pipeline/social-sourcer.ts withoutRedditAuthor) no longer
// keep a handle at all.
/** Sources whose author may NEVER be resolved to a person, whatever the record carries (DG-06). */
export const NO_HANDLE_IDENTITY_SOURCES: ReadonlySet<string> = new Set(["reddit_intent", "reddit_relocation", "reddit_agent_switch", "reddit_os_intent"])
const PROFILE_URL_BUILDERS: Record<string, (handle: string) => string> = {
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
  // DG-06 (Y10): a Reddit author is never resolved — not from a handle, not from a pasted profile link.
  if (NO_HANDLE_IDENTITY_SOURCES.has((source ?? '').trim().toLowerCase())) return null
  if (/reddit\.com\/(?:u|user)\//i.test(handle)) return null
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
//     stamp to skip one. The one reader that ACTS on the stamp adds a refusal — IDENTITY_INFERRED_OUTREACH_POLICY below;
//   · an inferred address is never "verified": a provider's likelihood is not a deliverability or ownership check, so the
//     handle path and the enrichment drain write email_verified / mailing_address_verified false for it.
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

/** PURE — the field_provenance stamps of a profile that record an INFERRED identity (field → stamp); empty when none. */
export function inferredIdentityStamps(profile: unknown): Record<string, Record<string, unknown>> {
  const fp = profile && typeof profile === 'object' ? (profile as { field_provenance?: unknown }).field_provenance : null
  const out: Record<string, Record<string, unknown>> = {}
  if (!fp || typeof fp !== 'object') return out
  for (const [field, stamp] of Object.entries(fp as Record<string, unknown>)) {
    if (stamp && typeof stamp === 'object' && (stamp as { capability?: unknown }).capability === IDENTITY_INFERRED_CAPABILITY) {
      out[field] = stamp as Record<string, unknown>
    }
  }
  return out
}

/**
 * THE INFERRED-IDENTITY OUTREACH POLICY — the safe default until the owner answers OC-25's question (wave 159, 159G).
 *
 * An address (e-mail, phone, mailing address) the tenant holds ONLY through an inference is not contacted by any automated
 * channel on the strength of that inference. The record may be stored (top tier only) and shown on the Lead Desk with its
 * provenance; outreach to that address starts when the person identifies themselves (their own recorded consent — a form, a
 * sign-up — or a private message from them, a reply) or the tenant already holds the same address from another source. A DM is
 * reply-only by construction (lib/social/dm-dispatch.ts: the person wrote first). Enforced in ONE place:
 * lib/kernel/compliance/check-suppression.ts identityInferredOutreachPolicy, inside the one suppression read every send door
 * rides (e-mail, text and direct mail in lib/providers/dispatch.ts; calls in lib/voice/outbound-call-gates.ts). Its refusal
 * reason starts with `name`, so the ledger records it as its own reason.
 *
 * THE OWNER'S ANSWER CHANGES THIS ONE VALUE: 'refuse_until_self_identified' (the default) or 'normal_gates' (the inference is
 * treated like any other address: the consent, TCPA, suppression and over-touch gates alone decide).
 */
export type IdentityInferredOutreachMode = 'refuse_until_self_identified' | 'normal_gates'
export const IDENTITY_INFERRED_OUTREACH_POLICY: { readonly name: 'identity_inferred_outreach'; readonly mode: IdentityInferredOutreachMode } = {
  name: 'identity_inferred_outreach',
  mode: 'refuse_until_self_identified',
}
