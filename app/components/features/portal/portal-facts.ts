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
//   buyerCriteria /      (lane FQ3) a $758,000 home was badged "Best fit for you" under the page's own "$380,000 – $640,000"
//   homeFitForBuyer      budget card, and Coming Soon showed Cedar Hills homes to a buyer whose areas are three other towns:
//                        the budget card, the fit badges and the Coming Soon row now read ONE criteria object.
//   sellerListingActivity (lane FQ3) "buyers are seeing it" sat beside 0 views / 0 showings / 0 inquiries that nobody had
//                        measured. A count nobody took says so; the sentence follows the counts.

import { computeDaysOnMarketForListing, resolveMlsLiveDates, type MlsLiveDateColumns, type MlsLiveBasis } from "@/lib/listings/compute-dom"
import { VENDOR_CATEGORY_GROUPS } from "@/lib/kernel/vendor-categories"
import { scanFairHousing } from "@/lib/buyer-search/fair-housing"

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
  smartSearches?: ReadonlyArray<{ is_active?: boolean | null; min_price?: number | null; max_price?: number | null; cities?: string[] | null; alert_name?: string | null }> | null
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
 * The buyer's budget and areas AS NUMBERS AND NAMES — the ONE source (wave 159 round QZ, lane FQ3) that the "Target budget" /
 * "Preferred areas" cards print (buyerSearchFacts below is this, worded), that every fit badge is judged against
 * (homeFitForBuyer) and that sorts the Coming Soon row. The reviewer read a $758,000 home badged "Best fit for you" under a
 * budget card that capped the buyer at $640,000: the badge had never been told the budget the card printed.
 */
export interface BuyerCriteria {
  /** Lowest minimum / highest maximum across the buyer's active saved searches, else what was learned (above the threshold). */
  minPrice: number | null
  maxPrice: number | null
  /** Where the budget came from ("Across your saved searches", …) — null when there is no budget. */
  budgetSource: string | null
  /** The areas the buyer named (saved searches first, else learned), as written, de-duplicated. */
  areas: string[]
  areasSource: string | null
  /**
   * The buyer's active saved searches ONE BY ONE — each a price range FOR its areas (wave 159 round QZ, lane FR-D). Present
   * only when the budget above came from saved searches. The union above is what the budget card prints; a home is judged
   * against the searches that cover its area, so "Inside your budget" can no longer borrow one search's ceiling for another
   * search's town (a $573,500 Bayhollow home was "Inside your budget" on a $640,000 ceiling that covers Larkhaven Beach only,
   * while the one search covering Bayhollow capped at $560,000).
   */
  searches?: Array<{ name: string | null; minPrice: number | null; maxPrice: number | null; cities: string[] }>
}

/**
 * PURE. The budget range and the areas the buyer has ALREADY given — their own saved searches first (they own their
 * searches), else what was learned from their behavior above the page's display threshold. Nothing is invented: a figure
 * with no source is null, and the areas are empty.
 */
export function buyerCriteria(input: BuyerSearchFactInputs): BuyerCriteria {
  const searches = (input.smartSearches ?? []).filter((s) => s && s.is_active !== false)
  const mins = searches.map((s) => positive(s.min_price)).filter((n): n is number => n !== null)
  const maxes = searches.map((s) => positive(s.max_price)).filter((n): n is number => n !== null)
  const searchCities = [...new Set(searches.flatMap((s) => (s.cities ?? []).map((c) => String(c).trim()).filter(Boolean)))]
  const searchSource = searches.length === 1 ? "From your saved search" : "Across your saved searches"

  const p = input.inferredPrefs ?? null
  const learned = !!p && (p.confidence_score ?? 0) > LEARNED_PREFERENCE_MIN_CONFIDENCE
  const learnedSource = "Learned from your search and viewing history"

  const sMin = mins.length ? Math.min(...mins) : null, sMax = maxes.length ? Math.max(...maxes) : null
  const lMin = learned ? positive(p!.inferred_min_price) : null, lMax = learned ? positive(p!.inferred_max_price) : null
  const fromSearch = sMin !== null || sMax !== null
  const fromLearned = !fromSearch && (lMin !== null || lMax !== null)

  const learnedCities = learned ? [...new Set((p!.inferred_cities ?? []).map((c) => String(c).trim()).filter(Boolean))] : []
  return {
    minPrice: fromSearch ? sMin : fromLearned ? lMin : null,
    maxPrice: fromSearch ? sMax : fromLearned ? lMax : null,
    budgetSource: fromSearch ? searchSource : fromLearned ? learnedSource : null,
    areas: searchCities.length ? searchCities : learnedCities,
    areasSource: searchCities.length ? searchSource : learnedCities.length ? learnedSource : null,
    searches: fromSearch
      ? searches.map((s) => ({
          name: typeof s.alert_name === "string" && s.alert_name.trim() ? s.alert_name.trim() : null,
          minPrice: positive(s.min_price),
          maxPrice: positive(s.max_price),
          cities: [...new Set((s.cities ?? []).map((c) => String(c).trim()).filter(Boolean))],
        }))
      : [],
  }
}

