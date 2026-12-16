// app/components/features/portal/portal-facts.ts — WAVE 159 round QZ (lane FE).
//
// The facts the buyer and seller portals PRINT, each read in ONE place. Every function here is PURE and client-safe (the
// two modules it imports have no imports of their own), so the client cards, the server pages and scripts/wave159-fe-guard.ts
// all call the same code. Each one exists because a reviewer read a wrong or contradictory line on the running app:
//
//   bedsBathsOf          a match card printed "bd" and "ba" with NO number — it read `beds`/`baths`, the rows carry
//                        `bedrooms`/`bathrooms` (saved_properties, listings). Read both spellings, canonical first.
//   SHOWING_REQUEST_VERB the same action was "Request Showing", "Schedule Tour", "Schedule a Tour", "Book a tour".
//   buyerSearchFacts     "Target budget — Set your budget range" and "Preferred areas — Tell us your preferred neighborhoods"
//                        were asked on a page that already showed the buyer's saved searches and learned preferences.
//   listingMarketLine    "Listed Nov 4, 2026 · 0 days on market" on Dec 16: the date printed was listings.listing_date, the
//                        count came from go_live_date (absent → 0). The line now prints the date the count is taken from.
//   sellerVendorTeam     an ACTIVE listing's card said "Pre-Listing Vendor Team — stagers, photographers, cleaners" and
//                        listed a lender and a title company. (Its raw lowercase categories now read through THE portal
//                        label map — plainLabel(VENDOR_CATEGORY_LABELS, …), as lifetime-home.tsx already does — in the card.)

import { computeDaysOnMarketForListing, resolveMlsLiveDates, type MlsLiveDateColumns, type MlsLiveBasis } from "@/lib/listings/compute-dom"
import { VENDOR_CATEGORY_GROUPS } from "@/lib/kernel/vendor-categories"

// ─── beds and baths ───────────────────────────────────────────────────────────────────────────────────────────────────

const countOf = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null
  const n = typeof v === "number" ? v : Number(String(v).trim())
  return Number.isFinite(n) && n >= 0 ? n : null
}

/** PURE. A home's bedroom and bathroom counts, whichever spelling the row uses (`bedrooms` is canonical; `beds` is the
 *  search-result spelling). Unknown stays null — a card prints nothing rather than a bare "bd" or an invented 0. */
export function bedsBathsOf(p: { bedrooms?: unknown; beds?: unknown; bathrooms?: unknown; baths?: unknown } | null | undefined): { beds: number | null; baths: number | null } {
  return { beds: countOf(p?.bedrooms ?? p?.beds), baths: countOf(p?.bathrooms ?? p?.baths) }
}

// ─── the showing-request verb ─────────────────────────────────────────────────────────────────────────────────────────

/** The ONE name for "ask the agent to show me this home" across the buyer portal (wave 159 round QZ, lane FE). */
export const SHOWING_REQUEST_VERB = "Request a showing"

// ─── what the buyer has already told us (budget, areas) ───────────────────────────────────────────────────────────────

export interface BuyerSearchFactInputs {
  smartSearches?: ReadonlyArray<{ is_active?: boolean | null; min_price?: number | null; max_price?: number | null; cities?: string[] | null }> | null
  inferredPrefs?: { inferred_min_price?: number | null; inferred_max_price?: number | null; inferred_cities?: string[] | null; confidence_score?: number | null } | null
}

/** A fact the page already holds, with where it came from (shown under the value, so a learned figure never reads as stated). */
export interface BuyerSearchFact { value: string; source: string }

/** The display threshold the page already uses for "AI Learned Your Preferences" — a learned fact below it is not shown. */
export const LEARNED_PREFERENCE_MIN_CONFIDENCE = 0.4

