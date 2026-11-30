/**
 * lib/lead-intelligence/visitor-identity-kinds.ts — THE SEVEN VISITOR IDENTITY KINDS (wave 157, lane 157I).
 *
 * One vocabulary (CLAUDE.md §6) for "how do we know who this visitor is", so the kinds are never interchangeable: what a
 * record of each kind names, whether it may link a session to a record the tenant holds, whether it may create a Contact,
 * and which truth state of docs/operations/WAVE157-VISITOR-IDENTITY-DECISION.md it sits in. PURE and import-free — the
 * resolver (visitor-identity-resolver.ts) types its results with it and the Website Visitor Tracking page renders it.
 */

export type VisitorIdentityTruthState = "ALREADY VERIFIED FIRST-PARTY" | "LICENSED PROVIDER PILOT REQUIRED" | "NOT POSSIBLE / DO NOT CLAIM"

export interface VisitorIdentityKindSpec {
  label: string
  /** Does a record of this kind name a natural person? */
  namesPerson: boolean
  /** May this kind set website_visitors.contact_id / lead_id (link a session to a record the tenant holds)? */
  mayLinkRecord: boolean
  /** May this kind CREATE a Contact? Only a consented first-party capture does, and only through captureConsentedContact. */
  mayCreateContact: boolean
  truthState: VisitorIdentityTruthState
  whatItIs: string
}

export const VISITOR_IDENTITY_KINDS = {
  anonymous_session: {
    label: "Anonymous session", namesPerson: false, mayLinkRecord: false, mayCreateContact: false, truthState: "ALREADY VERIFIED FIRST-PARTY",
    whatItIs: "A visit your own website recorded under a random id kept in that site's own browser storage. It names nobody.",
  },
  first_party_activity: {
    label: "First-party site activity", namesPerson: false, mayLinkRecord: false, mayCreateContact: false, truthState: "ALREADY VERIFIED FIRST-PARTY",
    whatItIs: "Pages, time on page and campaigns across visits to your own site. Used only as totals and as topic ideas, never as a person.",
  },
  returning_identified_visitor: {
    label: "Returning identified visitor", namesPerson: true, mayLinkRecord: true, mayCreateContact: false, truthState: "ALREADY VERIFIED FIRST-PARTY",
    whatItIs: "A browser that was linked earlier, on purpose, comes back. The visit is recorded as that contact's activity and the page they are on is kept.",
  },
  deterministic_first_party: {
    label: "Deterministic first-party identity", namesPerson: true, mayLinkRecord: true, mayCreateContact: false, truthState: "ALREADY VERIFIED FIRST-PARTY",
    whatItIs: "Something the person did on purpose: filled in a form you marked, gave a consented email, opened a personal link or code you sent them, or signed in to their portal. It must point at exactly one person you already have.",
  },
  probabilistic_vendor_match: {
    label: "Outside data-supplier match", namesPerson: true, mayLinkRecord: false, mayCreateContact: false, truthState: "LICENSED PROVIDER PILOT REQUIRED",
    whatItIs: "A data supplier guessing who a browser belongs to. Not connected: no supplier has a signed agreement. Even under a future pilot it would be unconfirmed evidence, never a contact.",
  },
  company_ip_match: {
    label: "Company / IP match", namesPerson: false, mayLinkRecord: false, mayCreateContact: false, truthState: "NOT POSSIBLE / DO NOT CLAIM",
    whatItIs: "Looking up an employer from a network address. A home buyer on a home internet connection resolves to no company and no person. Not used.",
  },
  offsite_person_intelligence: {
    label: "What a person read on other sites", namesPerson: true, mayLinkRecord: false, mayCreateContact: false, truthState: "NOT POSSIBLE / DO NOT CLAIM",
    whatItIs: "This product sees only your own site, so it never says what someone looked at elsewhere.",
  },
} as const satisfies Record<string, VisitorIdentityKindSpec>

export type VisitorIdentityKind = keyof typeof VISITOR_IDENTITY_KINDS

// ── WHAT KIND OF PAGE A VISIT WAS ON (wave 157, lane 157I, round 2) ──────────────────────────────────────────────────
//
// One classifier for "what was this visit about", read by BOTH the anonymous topic feed (lib/lead-pipeline/site-visitor-sourcer.ts
// — aggregate only) and the identified return visit (lib/enrichment/first-party-intent-watcher.ts — so the arbiter's choice is
// specific to what the person looked at). Path only: a query string or fragment is never read (a URL can carry what someone typed).

export type SitePageKind = "listing" | "home_value" | "affordability" | "market" | "neighborhood"

const SITE_PAGE_PATTERNS: ReadonlyArray<{ kind: SitePageKind; re: RegExp }> = [
  { kind: "listing", re: /\/(listing|listings|property|properties|homes-for-sale|for-sale)(\/|$)/i },
  { kind: "home_value", re: /\/(home-value|home-valuation|whats-my-home-worth|what-is-my-home-worth|sell|selling|sellers?)(\/|$)/i },
  { kind: "affordability", re: /\/(mortgage|mortgage-calculator|calculators?|affordability|payment-calculator)(\/|$)/i },
  { kind: "market", re: /\/(market|market-report|market-update|housing-market)(\/|$)/i },
  { kind: "neighborhood", re: /\/(neighborhoods?|neighbourhoods?|communities|community)\/([a-z][a-z0-9-]{1,38})(\/|$)/i },
]

/** PURE — the kind of page a URL is, and for a neighborhood page the place its own path names (`east-hill` → `East Hill`). */
export function classifySitePage(url: string | null | undefined): { kind: SitePageKind; place: string | null } | null {
  if (!url) return null
  let path = ""
  try { path = new URL(url).pathname } catch { path = String(url).split(/[?#]/)[0] }
  for (const p of SITE_PAGE_PATTERNS) {
    const m = p.re.exec(path)
    if (!m) continue
    if (p.kind !== "neighborhood") return { kind: p.kind, place: null }
    const place = (m[2] ?? "").split("-").filter(Boolean).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ")
    return place ? { kind: "neighborhood", place } : null
  }
  return null
}