// ─── the search box's "Try:" chips ────────────────────────────────────────────────────────────────────────────────────

/** A saved search as the chips read it (the property_alerts columns the properties page already selects). */
export interface SuggestionSearch { is_active?: boolean | null; bedrooms_min?: number | null; min_price?: number | null; max_price?: number | null; cities?: string[] | null }

const shortUsd = (n: number): string => n >= 1_000_000 ? `$${(Math.round(n / 10_000) / 100).toString()}M` : `$${Math.round(n / 1000)}k`

/** Every persona's examples carry NO price of their own (a figure the buyer never gave is the budget mismatch the reviewer read:
 *  "under $400k" beside a $380k–$640k budget) and no steering (a school's quality and "family-friendly" are familial-status
 *  signals; a factual "near" survives — lib/buyer-search/fair-housing.ts). The buyer's own figures come from their searches. */
const PERSONA_EXAMPLES: Readonly<Record<string, readonly string[]>> = {
  investor: ["Multi-family with positive cash flow", "Fixer-upper in appreciating area", "Properties with motivated sellers"],
  military_buyer: ["VA-approved homes near base", "3+ bedroom under BAH amount", "Move-in ready with quick close", "Homes with fenced yard for pets"],
  luxury_buyer: ["Waterfront estate with privacy", "Modern architecture with views", "Gated community with amenities", "Historic property with character"],
  relocating_buyer: ["Near corporate headquarters", "Easy commute to downtown", "Quiet street near a park"],
  default: ["Modern condo with parking downtown", "Single family with large backyard", "Move-in ready starter home"],
}

/**
 * PURE. The "Try:" chips under the search box (round QZ pass 6, lane TB). The first chips are the BUYER'S OWN searches, worded
 * as a query ("3 bedroom in Port Wren under $560k" — their beds, their town, their ceiling), so an example can never mismatch the
 * budget card beside it; then the persona's price-free examples. Every chip passes the one fair-housing scanner and a flagged
 * chip is DROPPED, never shown cleaned (an example is copy we author — "3 bedroom near good schools" was one). At most four.
 */
export function buyerSearchSuggestions(i: { persona?: string | null; searches?: ReadonlyArray<SuggestionSearch> | null; targetCapRate?: number | null }): string[] {
  const own = (i.searches ?? []).filter((s) => s && s.is_active !== false).slice(0, 2).map((s) => {
    const beds = positive(s.bedrooms_min)
    const city = (s.cities ?? []).map((c) => String(c).trim()).find(Boolean) ?? null
    const max = positive(s.max_price)
    const head = beds !== null ? `${Math.round(beds)} bedroom` : city || max !== null ? "Homes" : null
    if (!head) return null
    return [head, city ? `in ${city}` : null, max !== null ? `under ${shortUsd(max)}` : null].filter(Boolean).join(" ")
  }).filter((q): q is string => !!q && q !== "Homes")
  const persona = i.persona && PERSONA_EXAMPLES[i.persona] ? i.persona : "default"
  const cap = persona === "investor"
    ? [typeof i.targetCapRate === "number" && Number.isFinite(i.targetCapRate) && i.targetCapRate > 0 ? `Investment property with ${i.targetCapRate}% cap rate` : "Investment property with positive cash flow"]
    : []
  const out: string[] = []
  for (const q of [...own, ...cap, ...PERSONA_EXAMPLES[persona]]) {
    if (out.length >= 4) break
    if (out.some((o) => o.toLowerCase() === q.toLowerCase())) continue
    if (scanFairHousing(q).flagged.length > 0) continue
    out.push(q)
  }
  return out
}