const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`
const rangeText = (lo: number | null, hi: number | null): string | null =>
  lo !== null && hi !== null ? `${usd(lo)} – ${usd(hi)}` : lo !== null ? `${usd(lo)}+` : hi !== null ? `Up to ${usd(hi)}` : null
const positive = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null)

/**
 * PURE. The budget range and the areas the buyer has ALREADY given — their own saved searches first (they own their
 * searches), else what was learned from their behavior above the page's display threshold. Keyed by the persona widgets'
 * dataKeys (`budget_display`, `preferred_areas`), so the "at a glance" strip shows the fact instead of asking for it.
 * Nothing is invented: a key with no source is absent.
 */
export function buyerSearchFacts(input: BuyerSearchFactInputs): Record<string, BuyerSearchFact> {
  const out: Record<string, BuyerSearchFact> = {}
  const searches = (input.smartSearches ?? []).filter((s) => s && s.is_active !== false)
  const mins = searches.map((s) => positive(s.min_price)).filter((n): n is number => n !== null)
  const maxes = searches.map((s) => positive(s.max_price)).filter((n): n is number => n !== null)
  const searchCities = [...new Set(searches.flatMap((s) => (s.cities ?? []).map((c) => String(c).trim()).filter(Boolean)))]
  const searchSource = searches.length === 1 ? "From your saved search" : "Across your saved searches"

  const p = input.inferredPrefs ?? null
  const learned = !!p && (p.confidence_score ?? 0) > LEARNED_PREFERENCE_MIN_CONFIDENCE
  const learnedSource = "Learned from your search and viewing history"

  const searchBudget = rangeText(mins.length ? Math.min(...mins) : null, maxes.length ? Math.max(...maxes) : null)
  const learnedBudget = learned ? rangeText(positive(p!.inferred_min_price), positive(p!.inferred_max_price)) : null
  if (searchBudget) out.budget_display = { value: searchBudget, source: searchSource }
  else if (learnedBudget) out.budget_display = { value: learnedBudget, source: learnedSource }

  const learnedCities = learned ? [...new Set((p!.inferred_cities ?? []).map((c) => String(c).trim()).filter(Boolean))] : []
  if (searchCities.length) out.preferred_areas = { value: searchCities.join(", "), source: searchSource }
  else if (learnedCities.length) out.preferred_areas = { value: learnedCities.join(", "), source: learnedSource }
  return out
}

const stated = (v: unknown) => v !== undefined && v !== null && v !== ""

/**
 * PURE. Persona widgets (lib/portal/persona-config.ts getPersonaWidgets) with any UNSTATED value filled from the facts above.
 * A value the contact stated (contacts.metadata) always wins; a filled one carries `source` so the card says where it came from.
 */
export function fillWidgetsFromSearchFacts<W extends { dataKey: string; value?: unknown }>(widgets: W[], facts: Record<string, BuyerSearchFact>): Array<W & { source?: string }> {
  return widgets.map((w) => (stated(w.value) || !facts[w.dataKey] ? w : { ...w, value: facts[w.dataKey].value, source: facts[w.dataKey].source }))
}

// ─── the seller's listing line: the date printed is the date counted from ────────────────────────────────────────────

export interface ListingMarketLine {
  /** What the date line says, e.g. "On the market since Nov 4, 2026" — null when no date is known. */
  dateLabel: string | null
  /** Days on market counted from exactly the date in `dateLabel`; null when it cannot be (no live date, or not live yet). */
  days: number | null
  basis: MlsLiveBasis
}

const fmtDay = (ymd: string) => new Date(`${ymd}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })

/**
 * PURE. The seller's "listed / days on market" line from ONE date (lib/listings/compute-dom.ts is the reader):
 *   verified MLS live date → "Live on the MLS since <date>" and the days since it;
 *   planned date, arrived  → "On the market since <date> (planned date)" and the days since it — the basis is said;
 *   planned date, future   → "Goes live <date>" and NO count;
 *   no live date           → "Listed <listing_date>" when the agent recorded one, and NO count — never a guessed 0.
 */