/** PURE. The criteria above, worded for the persona widgets' dataKeys (`budget_display`, `preferred_areas`). */
function buyerSearchFactsFrom(criteria: BuyerCriteria): Record<string, BuyerSearchFact> {
  const out: Record<string, BuyerSearchFact> = {}
  const budget = rangeText(criteria.minPrice, criteria.maxPrice)
  if (budget && criteria.budgetSource) out.budget_display = { value: budget, source: criteria.budgetSource }
  if (criteria.areas.length && criteria.areasSource) out.preferred_areas = { value: criteria.areas.join(", "), source: criteria.areasSource }
  return out
}

/**
 * PURE. The budget range and the areas the buyer has ALREADY given, keyed by the persona widgets' dataKeys, so the "at a
 * glance" strip shows the fact instead of asking for it. It is buyerCriteria, worded — never a second reading of the inputs.
 */
export function buyerSearchFacts(input: BuyerSearchFactInputs): Record<string, BuyerSearchFact> {
  return buyerSearchFactsFrom(buyerCriteria(input))
}

// ─── how one home sits against the buyer's own criteria ──────────────────────────────────────────────────────────────

/** "$118k", "$179.5k", "$1.25M" — a dollar gap said the way a person says it. */
function compactUsd(n: number): string {
  const abs = Math.abs(n)
  const trim = (s: string) => s.replace(/\.0+$/, "").replace(/(\.\d*?)0+$/, "$1")
  if (abs >= 1_000_000) return `$${trim((n / 1_000_000).toFixed(2))}M`
  if (abs >= 1_000) return `$${trim((n / 1_000).toFixed(1))}k`
  return usd(n)
}

export interface HomeFit {
  /** Dollars above the buyer's own maximum; null when within it, or when the price or the maximum is unknown. */
  overBudgetBy: number | null
  /** True when the home's city is known, the buyer named areas, and the city is none of them. */
  outsideAreas: boolean
  /** True when nothing the buyer told us rules the home out — only then may a stored fit score read as a fit. */
  withinCriteria: boolean
  /** What rules the home out, in plain words ("Over your budget by $118k", "$198k over “Port Wren 3-bed under $560k”",
   *  "Outside your areas"); [] when nothing does. */
  notes: string[]
  /** The fit score the page may SHOW: the stored score while the home is inside the buyer's criteria, else null. */
  score: number | null
  /** What the same criteria say FOR the home ("In Port Wren, one of your areas", "Inside your budget"); [] when unknown. */
  reasons: string[]
}

const cityKey = (s: unknown) => String(s ?? "").trim().toLowerCase()

/**
 * PURE. One home against the buyer's OWN criteria (buyerCriteria). A home above the buyer's maximum, or in a city that is
 * none of their areas, is said to be so, and its stored fit score is withheld — a matcher's 77 "Good fit" beside "$758,000"
 * under a $640,000 budget card is the page contradicting itself. A home with no criteria to judge it keeps its score.
 */
export function homeFitForBuyer(
  home: { price?: unknown; city?: unknown; score?: unknown } | null | undefined,
  criteria: BuyerCriteria | null | undefined,
): HomeFit {
  const price = positive(typeof home?.price === "string" ? Number(home.price) : home?.price)
  const stored = typeof home?.score === "number" && Number.isFinite(home.score) ? home.score : null
  const max = criteria?.maxPrice ?? null
  const overBudgetBy = price !== null && max !== null && price > max ? price - max : null
  const areas = (criteria?.areas ?? []).map(cityKey).filter(Boolean)
  const city = String(home?.city ?? "").trim()
  const known = areas.length > 0 && city !== ""
  const outsideAreas = known && !areas.includes(cityKey(city))
  // Per saved search (lane FR-D): inside the overall ceiling and inside the areas, the home is judged against the searches
  // that COVER its area (one naming its city, or one with no areas). The tightest one whose range admits the price is NAMED
  // as the reason; when every covering search caps below the price, the home is over the budget the buyer set for that area
  // — said with the search's name, and the stored score is withheld as for any home outside the criteria.
  let budgetReason: string | null = price !== null && max !== null ? "Inside your budget" : null
  let areaBudgetNote: string | null = null
  const searches = (criteria?.searches ?? []).filter((s) => s.maxPrice !== null || s.minPrice !== null || s.cities.length > 0)
  if (price !== null && overBudgetBy === null && !outsideAreas && searches.length > 0) {
    const covering = searches.filter((s) => s.cities.length === 0 || city === "" || s.cities.some((c) => cityKey(c) === cityKey(city)))
    const admits = covering.filter((s) => s.maxPrice === null || price <= s.maxPrice)
    if (admits.length > 0) {
      const best = [...admits].sort((a, b) => (a.maxPrice ?? Infinity) - (b.maxPrice ?? Infinity))[0]
      const range = best.minPrice !== null && best.maxPrice !== null ? `${compactUsd(best.minPrice)}–${compactUsd(best.maxPrice)}`
        : best.maxPrice !== null ? `up to ${compactUsd(best.maxPrice)}` : null
      budgetReason = range ? `Inside ${searchLabel(best.name)} (${range})` : `Matches ${searchLabel(best.name)}`
    } else if (covering.length > 0) {
      const nearest = [...covering].sort((a, b) => (b.maxPrice ?? 0) - (a.maxPrice ?? 0))[0]
      if (nearest.maxPrice !== null) areaBudgetNote = `${compactUsd(price - nearest.maxPrice)} over ${searchLabel(nearest.name)}`
    }
  }
  // Above the overall ceiling (pass 12 rescore 3): with MORE THAN ONE saved search that ceiling is the union's top, which
  // may be another town's search — "Over your budget by $118k" on a Port Wren home measured it against a $640k search for
  // Larkhaven Beach only, while the card beside it measured against "Port Wren 3-bed under $560k". So the yardstick is
  // named: the highest-capped search that names the home's city when there is one (the same rule as areaBudgetNote), else
  // the highest saved-search price, said as such. One search, or a learned budget, is the buyer's budget and keeps the words.
  let overNote: string | null = overBudgetBy !== null ? `Over your budget by ${compactUsd(overBudgetBy)}` : null
  if (overBudgetBy !== null && price !== null && max !== null && searches.length > 1) {
    const naming = searches.filter((s) => s.maxPrice !== null && city !== "" && s.cities.some((c) => cityKey(c) === cityKey(city)))
    const nearest = [...naming].sort((a, b) => (b.maxPrice ?? 0) - (a.maxPrice ?? 0))[0]
    overNote = nearest?.maxPrice != null
      ? `${compactUsd(price - nearest.maxPrice)} over ${searchLabel(nearest.name)}`
      : `${compactUsd(overBudgetBy)} over your highest saved-search price (${compactUsd(max)})`
  }
  const notes = [overNote, areaBudgetNote, outsideAreas ? "Outside your areas" : null].filter((n): n is string => !!n)
  const withinCriteria = notes.length === 0
  const reasons = withinCriteria
    ? [known ? `In ${city}, one of your areas` : null, budgetReason].filter((r): r is string => !!r)
    : []
  return { overBudgetBy, outsideAreas, withinCriteria, notes, score: withinCriteria ? stored : null, reasons }
}

/** A saved search as a reader names it: its own name in quotes, else "your saved search". */
const searchLabel = (name: string | null) => (name ? `“${name}”` : "your saved search")

// ─── the seller's listing activity: a count nobody took is never printed as 0 ──────────────────────────────────────