export function listingMarketLine(listing: (MlsLiveDateColumns & { listing_date?: string | null }) | null | undefined, now: Date = new Date()): ListingMarketLine {
  const live = resolveMlsLiveDates(listing ?? null, now)
  if (live.date && live.basis === "planned" && live.plannedInFuture) return { dateLabel: `Goes live ${fmtDay(live.date)}`, days: null, basis: "planned" }
  if (live.date) {
    const { days } = computeDaysOnMarketForListing(listing ?? null, now)
    const label = live.basis === "verified" ? `Live on the MLS since ${fmtDay(live.date)}` : `On the market since ${fmtDay(live.date)} (planned date)`
    return { dateLabel: label, days, basis: live.basis }
  }
  const listed = listing?.listing_date ? String(listing.listing_date).slice(0, 10) : null
  return { dateLabel: listed && /^\d{4}-\d{2}-\d{2}$/.test(listed) ? `Listed ${fmtDay(listed)}` : null, days: null, basis: "none" }
}

// ─── the seller's vendor card: title by stage, prep pros only before listing ─────────────────────────────────────────

/** The vocabulary's own "Transaction" group (lender, title, attorney, inspector, appraiser, surveyor) — never "prep pros". */
const TRANSACTION_CATEGORIES: ReadonlySet<string> = new Set(VENDOR_CATEGORY_GROUPS.find((g) => g.label === "Transaction")?.categories ?? [])

/** Listing statuses before the home is on the market (or with no listing yet). */
const PRE_MARKET_STATUSES: ReadonlySet<string> = new Set(["pre_listing", "draft", "coming_soon", "preparing", "prep"])

/**
 * PURE. The seller vendor card's title, description and vendors for the listing's stage. Before the home is on the market
 * it is the PREP team and transaction-side pros (lender, title…) are left out of it; once it is listed it is the team for the
 * sale, and every recommended pro stays.
 */
export function sellerVendorTeam<V extends { category?: string | null }>(listingStatus: string | null | undefined, vendors: V[]): { title: string; description: string; stage: "prep" | "sale"; vendors: V[] } {
  const s = (listingStatus ?? "").trim().toLowerCase()
  const prep = !s || PRE_MARKET_STATUSES.has(s)
  if (prep) {
    return {
      title: "Pre-Listing Vendor Team",
      description: "Stagers, photographers, cleaners, and prep pros recommended by your agent.",
      stage: "prep",
      vendors: vendors.filter((v) => !TRANSACTION_CATEGORIES.has(String(v.category ?? "").trim().toLowerCase())),
    }
  }
  return {
    title: "Your Listing Team",
    description: "Pros your agent recommends while your home is on the market and through closing.",
    stage: "sale",
    vendors,
  }
}

/**
 * PURE. The seller vendor PAGE's heading and its vendor sections (wave 159 QZ, lane FL — app/portal/[contactId]/vendors/page.tsx
 * printed "Pre-Listing Vendor Team" whatever the listing's stage). The stage comes from the listing read the page made:
 *   read, with or without a listing → sellerVendorTeam's title for that status (no listing yet IS before listing);
 *   read REFUSED                    → a neutral heading and every vendor in one section — never a stage nobody read.
 * In the prep stage the transaction-side pros sellerVendorTeam leaves out of the prep team are NOT dropped from the page:
 * they get their own section, "For later in your sale", so the marketplace still lists every recommended pro.
 */
export function sellerVendorPage<V extends { category?: string | null }>(
  listingRead: { ok: true; status: string | null | undefined } | { ok: false },
  vendors: V[],
): { title: string; description: string; stage: "prep" | "sale" | "unknown"; sections: Array<{ key: "team" | "later"; vendors: V[] }> } {
  if (!listingRead.ok) {
    return {
      title: "Your Vendor Team",
      description: "Pros your agent recommends for your home sale.",
      stage: "unknown",
      sections: [{ key: "team", vendors }],
    }
  }
  const team = sellerVendorTeam(listingRead.status, vendors)
  const later = team.stage === "prep" ? vendors.filter((v) => !team.vendors.includes(v)) : []
  return {
    title: team.title,
    description: team.description,
    stage: team.stage,
    sections: [{ key: "team" as const, vendors: team.vendors }, ...(later.length ? [{ key: "later" as const, vendors: later }] : [])],
  }
}