export type ActivityCount = { state: "measured"; value: number } | { state: "not_measured" } | { state: "unavailable" }

export interface SellerListingActivity {
  views: ActivityCount
  showings: ActivityCount
  inquiries: ActivityCount
  /** What the status card says about an ACTIVE listing — it follows the three counts above, never ahead of them. */
  activeLine: string
}

const counted = (v: unknown): ActivityCount => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? { state: "measured", value: v } : { state: "not_measured" })
const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`
const andList = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`)

/**
 * PURE. The seller's three activity counts and the sentence beside them (wave 159 round QZ, lane FQ3). The reviewer read
 * "Your listing is active and buyers are seeing it" next to 0 views, 0 showings and 0 inquiries six weeks in — the counters
 * were a listing_metrics rollup that no one had written (null printed as 0), and the sentence was a constant.
 *   views / inquiries  the listing_metrics rollup: a row → its count; no row → NOT MEASURED; a refused read → unavailable.
 *   showings           the live showings read (getShowingStats — the same count the showing strip prints) when given,
 *                      else the rollup's.
 *   activeLine         activity → the counts; measured and all zero → said, with what the agent does about it; not
 *                      measured → said; a refused read → said. Never "buyers are seeing it" on a number nobody took.
 */
export function sellerListingActivity(input: {
  metrics?: { total_views?: number | null; showing_count?: number | null; inquiry_count?: number | null } | null
  metricsUnavailable?: boolean
  showings?: { total: number; unavailable?: boolean } | null
  daysOnMarket?: number | null
}): SellerListingActivity {
  const m = input.metrics ?? null
  const fromRollup = (v: unknown): ActivityCount => (input.metricsUnavailable ? { state: "unavailable" } : m ? counted(v) : { state: "not_measured" })
  const views = fromRollup(m?.total_views)
  const inquiries = fromRollup(m?.inquiry_count)
  const showings: ActivityCount = input.showings
    ? input.showings.unavailable ? { state: "unavailable" } : counted(input.showings.total)
    : fromRollup(m?.showing_count)
  const rows: Array<[ActivityCount, string, string, string]> = [
    [views, "view", "views", "no views have been recorded"],
    [showings, "showing", "showings", "no showings have been booked"],
    [inquiries, "inquiry", "inquiries", "no inquiries have come in"],
  ]
  const live = "Your listing is live"
  const positives = rows.filter(([c]) => c.state === "measured" && c.value > 0).map(([c, one, many]) => plural((c as { value: number }).value, one, many))
  const zeros = rows.filter(([c]) => c.state === "measured" && c.value === 0)
  const unmeasured = rows.filter(([c]) => c.state === "not_measured").map(([, , many]) => many)
  const refused = rows.some(([c]) => c.state === "unavailable")
  const days = typeof input.daysOnMarket === "number" && input.daysOnMarket > 0 ? input.daysOnMarket : null
  let activeLine: string
  if (positives.length) {
    activeLine = `${live}, and buyers are responding: ${andList(positives)} so far.`
  } else if (refused) {
    activeLine = `${live}. We couldn't load its buyer activity just now — reload the page to try again.`
  } else if (zeros.length === rows.length) {
    activeLine = `${live}, but no buyer views, showings or inquiries have been recorded ${days ? `in ${days} days on the market` : "yet"}. ` +
      "Your agent watches this activity and will go over the price, photos and marketing with you — you can ask for a price review below at any time."
  } else if (zeros.length) {
    const zeroText = andList(zeros.map(([, , , none]) => none))
    activeLine = `${live}. So far ${zeroText}${days ? ` in ${days} days on the market` : ""}; ${andList(unmeasured)} ${unmeasured.length === 1 ? "is" : "are"} not measured for this listing. ` +
      "Your agent watches this activity and will go over the price, photos and marketing with you — you can ask for a price review below at any time."
  } else {
    activeLine = `${live}. Buyer views, showings and inquiries are not measured for this listing yet — your agent will share buyer activity as it comes in.`
  }
  return { views, showings, inquiries, activeLine }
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
/** The vocabulary's own "Listing prep & marketing" group (stager, photographer, videographer, drone, 3D tour, interior design). */
const LISTING_PREP_CATEGORIES: ReadonlySet<string> = new Set(VENDOR_CATEGORY_GROUPS.find((g) => g.label === "Listing prep & marketing")?.categories ?? [])

/** Listing statuses before the home is on the market (or with no listing yet). */
const PRE_MARKET_STATUSES: ReadonlySet<string> = new Set(["pre_listing", "draft", "listing_signed", "coming_soon", "preparing", "prep"]) // wave 159 QZ, lane YD: "listing_signed" is what the lifecycle writes when the listing agreement is signed (lib/listings/listing-status-sync.ts STATUS_AT_LISTING_AGREEMENT_SIGNED), before coming_soon — pre-market, so the prep team, not "while your home is on the market"

/**
 * The stages with an accepted offer: the listing status the lifecycle writes at UNDER_CONTRACT — "pending", "accepted offer, off
 * the active market" (lib/listings/listing-status-sync.ts STATUS_FOR_STAGE) — and the seller portal's own stage for a deal of
 * the seller's in escrow, "under_contract" (lib/portal/seller-context-presentation.ts sellerListingStage).
 */
export const SELLER_ACCEPTED_OFFER_STAGES: ReadonlySet<string> = new Set(["pending", "under_contract"])

/**
 * PURE. The seller vendor card's title, description and vendors for the listing's stage. Before the home is on the market
 * it is the PREP team and transaction-side pros (lender, title…) are left out of it; once it is listed it is the team for the
 * sale, and every recommended pro stays. With an accepted offer the home is off the active market, so the card no longer says
 * "while your home is on the market" (wave 159 round QZ, lane YA): it is the team through inspections, appraisal and closing.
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
  // With an accepted offer the marketing is done: the card says it is the team "through inspections, the appraisal and closing",
  // so the vocabulary's own "Listing prep & marketing" group (stager, photographer, videographer…) leaves it (lane AB — the
  // reviewer's capture recommended a photographer to a seller in escrow under that sentence).
  const accepted = SELLER_ACCEPTED_OFFER_STAGES.has(s)
  return {
    title: "Your Listing Team",
    description: accepted
      ? "Pros your agent recommends now that you have an accepted offer — through inspections, the appraisal and closing."
      : "Pros your agent recommends while your home is on the market and through closing.",
    stage: "sale",
    vendors: accepted ? vendors.filter((v) => !LISTING_PREP_CATEGORIES.has(String(v.category ?? "").trim().toLowerCase())) : vendors,
  }
}

// ─── the seller's title items ─────────────────────────────────────────────────────────────────────────────────────────────

/**
 * PURE. The seller home's ONE title line (owner ruling 2026-12-26 on OI-P10-2, "Title issues and the seller should see" — wave
 * 159 round QZ, lane YA). It takes getSellerDashboardData's `titleItems`, whose labels lib/title-portal/constants.ts
 * sellerTitleIssueLabels already chose: open items about the property or the seller only.
 *   items    → "Title: 1 item needs attention — the survey." and who will say what is needed. Plain labels only: no amount,
 *              note, code or alarm.
 *   none     → null. The card is not drawn: the seller home omits a section with nothing in it (the owner's ruling there).
 *   refused  → "unread". The page names it in its "couldn't load" sentence, never as "no open items".
 *   not read → null (no titleItems at all: nothing was asked, so nothing is said).
 */
export function sellerTitleLine(t: { labels: readonly string[]; unavailable: boolean } | null | undefined):
  | { kind: "items"; text: string; next: string }
  | { kind: "unread" }
  | null {
  if (!t) return null
  if (t.unavailable) return { kind: "unread" }
  if (!t.labels.length) return null
  return {
    kind: "items",
    text: `Title: ${plural(t.labels.length, "item needs", "items need")} attention — ${andList([...new Set(t.labels)])}.`,
    next: "Your agent and the title company will tell you what is needed from you.",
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
