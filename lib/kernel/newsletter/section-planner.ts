/**
 * lib/kernel/newsletter/section-planner.ts
 *
 * WAVE 155 (lane 155G2 — directive G3, owner ruling R8): THE NEWSLETTER SECTION SELECTOR.
 *
 * Owner: "newsletters should also have education about the market, local event, an active listing, something of value for
 * their community." The writer (lib/kernel/content-creators.ts authorNewsletterContent — the Campaign Manager's newsletter
 * author) used to impose a FIXED template ("Sections needed: hero, featured_listings, market_update, tips, cta") on every
 * issue whether or not a fact existed for a slot, so the model filled a listing slot with no listing and a market slot with
 * no numbers. This module decides WHICH sections an issue carries from what is REAL, and records where each fact came from:
 *
 *   gatherSectionCandidates  — reads the verified inputs (market_data rows, the tenant's own ACTIVE listings, the local facts
 *                              and topic picks the writer already loaded). Unmeasured figures stay out (market_data writes 0
 *                              for "unknown"; a 0 is never rendered as a statistic).
 *   selectNewsletterSections — PURE. 2–5 sections by quality, locality, asset existence and frequency. A module without a
 *                              fact is OMITTED with its reason, never filled. Always a next action.
 *   enforcePlanOnSections    — PURE. A fact-bearing section the plan did not select (the model wrote a listing / event /
 *                              statistic / testimonial anyway) is DROPPED. Kept sections carry their provenance.
 *   stampSectionProvenance   — PURE. The creator stamps provenance server-side from the authored plan (never from the
 *                              browser: client-supplied `provenance` is stripped).
 *   verifyIssueProvenance    — at SEND: a canceled / postponed / expired event, a listing no longer active (sold), a
 *                              retired resource or a stale market row invalidates the issue BEFORE any recipient is mailed.
 *   newsletterQrDestination  — the optional QR's REAL public page (/listings/<id> for a planned listing, else the agent's
 *                              /p/<public_slug>, else none). The code itself is minted by THE ONE minter
 *                              (lib/marketing/tracked-qr.ts resolveArtifactQrSlot) — this module never mints.
 *
 * Not server-only and not a new store: provenance rides on the section objects inside newsletter_campaigns.content (the
 * stored issue the approval covers) and on ai_generated_content.metadata.section_plan; the event lineage stays
 * content_topic_uses (lib/newsletter/local-events.ts correctEvent already holds derived drafts through it). Every DB edge
 * takes an injected client so scripts/newsletter-sections-guard.ts drives it on the in-memory client.
 */
import {
  normalizeSectionType, NEWSLETTER_SECTION_TYPES, EDITORIAL_RECORD_FORMAT, type NewsletterSectionType, type EditorialThesisKey,
  type MarketPulseRecord, type PulseFigure, type HeldModuleRecord, type EventCardRecord, type SpotlightRecord, type QaCardRecord,
  type IssueEditorialRecord, type NewsletterBrandFrame, mastheadPalette,
} from "./section-types"
// THE one worded-amount finder (lane ZD2, wave 159): digits, magnitude words, words, ranges, hedges and bands. A leaf module (no
// imports). CLAUDE.md §6 — the rubric reads figures written in words through it; it never keeps a second copy.
import { writtenAmounts } from "@/lib/cma/customer-facing-guard"

type Db = { from: (table: string) => any }

const SECTION_PLAN_FORMAT = "newsletter_section_plan_v1"
const DAY_MS = 86_400_000
/** A market row older than this at PLANNING is not "current"; at SEND the allowance is MARKET_SEND_MAX_AGE_DAYS. */
const MARKET_PLAN_MAX_AGE_DAYS = 45
const MARKET_SEND_MAX_AGE_DAYS = 60
/** An event further out than this is not "upcoming" for this issue. */
const EVENT_HORIZON_DAYS = 45
const MIN_QUALITY = 0.5
const MAX_SECTIONS = 5
const MIN_SECTIONS = 2

type SectionModule =
  | "market_education" | "local_event" | "local_news" | "active_listing" | "community_value" | "evergreen_education" | "next_action"
  // WAVE 159 (ZN, Z17): the personalised lead story — the issue's thesis explained in 120–220 words. Voice, never a fact slot.
  | "lead_feature"

type SectionProvenance =
  | { kind: "market_data"; id: string; dataDate: string; area: string | null; source: string | null }
  | { kind: "local_event"; topicId: string; eventStart: string; eventEnd: string | null; url: string | null; publisher: string | null }
  | { kind: "listing"; listingId: string; statusAtSelection: "active"; listPrice: number }
  | { kind: "topic"; topicId: string; sourceUrl: string | null }

interface SectionCandidate {
  module: SectionModule
  sectionType: NewsletterSectionType
  /** 0..1 — how complete / trustworthy the underlying fact is. */
  quality: number
  /** The fact is in a place the audience actually lives. */
  local: boolean
  /** The supporting asset exists (a listing photo, a source link). */
  assetReady: boolean
  /** Lines the writer may state — and the ONLY lines it may state for this section. */
  facts: string[]
  provenance: SectionProvenance | null
  label: string
  /** WAVE 159 (ZN): the structured card the editorial layout renders for this module (figures with window + source, the
   *  event's exact date / place / source, the listing's representation and licensed photo, the Q&A's source label). */
  card?: { pulse?: MarketPulseRecord; event?: EventCardRecord; spotlight?: SpotlightRecord; qa?: QaCardRecord }
}

interface PlannedSection extends SectionCandidate { score: number; why: string }

export interface SectionPlan {
  format: typeof SECTION_PLAN_FORMAT
  decidedAt: string
  selected: PlannedSection[]
  omitted: Array<{ module: SectionModule; reason: string }>
  /** WAVE 159 (ZN): the issue's thesis and the modules HELD visibly (absent when planned without a thesis — legacy callers). */
  thesis?: IssueThesis
  held?: HeldModuleRecord[]
  /** An edit-in-place's carried record (planFromStoredIssue) — stamped as-is. */
  editorialRecord?: IssueEditorialRecord
}

/** Module → the canonical section types a section written for it may carry. */
const MODULE_SECTION_TYPES: Readonly<Record<SectionModule, readonly NewsletterSectionType[]>> = {
  market_education: ["market_update"],
  // One module per fact-bearing type (owner, 2026-12-11): local news is its own module now, so a news item is stamped with the
  // news item's provenance — never an event's or a guide's.
  local_event: ["local_event"],
  local_news: ["local_news"],
  active_listing: ["property_highlight", "new_listings"],
  community_value: ["neighborhood_spotlight", "tips", "mortgage_rates"],
  evergreen_education: ["tips"],
  next_action: ["cta"],
  lead_feature: ["agent_intro"],
}

/** Section types that STATE a fact (a number, a listing, an event, a business, a client quote). Only a selected module
 *  may carry one; agent_intro / tips / cta / custom are voice and advice, and pass. */
const FACT_SECTION_TYPES: ReadonlySet<NewsletterSectionType> = new Set<NewsletterSectionType>([
  "market_update", "new_listings", "property_highlight", "local_news", "local_event",
  "neighborhood_spotlight", "mortgage_rates", "testimonial", "community_eats",
])

const FACT_MODULES: readonly SectionModule[] = ["market_education", "local_event", "local_news", "active_listing", "community_value"]
const COMMUNITY_CATEGORIES = ["neighborhood", "buyer_advice", "seller_advice", "finance"]
/** The tenant's OWN first-party topics a newsletter may answer: a question its customers keep asking (faq), and a real-estate
 *  question rising in public conversation (market_pulse — topic-themes.ts redditTrendThemes). A competitor theme never reaches
 *  a consumer newsletter; it is the agent's content strategy, not the reader's news. */
const OWN_QUESTION_CATEGORIES = ["faq", "market_pulse"]
const NEWS_MAX_AGE_DAYS = 21

const clean = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim()
const ymd = (d: Date) => d.toISOString().slice(0, 10)
const pos = (v: unknown): number | null => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : null }
const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`

// ── Candidates ───────────────────────────────────────────────────────────────────────────────────────────────────

interface LocalFactLike {
  topicId: string; kind: string; title: string; url: string | null; publisher: string | null
  eventStart: string | null; eventEnd: string | null; venue: string | null; city: string | null; state: string | null
  confidence: number | null; temporal: string; publishedAt?: string | null
}
interface TopicLike {
  id: string; topic_title: string; value_angle: string | null; source_url: string | null; categories: string[]; is_brokerage_local?: boolean
}
interface MarketRow {
  id: string; market_area: string | null; city: string | null; state: string | null; data_date: string; source_type: string | null
  median_sale_price: unknown; sold_listings_30d: unknown; active_listings: unknown; new_listings_30d: unknown
  avg_days_on_market: unknown; months_of_inventory: unknown; price_trend_pct_1yr: unknown
  updated_at?: string | null; list_to_sale_ratio?: unknown
}
interface ListingRow {
  id: string; address: string | null; city: string | null; state: string | null; list_price: unknown; bedrooms: unknown
  bathrooms: unknown; sqft: unknown; status: string | null; primary_photo_url: string | null; photos: unknown
}

const MARKET_SOURCE_LABEL: Record<string, string> = {
  rentcast: "RentCast market data",
  cma_aggregate: "the brokerage's recent comparable-sales analyses",
}

/** PURE — the measured figures of one market row, as sentences. A null / 0 figure is UNKNOWN and is not stated. */
function marketFactLines(r: MarketRow): string[] {
  const area = clean(r.market_area) || [clean(r.city), clean(r.state)].filter(Boolean).join(", ") || "this market"
  const out: string[] = []
  const median = pos(r.median_sale_price); if (median) out.push(`Median sale price in ${area}: ${usd(median)}`)
  const sold = pos(r.sold_listings_30d); if (sold) out.push(`Homes sold in ${area} in the last 30 days: ${Math.round(sold)}`)
  const active = pos(r.active_listings); if (active) out.push(`Active listings in ${area}: ${Math.round(active)}`)
  const fresh = pos(r.new_listings_30d); if (fresh) out.push(`New listings in ${area} in the last 30 days: ${Math.round(fresh)}`)
  const dom = pos(r.avg_days_on_market); if (dom) out.push(`Average days on market in ${area}: ${Math.round(dom)}`)
  const moi = pos(r.months_of_inventory); if (moi) out.push(`Months of inventory in ${area}: ${moi.toFixed(1)}`)
  const trend = Number(r.price_trend_pct_1yr)
  if (Number.isFinite(trend) && trend !== 0) out.push(`Price change in ${area} over 12 months: ${trend > 0 ? "+" : ""}${trend.toFixed(1)}%`)
  return out
}

// ── WAVE 159 (ZN): the editorial cards — every figure with its window and source, every card from a verified row ──────────

const sourceLabel = (t: string | null) => MARKET_SOURCE_LABEL[clean(t)] ?? (clean(t) ? "recorded market data" : "recorded market data")

/**
 * PURE — one market row as the reader's MARKET PULSE: each MEASURED figure with the window the source measured it over, a
 * market-type label only when supply was measured (months of inventory: under 2 strong seller's, under 4 seller's, 4–6
 * balanced, over 6 to 8 buyer's, over 8 strong buyer's), and the uncertainty said out loud (a thin sample, the source's
 * scope, the reading's age, an unstated window). Fewer than two measured figures → null (a lone number is out of context).
 */
function marketPulseFrom(r: MarketRow, now: Date = new Date()): MarketPulseRecord | null {
  const asOf = String(r.data_date ?? "").slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf)) return null
  const area = clean(r.market_area) || [clean(r.city), clean(r.state)].filter(Boolean).join(", ") || "this market"
  const figures: PulseFigure[] = []
  const uncertainty: string[] = []
  const median = pos(r.median_sale_price)
  if (median) {
    figures.push({ key: "median_sale_price", label: "Median sale price", value: usd(median), raw: median, window: `period ending ${asOf}` })
    uncertainty.push(`The source does not state how long a period its median sale price covers; it is the latest period ending ${asOf}.`)
  }
  const sold = pos(r.sold_listings_30d); if (sold) figures.push({ key: "sold_30d", label: "Homes sold", value: String(Math.round(sold)), raw: Math.round(sold), window: `30 days to ${asOf}` })
  const fresh = pos(r.new_listings_30d); if (fresh) figures.push({ key: "new_30d", label: "New listings", value: String(Math.round(fresh)), raw: Math.round(fresh), window: `30 days to ${asOf}` })
  const active = pos(r.active_listings); if (active) figures.push({ key: "active", label: "Active listings", value: String(Math.round(active)), raw: Math.round(active), window: `snapshot on ${asOf}` })
  const dom = pos(r.avg_days_on_market); if (dom) figures.push({ key: "dom", label: "Average days on market", value: String(Math.round(dom)), raw: Math.round(dom), window: `reported for ${asOf}` })
  const moi = pos(r.months_of_inventory); if (moi) figures.push({ key: "moi", label: "Months of inventory", value: moi.toFixed(1), raw: Number(moi.toFixed(1)), window: `snapshot on ${asOf}` })
  const trend = Number(r.price_trend_pct_1yr)
  if (Number.isFinite(trend) && trend !== 0) figures.push({ key: "price_12m", label: "Price change", value: `${trend > 0 ? "+" : ""}${trend.toFixed(1)}%`, raw: Number(trend.toFixed(1)), window: `12 months to ${asOf}` })
  const ltsRaw = pos(r.list_to_sale_ratio)
  if (ltsRaw) { const pct = ltsRaw <= 2 ? ltsRaw * 100 : ltsRaw; figures.push({ key: "list_to_sale", label: "Sale price to list price", value: `${pct.toFixed(1)}%`, raw: Number(pct.toFixed(1)), window: `reported for ${asOf}` }) }
  if (figures.length < 2) return null
  if (sold && sold < 10) uncertainty.push(`Based on fewer than 10 sales in the window, so the median can swing on a few homes. Read it as directional.`)
  if (clean(r.source_type) === "cma_aggregate") uncertainty.push("Built from the brokerage's own comparable-sales analyses, not every sale in the area.")
  const age = Math.floor((now.getTime() - Date.parse(`${asOf}T00:00:00Z`)) / DAY_MS)
  if (age > 30) uncertainty.push(`This reading is ${age} days old.`)
  let stance: MarketPulseRecord["stance"] = null
  if (moi) {
    const label = moi < 2 ? "Strong seller's market" : moi < 4 ? "Seller's market" : moi <= 6 ? "Balanced market" : moi <= 8 ? "Buyer's market" : "Strong buyer's market"
    stance = { label, basis: `${moi.toFixed(1)} months of inventory, snapshot on ${asOf}` }
  } else uncertainty.push("Supply was not measured, so no buyer's or seller's market label is given.")
  return { rowId: String(r.id), area, source: sourceLabel(r.source_type), asOf, updatedAt: r.updated_at ? String(r.updated_at) : null, figures, stance, uncertainty }
}

const EVENT_GAP_WORDS: Record<string, string> = {
  no_exact_date: "it has no exact date", no_place: "it names no place", no_source: "it has no public source to check it against", low_confidence: "its details are not yet confirmed",
}
/** PURE — why an event cannot be a card (null = it can): exact date, a place, a public source, verified availability. */
function eventCardGap(f: LocalFactLike): string | null {
  if (!/^\d{4}-\d{2}-\d{2}/.test(String(f.eventStart ?? ""))) return "no_exact_date"
  if (!clean(f.venue) && !clean(f.city)) return "no_place"
  if (!/^https?:\/\//i.test(String(f.url ?? ""))) return "no_source"
  if ((f.confidence ?? 0) < 0.6) return "low_confidence"
  return null
}

/** PURE — the first identifiable consumer detail in a question (an email, a phone, a handle, a street address, a personal
 *  NAME carried by a cue, a long verbatim quote), or null. */
function identifiableDetail(text: string): string | null {
  const t = String(text ?? "")
  if (/[\w.+-]+@[\w-]+\.[\w.]{2,}/.test(t)) return "email"
  if (/(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/.test(t)) return "phone"
  if (/(?:^|\s)@[A-Za-z0-9_]{2,}/.test(t) || /\bu\/[A-Za-z0-9_-]{3,}/.test(t)) return "handle"
  if (/\b\d{2,6}\s+[A-Z][a-z]+(?:\s[A-Z][a-z]+)?\s(?:St|Street|Ave|Avenue|Rd|Road|Ln|Lane|Dr|Drive|Ct|Court|Blvd|Boulevard|Way|Pl|Place|Ter|Terrace)\b/.test(t)) return "street_address"
  if (personalName(t)) return "name"
  if (/["“][^"”]{80,}["”]/.test(t)) return "verbatim_quote"
  return null
}

// WAVE 159 (ZN follow-up): a personal NAME, read from the CUES a question carries it with — a self-introduction ("my name is
// Dana", "I'm Dana"), a relation ("my husband John"), an attribution ("Sarah K. asks"), a sign-off ("— Tom R.", "Thanks,
// Sarah"), an honorific ("Mrs. Alvarez"). A capitalised word is a name only beside a cue and outside this stoplist of words
// that start sentences or name a role; a Title-Cased headline turns the capital-letter cues off (every word is capitalised there)
// except "my name is", the attribution and the sign-off, which stand on the cue alone. Blind spot (published): a bare name with no
// cue ("John and I want to sell") reads like a place or a brand and is not caught here.
const NOT_A_NAME = new Set(("I A An The We You He She They It My Our Your Their His Her Is Are Was Were Be Should Would Could Can Will Do Does Did " +
  "How What When Where Why Who Which Whether And Or But So If Then Than That This These Those Thinking Looking Planning Trying Hoping Wondering New Not Just " +
  "Also Still Here There Now Buying Selling Moving Ready Retired Renting Married Single Reader Readers Buyer Buyers Seller Sellers Owner Owners Homeowner " +
  "Homeowners Someone Everyone Anyone People Many Most Some One Nobody Agent Agents Client Clients Neighbor Neighbors Investor Investors Family Families " +
  "Parents Retirees Thanks Thank Hi Hello Hey Dear Please Help Question Questions Asking Anonymous Me Us All Both Each Every First Second Last Next").split(" "))
const RELATION_RE = /\b(?:my|our)\s+(?:husband|wife|partner|spouse|fianc[eé]e?|boyfriend|girlfriend|son|daughter|kids?|mom|mother|dad|father|parents?|brother|sister|neighbou?r|friend|landlord|tenant|roommate|boss|grandson|granddaughter|grandma|grandpa|aunt|uncle|cousin)\s*,?\s+([A-Za-z]+)\b/gi
function personalName(text: string): boolean {
  const t = text.replace(/\s+/g, " ").trim()
  const isName = (w: string | undefined) => !!w && /^[A-Z][a-z]+$/.test(w) && !NOT_A_NAME.has(w)
  const longWords = t.split(" ").filter((w) => /^[A-Za-z]{4,}$/.test(w))
  const titleCased = longWords.length >= 3 && longWords.filter((w) => /^[A-Z]/.test(w)).length / longWords.length > 0.6
  const named = /\bmy name(?:['’]s| is)\s+([A-Za-z]+)/i.exec(t)?.[1]
  if (named && !/^(?:not|withheld|private|anonymous|unimportant)$/i.test(named)) return true
  const lead = /^\s*["“']?\s*([A-Z][a-z]+)(?:\s+([A-Z]\.|[A-Z][a-z]+))?\s*,?\s+(?:asks|asked|writes|wrote|wonders|wondered|wants to know|says)\b/i.exec(t)
  if (lead && isName(lead[1]) && !(lead[2] && NOT_A_NAME.has(lead[2]))) return true
  const signOff = /(?:[—–]|--|\bthanks,?|\bthank you,?|\bcheers,?|\bregards,?|\basked by|\bsigned,?)\s*([A-Z][a-z]+)(?:\s+[A-Z]\.?)?\s*[.!]?\s*$/i.exec(t)
  if (signOff && isName(signOff[1])) return true
  if (/\b(?:Mr|Mrs|Ms|Miss|Dr)\.?\s+[A-Z][a-z]+/.test(t)) return true
  if (titleCased) return false
  const intro = /(?:^|[\s,.!?;:])(?:I['’]m|I am|call me)\s+([A-Z][a-z]+)\b/.exec(t)
  if (intro && isName(intro[1])) return true
  for (const m of t.matchAll(RELATION_RE)) if (isName(m[1])) return true
  return false
}
/** A topic's identifiable detail, its title and its angle read SEPARATELY (a sign-off ends the title, not the pair). */
const topicDetail = (t: { topic_title: string; value_angle?: string | null }): string | null => identifiableDetail(t.topic_title) ?? identifiableDetail(t.value_angle ?? "")
const isPublicTheme = (cats: readonly string[]) => cats.includes("reddit_trends") || cats.includes("market_pulse")
const QA_LABEL: Record<QaCardRecord["source"], string> = {
  first_party: "A question our clients keep asking",
  public: "Asked in public conversation, not by our clients",
  guide: "From a public guide",
}

/** The listing's spotlight: the brokerage's representation, the current price, and a photo ONLY with recorded rights
 *  (lib/design-studio/design-store.ts mediaRights' rule: an attested owner upload, or a vendor delivery with its booking,
 *  approved for public marketing). An MLS-fed or unrecorded photo is not shown. Tenant-pinned; every error is read. */
async function listingSpotlight(db: Db, brokerageId: string, l: ListingRow, specs: string, errors: string[]): Promise<SpotlightRecord | null> {
  let brokerageName: string | null = null
  try {
    const { data, error } = await db.from("brokerages").select("name, dba").eq("id", brokerageId).limit(1)
    if (error) errors.push(`brokerages read refused: ${error.message ?? "unknown"}`)
    const b = ((data ?? []) as Array<{ name?: string | null; dba?: string | null }>)[0]
    brokerageName = clean(b?.dba) || clean(b?.name) || null
  } catch (e) { errors.push(`brokerages read threw: ${(e as Error)?.message ?? String(e)}`) }
  if (!brokerageName) return null
  let photo: SpotlightRecord["photo"] = null
  let photoHeld: string | null = "No photo with recorded rights is on file for this listing, so none is shown."
  try {
    const { data, error } = await db.from("listing_media")
      .select("file_url, photo_source, usage_intent, ownership_attested_by, vendor_booking_id, alt_text, is_primary, sort_order, media_type")
      .eq("brokerage_id", brokerageId).eq("listing_id", l.id).limit(25)
    if (error) { errors.push(`listing_media read refused: ${error.message ?? "unknown"}`); photoHeld = "The photo's rights could not be checked, so no photo is shown." }
    else {
      const rows = ((data ?? []) as Array<Record<string, any>>)
        .filter((m) => (m.media_type == null || m.media_type === "photo") && /^https:\/\//i.test(String(m.file_url ?? "")) && (m.usage_intent === "both" || m.usage_intent === "public_marketing"))
        .map((m) => ({ m, credit: m.photo_source === "owner_upload" && m.ownership_attested_by ? `Photo: ${brokerageName}` : m.photo_source === "vendor_delivery" && m.ownership_attested_by && m.vendor_booking_id ? "Photo: licensed from the listing photographer" : null }))
        .filter((x) => x.credit !== null)
        .sort((x, y) => Number(!!y.m.is_primary) - Number(!!x.m.is_primary) || Number(x.m.sort_order ?? 999) - Number(y.m.sort_order ?? 999))
      const best = rows[0]
      if (best) { photo = { url: String(best.m.file_url), alt: clean(best.m.alt_text) || `Photo of ${clean(l.address)}`, credit: best.credit! }; photoHeld = null }
    }
  } catch (e) { errors.push(`listing_media read threw: ${(e as Error)?.message ?? String(e)}`); photoHeld = "The photo's rights could not be checked, so no photo is shown." }
  return {
    listingId: l.id, address: clean(l.address), cityLine: [clean(l.city), clean(l.state)].filter(Boolean).join(", "),
    price: usd(pos(l.list_price)!), specs, representation: `Listed by ${brokerageName}`, photo, photoHeld,
  }
}

/**
 * Reads the verified inputs and turns each into at most one candidate per module. Tenant-pinned; a refused read is
 * returned as an error and that module is simply absent (never invented). The local facts and topics are the ones the
 * writer already loaded — passed in, not re-read.
 */
export async function gatherSectionCandidates(db: Db, a: {
  brokerageId: string
  /** agents.id of the author — only the author's OWN active listings are offered (an agent may advertise their own). */
  agentId: string | null
  now?: Date
  localFacts: readonly LocalFactLike[]
  topics: readonly TopicLike[]
  audienceCities: readonly (string | null)[]
  /** Listing ids the author asked to feature — preferred, but only if they pass the same checks. */
  preferredListingIds?: readonly string[]
}): Promise<{ candidates: SectionCandidate[]; errors: string[]; held: HeldModuleRecord[] }> {
  const now = a.now ?? new Date()
  const cities = new Set(a.audienceCities.map((c) => clean(c).toLowerCase()).filter(Boolean))
  const isLocal = (city: string | null | undefined) => cities.size > 0 && cities.has(clean(city).toLowerCase())
  const candidates: SectionCandidate[] = []
  const errors: string[] = []
  // WAVE 159 (ZN, Z08): a module whose reading is missing, stale, thin, unsourced or unlicensed is HELD — visibly, with a
  // sentence the reader sees — never filled with a seasonal tip or an unsourced figure.
  const held: HeldModuleRecord[] = []
  if (!a.brokerageId) return { candidates, errors: ["no tenant"], held }

  // 1 · market education — the freshest row with at least two MEASURED figures, read with its true windows and source.
  // The read is no longer floored at 45 days: a row older than that is read so the issue can SAY the reading is stale
  // (held) rather than silently carry no market band.
  try {
    const { data, error } = await db.from("market_data")
      .select("id, market_area, city, state, data_date, source_type, median_sale_price, sold_listings_30d, active_listings, new_listings_30d, avg_days_on_market, months_of_inventory, price_trend_pct_1yr, list_to_sale_ratio, updated_at")
      .eq("brokerage_id", a.brokerageId)
      .order("data_date", { ascending: false })
      .limit(10)
    if (error) {
      errors.push(`market_data read refused: ${error.message ?? "unknown"}`)
      held.push({ module: "market_education", label: "Market pulse", reason: "unreadable", sentence: "The market reading could not be read when this issue was prepared, so it carries no figures. Nothing here is estimated." })
    }
    const floor = ymd(new Date(now.getTime() - MARKET_PLAN_MAX_AGE_DAYS * DAY_MS))
    const all = ((data ?? []) as MarketRow[]).map((r) => ({ r, lines: marketFactLines(r) }))
    const rows = all.filter((x) => x.lines.length >= 2 && String(x.r.data_date ?? "") >= floor)
    rows.sort((x, y) => Number(isLocal(y.r.city)) - Number(isLocal(x.r.city)) || y.lines.length - x.lines.length)
    const best = rows[0]
    if (best) {
      const src = MARKET_SOURCE_LABEL[clean(best.r.source_type)] ?? (clean(best.r.source_type) || "recorded market data")
      const pulse = marketPulseFrom(best.r, now)
      candidates.push({
        module: "market_education", sectionType: "market_update", quality: Math.min(1, 0.5 + 0.1 * best.lines.length),
        local: isLocal(best.r.city), assetReady: true, label: "Local market education",
        facts: [...best.lines, `As of ${best.r.data_date}, per ${src}.`],
        provenance: { kind: "market_data", id: best.r.id, dataDate: best.r.data_date, area: best.r.market_area ?? best.r.city ?? null, source: best.r.source_type ?? null },
        ...(pulse ? { card: { pulse } } : {}),
      })
    } else if (!error) {
      const latest = all[0]
      const age = latest ? Math.floor((now.getTime() - Date.parse(`${String(latest.r.data_date).slice(0, 10)}T00:00:00Z`)) / DAY_MS) : null
      held.push(!latest
        ? { module: "market_education", label: "Market pulse", reason: "none_on_file", sentence: "No local market reading is on file yet, so this issue carries no market figures. They appear once a current reading is recorded." }
        : String(latest.r.data_date ?? "") < floor
          ? { module: "market_education", label: "Market pulse", reason: `stale:${age}d`, sentence: `The latest market reading on file is ${age} days old, too old to describe this month, so no figures are shown. They return when a current reading is recorded.` }
          : { module: "market_education", label: "Market pulse", reason: `thin:${latest.lines.length}`, sentence: "This month's market reading measured too little to report fairly, so no figures are shown rather than one number out of context." })
    }
  } catch (e) {
    errors.push(`market_data read threw: ${(e as Error)?.message ?? String(e)}`)
    held.push({ module: "market_education", label: "Market pulse", reason: "unreadable", sentence: "The market reading could not be read when this issue was prepared, so it carries no figures. Nothing here is estimated." })
  }

  // 2 · an upcoming, verified local event (the writer's local-facts read — local-intel is the source; never invented here).
  const horizon = ymd(new Date(now.getTime() + EVENT_HORIZON_DAYS * DAY_MS))
  const events = a.localFacts
    .filter((f) => f.kind === "local_event" && (f.temporal === "upcoming" || f.temporal === "ongoing") && !!f.eventStart && f.eventStart.slice(0, 10) <= horizon && (f.eventEnd ?? f.eventStart).slice(0, 10) >= ymd(now))
    .sort((x, y) => Number(isLocal(y.city)) - Number(isLocal(x.city)) || (y.confidence ?? 0) - (x.confidence ?? 0) || String(x.eventStart).localeCompare(String(y.eventStart)))
  // WAVE 159 (ZN, Z17): an event card needs an EXACT date, a place, a public source and verified availability (the fact's own
  // confidence ≥ 0.6). One that falls short is HELD and named — the slot is never refilled with a seasonal tip.
  const verdicts = events.map((f) => ({ f, why: eventCardGap(f) }))
  const ev = verdicts.find((v) => v.why === null)?.f
  if (ev) {
    const where = [clean(ev.venue), [clean(ev.city), clean(ev.state)].filter(Boolean).join(", ")].filter(Boolean).join(" · ")
    candidates.push({
      module: "local_event", sectionType: "local_event", quality: Math.max(0.5, Math.min(1, ev.confidence ?? 0.6)),
      local: isLocal(ev.city), assetReady: !!ev.url, label: "Upcoming local event",
      facts: [`${clean(ev.title)} — ${ev.eventStart!.slice(0, 10)}${ev.eventEnd && ev.eventEnd !== ev.eventStart ? ` to ${ev.eventEnd.slice(0, 10)}` : ""}${where ? ` · ${where}` : ""}`, `Source: ${ev.publisher ?? "the organizer"}${ev.url ? ` <${ev.url}>` : ""} — credit and link it; never imply who attends.`],
      provenance: { kind: "local_event", topicId: ev.topicId, eventStart: ev.eventStart!.slice(0, 10), eventEnd: ev.eventEnd ? ev.eventEnd.slice(0, 10) : null, url: ev.url, publisher: ev.publisher },
      card: { event: { topicId: ev.topicId, title: clean(ev.title), date: ev.eventStart!.slice(0, 10), endDate: ev.eventEnd && ev.eventEnd.slice(0, 10) !== ev.eventStart!.slice(0, 10) ? ev.eventEnd.slice(0, 10) : null, place: where, sourceName: clean(ev.publisher) || "the organizer", sourceUrl: String(ev.url), confidence: ev.confidence ?? 0 } },
    })
  } else if (verdicts.length > 0) {
    const why = verdicts[0].why!
    held.push({ module: "local_event", label: "Local event", reason: why, sentence: `An upcoming event was found, but ${EVENT_GAP_WORDS[why] ?? "it could not be verified"}, so it is not listed. Nothing else takes its place.` })
  }

  // 2b · a CURRENT local news item with its public source (owner, 2026-12-11: the issue is a real-estate newsletter — what is
  // happening where the reader lives — not a maintenance flyer). Cited or not offered; published in the last 21 days.
  const newsCutoff = ymd(new Date(now.getTime() - NEWS_MAX_AGE_DAYS * DAY_MS))
  const news = a.localFacts
    .filter((f) => f.kind === "local_news" && f.temporal === "current" && !!f.url && /^https?:\/\//i.test(String(f.url)) && (!f.publishedAt || f.publishedAt.slice(0, 10) >= newsCutoff))
    .sort((x, y) => Number(isLocal(y.city)) - Number(isLocal(x.city)) || (y.confidence ?? 0) - (x.confidence ?? 0) || String(y.publishedAt ?? "").localeCompare(String(x.publishedAt ?? "")))
  const nw = news[0]
  if (nw) {
    candidates.push({
      module: "local_news", sectionType: "local_news", quality: Math.max(0.5, Math.min(1, nw.confidence ?? 0.6)),
      local: isLocal(nw.city), assetReady: true, label: "Local news",
      facts: [`${clean(nw.title)}${nw.publishedAt ? ` (published ${nw.publishedAt.slice(0, 10)})` : ""}`, `Source: ${nw.publisher ?? "the publisher"} <${nw.url}> — explain what it means for homeowners and buyers here, in the agent's own words; name no person.`],
      provenance: { kind: "topic", topicId: nw.topicId, sourceUrl: nw.url },
    })
  }

  // 3 · the author's own ACTIVE listing (never sold inventory, never another agent's listing).
  if (a.agentId) {
    try {
      const { data, error } = await db.from("listings")
        .select("id, address, city, state, list_price, bedrooms, bathrooms, sqft, status, primary_photo_url, photos")
        .eq("brokerage_id", a.brokerageId).eq("agent_id", a.agentId).eq("status", "active").is("deleted_at", null)
        .order("updated_at", { ascending: false }).limit(10)
      if (error) errors.push(`listings read refused: ${error.message ?? "unknown"}`)
      const prefer = new Set(a.preferredListingIds ?? [])
      const ok = ((data ?? []) as ListingRow[]).filter((l) => l.status === "active" && clean(l.address) && pos(l.list_price))
      ok.sort((x, y) => Number(prefer.has(y.id)) - Number(prefer.has(x.id)) || Number(isLocal(y.city)) - Number(isLocal(x.city)))
      const l = ok[0]
      if (l) {
        const hasPhoto = !!l.primary_photo_url || (Array.isArray(l.photos) && l.photos.length > 0)
        const specs = [pos(l.bedrooms) && `${pos(l.bedrooms)} bd`, pos(l.bathrooms) && `${pos(l.bathrooms)} ba`, pos(l.sqft) && `${Math.round(pos(l.sqft)!).toLocaleString("en-US")} sq ft`].filter(Boolean).join(" · ")
        const spotlight = await listingSpotlight(db, a.brokerageId, l, specs, errors)
        candidates.push({
          module: "active_listing", sectionType: "property_highlight", quality: hasPhoto ? 0.85 : 0.7,
          local: isLocal(l.city), assetReady: hasPhoto, label: "Current listing",
          facts: [`${clean(l.address)}, ${[clean(l.city), clean(l.state)].filter(Boolean).join(", ")} — listed at ${usd(pos(l.list_price)!)}${specs ? ` · ${specs}` : ""}`, `Status: ACTIVE as of ${ymd(now)} (re-checked before sending; describe the home, never who it suits).`],
          provenance: { kind: "listing", listingId: l.id, statusAtSelection: "active", listPrice: pos(l.list_price)! },
          ...(spotlight ? { card: { spotlight } } : {}),
        })
      }
    } catch (e) { errors.push(`listings read threw: ${(e as Error)?.message ?? String(e)}`) }
  }

  // 4 · something of community value — a sourced guide / tip / financing explainer / neighborhood resource.
  // … OR a question this tenant's OWN customers keep asking (wave 155, at merge of lanes 155F / 155G2 / 155L; owner note: a
  // question asked consistently becomes a topic, and a newsletter carries something of value). Such a topic is first-party
  // and de-identified, so it has no source link — and this filter required one, so it could drive a video and a refurbish
  // but never a newsletter section. It is admitted ONLY when it is the tenant's own row (is_brokerage_local): another
  // tenant's question, or a platform-wide row with no source, is not this tenant's evidence.
  const community = a.topics
    .filter((t) => ((!!t.source_url && (t.categories ?? []).some((c) => COMMUNITY_CATEGORIES.includes(c))) || (!t.source_url && !!t.is_brokerage_local && (t.categories ?? []).some((c) => OWN_QUESTION_CATEGORIES.includes(c)))) && !(t.categories ?? []).includes("competitor_intel") && !(t.categories ?? []).includes("local_intel"))
  // WAVE 159 (ZN, Z17): a question that carries an identifiable consumer detail (an email, a phone number, a handle, a
  // street address) or a long verbatim quote is HELD — never paraphrased around. First-party and public questions are
  // labelled DISTINCTLY: a public (Reddit-counted) theme is never told to the reader, or the writer, as this tenant's clients'.
  // The question is HELD (and said so) only when no clean question can take the slot — a held band beside a Q&A card would
  // tell the reader two contradictory things about one slot.
  const identifiable = community.find((t) => topicDetail(t))
  const ct = community.find((t) => !topicDetail(t))
  if (identifiable && !ct) held.push({ module: "community_value", label: "Community question", reason: `identifiable_detail:${topicDetail(identifiable)}`, sentence: "This month's reader question carried a personal detail, so it is held until it can be asked without one." })
  if (ct) {
    const finance = (ct.categories ?? []).includes("finance")
    const qaSource: QaCardRecord["source"] = ct.source_url ? "guide" : isPublicTheme(ct.categories ?? []) ? "public" : "first_party"
    candidates.push({
      module: "community_value", sectionType: finance ? "mortgage_rates" : (ct.categories ?? []).includes("neighborhood") ? "neighborhood_spotlight" : "tips",
      quality: ct.is_brokerage_local ? 0.7 : 0.6, local: !!ct.is_brokerage_local, assetReady: true, label: finance ? "Financing explainer" : ct.source_url ? "Community guide" : (ct.categories ?? []).includes("market_pulse") ? "What people are asking" : "A question your clients ask",
      facts: [`${clean(ct.topic_title)}${ct.value_angle ? ` — ${clean(ct.value_angle)}` : ""}`, ct.source_url ? `Source: <${ct.source_url}> — explain it in the agent's own words${finance ? "; no rate, payment or approval promise" : ""}.` : qaSource === "public" ? "A question rising in public conversation (public Reddit threads counted by label — not your clients, never a person) — answer it in the agent's own words; quote no thread and name no one; state no figure, date or rate." : "A question your own clients keep asking (first-party, de-identified) — answer it in the agent's own words; state no figure, date or rate."],
      provenance: { kind: "topic", topicId: ct.id, sourceUrl: ct.source_url },
      card: { qa: { topicId: ct.id, source: qaSource, label: QA_LABEL[qaSource], question: clean(ct.topic_title), sourceUrl: ct.source_url ?? null } },
    })
  }
  return { candidates, errors, held }
}

// ── Selection (pure) ─────────────────────────────────────────────────────────────────────────────────────────────

/**
 * THE EVERGREEN FALLBACK IS REAL-ESTATE EDUCATION, one subject a month (owner, 2026-12-11: "the objects are seasonal maintenance
 * so these sections don't correlate to what the newsletter was supposed to be"). It used to be "Homeowner education", which the
 * writer filled with gutters, filters and smoke alarms. A newsletter from an agent teaches how buying, selling and the market
 * work; a home-care tip is at most a line, never the issue. Still no figure, date, business, event or listing.
 */
const EVERGREEN_SUBJECTS = [
  "what moves a home's value over a year, and how to read your own home's number (the factors, no figures)",
  "pre-qualified versus pre-approved, and what a seller looks for in an offer",
  "planning a spring sale: what to do in the sixty days before listing",
  "how an appraisal works, and what happens when it comes in below the price",
  "the home inspection: what is normal to find, and how repairs are negotiated",
  "moving in summer: timing a sale and a purchase together",
  "how to read a market report: inventory, days on market and price trends",
  "renting versus buying: the costs people forget on both sides",
  "selling in the fall: pricing and presentation when buyers are fewer but more serious",
  "property taxes and exemptions: the deadlines to check with your county",
  "buying over the holidays: less competition, and what to watch for",
  "year-end: the home records worth keeping, and planning next year's move",
] as const
function evergreenFor(now: Date): SectionCandidate {
  return {
    module: "evergreen_education", sectionType: "tips", quality: 0.5, local: false, assetReady: true, label: "Real estate, explained",
    facts: [`Evergreen education only: no statistic, price, date, business, event or listing may be named.`, `This month's subject: ${EVERGREEN_SUBJECTS[now.getUTCMonth()]}. Teach how buying, selling or the market works — not home maintenance.`],
    provenance: null,
  }
}
const NEXT_ACTION: SectionCandidate = {
  module: "next_action", sectionType: "cta", quality: 1, local: false, assetReady: true, label: "Next step",
  facts: ["One clear, low-pressure next step (reply, book a call, ask for a home value)."], provenance: null,
}


// ── WAVE 159 (ZN, P10 / Z07 / Z17): THE ISSUE THESIS ─────────────────────────────────────────────────────────────────
//
// Before this, two tenants with no local facts got BYTE-IDENTICAL writer prompts (the month's evergreen subject + a next
// step), and with facts the issue was whatever scored highest, with no idea holding it together. An issue now has ONE
// thesis, chosen from the audience (persona mix), the area (the audience's cities and the reading's locality), the last
// issue (its thesis is not repeated; its engagement is read), the agent's stated goal for this issue (the topic they typed
// — there is no stored "monthly goal" setting; a generic topic counts as none), the edition, and the evidence actually on
// file. A module is included only when it serves the thesis. With nothing to go on, the issue is an APPROVED EDUCATIONAL
// issue and the agent is ASKED for the missing input — never a maintenance dump.

export interface IssueThesis {
  key: EditorialThesisKey
  title: string
  angle: string
  whyChosen: string[]
  considered: Array<{ key: EditorialThesisKey; score: number; why: string }>
  relevantModules: SectionModule[]
  lead: { minWords: number; maxWords: number; mustCover: string[]; brief: string }
  explainerSubject: string
  cta: { label: string; outcome: string }
  locality: string | null
  edition: "agent" | "brokerage"
  inputsMissing: string[]
  askAgent: string | null
  variants: Array<{ persona: string; key: EditorialThesisKey; title: string; angle: string; cta: { label: string; outcome: string } }>
  /** WAVE 159 (ZN follow-up): the agent's monthly goal as READ against the evidence — the readers it names and whether they are
   *  on file, the place it names and how many readers live there. Null when no goal was given (or a generic one). */
  goalRead?: GoalRead | null
}

interface GoalRead {
  text: string
  /** Personas the goal names (first_time, downsize, …) and, of those, the ones with subscribers on file. */
  personas: string[]
  personasOnFile: string[]
  /** The place the goal names: an audience city (with its reader count), or a place none of the readers live in. */
  city: string | null
  cityReaders: number
}

export interface ThesisInput {
  personas: ReadonlyArray<{ persona: string; count: number }>
  cities: ReadonlyArray<{ city: string | null; state: string | null; count: number }>
  /** The agent's stated goal for this issue (the topic they typed); null / generic = none. */
  goal: string | null
  prior: { thesisKey: string | null; openRate: number | null; clickRate: number | null } | null
  /** The sender's versioned voice brief exists (it LEADS the prompt; it does not choose the thesis). */
  hasVoiceBrief: boolean
  edition: "agent" | "brokerage"
  candidates: readonly SectionCandidate[]
  held: readonly HeldModuleRecord[]
  now: Date
}

type Need = "market_stance" | "market_figures" | "market_held" | "community" | null
interface ThesisDef {
  key: EditorialThesisKey
  title: (area: string | null, now: Date) => string
  angle: string
  personas: Record<string, number>
  needs: Need
  goal: RegExp
  relevant: SectionModule[]
  mustCover: string[]
  explainer: string
  cta: { label: string; outcome: string }
}
const inArea = (area: string | null) => (area ? ` in ${area}` : " here")
const THESES: readonly ThesisDef[] = [
  { key: "supply_shift", title: (a) => `What the supply of homes${inArea(a)} is telling buyers and sellers`, angle: "How many homes are for sale decides who has room to negotiate; this month's reading, and what it changes for each side.",
    personas: { first_time: 0.5, upsize: 0.6, downsize: 0.6, relocated: 0.5, investor: 0.5, luxury: 0.4, expired: 0.6, fsbo: 0.5, other: 0.4 }, needs: "market_stance", goal: /inventory|supply|buyer'?s market|seller'?s market|competition|negotiat/i,
    relevant: ["market_education", "active_listing", "local_news", "community_value"], mustCover: ["what months of inventory means in plain words", "what the current balance changes for a buyer", "what it changes for a seller"],
    explainer: "how to read months of inventory and days on market", cta: { label: "Ask for the reading for your street", outcome: "a short note on how this month's supply applies to your home or search" } },
  { key: "pricing_questions", title: (a) => `How homes${inArea(a)} are being priced right now`, angle: "What recent sales say about pricing, and why the asking price and the selling price drift apart.",
    personas: { expired: 1, fsbo: 1, downsize: 0.6, upsize: 0.6, senior: 0.4, divorce: 0.3, probate: 0.3, other: 0.3 }, needs: "market_figures", goal: /pric|worth|value|list(ing)? price|sell(ing)? for/i,
    relevant: ["market_education", "active_listing", "community_value"], mustCover: ["how a price is set from recent sales", "why list and sale prices differ", "what that means before listing"],
    explainer: "how a comparative market analysis is built", cta: { label: "Ask what your home would list for", outcome: "a pricing conversation built on recent sales near you" } },
  // WAVE 159 round QZ (lane QN): this thesis no longer tells the reader the month "carries no figures" (TOMBSTONE: that title,
  // its "why this issue waits for a current reading" angle and the "why no figure is printed this month" must-cover) — an
  // omitted rung is not announced (owner, 2026-12-15). SURVIVOR: the same deliberate lesson, labeled as evergreen education.
  { key: "reading_pending", title: () => "How to read a local market report", angle: "A number without its window and its source can describe another month or another area; here is what to look for in any market report.",
    personas: { other: 0.3, first_time: 0.3, upsize: 0.3, downsize: 0.3, investor: 0.3 }, needs: "market_held", goal: /market|report|stat|number|trend/i,
    relevant: ["community_value", "local_event", "local_news", "active_listing"], mustCover: ["what a market report measures", "why the window and the source matter", "how to tell a current figure from a stale one"],
    explainer: "how to read a market report: inventory, days on market and price trends", cta: { label: "Ask for the numbers for your street", outcome: "a current reading for your area, with its date and its source" } },
  { key: "buying_power", title: () => "What sets your buying power before you tour a single home", angle: "Pre-approval, the monthly payment and the cash to close decide the search more than the list price does.",
    personas: { first_time: 0.7, relocated: 0.6, upsize: 0.5, military: 0.6, luxury: 0.3 }, needs: null, goal: /afford|budget|mortgage|rate|pre-?approv|loan|payment|down payment/i,
    relevant: ["community_value", "active_listing", "market_education"], mustCover: ["pre-qualified versus pre-approved", "the costs beyond the price", "why the payment matters more than the price"],
    explainer: "pre-qualified versus pre-approved, and what a seller looks for in an offer", cta: { label: "Book a buying-power conversation", outcome: "a clear picture of the payment and cash you are comfortable with" } },
  { key: "equity_without_a_number", title: () => "Your home's equity: how to think about it before anyone names a number", angle: "What builds equity, what a valuation can and cannot tell you, and how to use it in a next move.",
    personas: { downsize: 1, senior: 0.8, upsize: 0.6, divorce: 0.4, probate: 0.4, expired: 0.3 }, needs: null, goal: /equity|worth|home value|valuation|cash out|downsiz/i,
    relevant: ["market_education", "community_value", "local_event"], mustCover: ["what equity is and what moves it", "what an online estimate leaves out", "how equity funds a next move"],
    explainer: "what moves a home's value over a year (the factors, no figures)", cta: { label: "Ask for a home value conversation", outcome: "a considered estimate of your home's value from recent nearby sales" } },
  { key: "sequence_sell_buy", title: () => "Selling and buying at the same time: the order that protects you", angle: "Sell first, buy first or both at once: what each order risks, and the tools that bridge the gap.",
    personas: { upsize: 1, downsize: 0.8, relocated: 0.7, senior: 0.4 }, needs: null, goal: /move|moving|sell (and|then) buy|buy (and|then) sell|relocat|next home|bridge/i,
    relevant: ["active_listing", "market_education", "community_value"], mustCover: ["the risk in selling first", "the risk in buying first", "the contingencies and timing tools that bridge the two"],
    explainer: "moving: timing a sale and a purchase together", cta: { label: "Map out your move with us", outcome: "a timeline for selling and buying that fits your dates" } },
  { key: "first_home_path", title: () => "Your first home: the path from first conversation to keys", angle: "The steps in order, what each one costs in time, and where first-time buyers most often get surprised.",
    personas: { first_time: 1, military: 0.6, relocated: 0.4 }, needs: null, goal: /first[- ]time|first home|renter|rent vs|starter/i,
    relevant: ["community_value", "active_listing", "local_event", "market_education"], mustCover: ["the steps in order", "the inspection and appraisal in plain words", "the costs people forget"],
    explainer: "the home inspection: what is normal to find, and how repairs are negotiated", cta: { label: "Start your first-home plan", outcome: "a step-by-step plan for your first purchase" } },
  { key: "community_question", title: (a) => `The question people${a ? ` around ${a}` : ""} keep asking`, angle: "One question that keeps coming up, answered plainly, with what to check for your own situation.",
    personas: { other: 0.4, first_time: 0.3, upsize: 0.3, downsize: 0.3, senior: 0.3 }, needs: "community", goal: /question|faq|ask(ed)?|community|neighbo/i,
    relevant: ["community_value", "local_event", "local_news", "market_education"], mustCover: ["the question in the reader's words", "the honest answer and what it depends on", "what to check for yourself"],
    explainer: "renting versus buying: the costs people forget on both sides", cta: { label: "Send us your question", outcome: "a straight answer to the question you are weighing" } },
  { key: "investor_numbers", title: () => "Reading a rental property's numbers before you fall for it", angle: "Cash flow, vacancy and the costs a listing leaves out: how to read a deal on paper first.",
    personas: { investor: 1 }, needs: null, goal: /invest|rental|cash flow|cap rate|landlord|portfolio/i,
    relevant: ["market_education", "active_listing", "local_news"], mustCover: ["what cash flow includes", "vacancy and repairs as real costs", "the questions to ask before an offer"],
    explainer: "renting versus buying: the costs people forget on both sides", cta: { label: "Ask for a deal review", outcome: "a second read of a property's numbers before you commit" } },
] as const
const APPROVED_EDUCATIONAL = (now: Date): ThesisDef => ({
  key: "approved_educational", title: () => `Real estate, explained: ${EVERGREEN_SUBJECTS[now.getUTCMonth()].split(":")[0].split(",")[0]}`, angle: `This month's subject: ${EVERGREEN_SUBJECTS[now.getUTCMonth()]}.`,
  personas: {}, needs: null, goal: /$^/, relevant: ["community_value", "local_event", "local_news"],
  mustCover: ["how this part of buying or selling works", "what people most often get wrong about it", "what to ask before acting"],
  explainer: EVERGREEN_SUBJECTS[now.getUTCMonth()], cta: { label: "Reply with your question", outcome: "a direct answer from the agent on what you are weighing" },
})
const GENERIC_GOAL = /^\s*(?:(?:your\s+)?(?:\w+\s+)?(?:monthly|weekly)?\s*(?:real[- ]estate\s+)?(?:newsletter|update|issue)|monthly newsletter|newsletter)\s*$/i

// WAVE 159 (ZN follow-up): THE MONTHLY GOAL, READ AGAINST THE EVIDENCE. The goal used to be one regex per thesis over the typed
// topic. It is now read for WHO it names (the personas below) and WHERE (an audience city, or a place none of the readers live
// in), and each is weighed against what is on file: a goal that names first-time buyers lifts the theses that serve first-time
// buyers in proportion to that fit — fully when such readers are on file, by half when none are (and the agent is asked); a goal
// that names one of the audience's cities localises the issue there. Deterministic; nothing is invented about the readers.
const GOAL_PERSONAS: ReadonlyArray<readonly [RegExp, string, string]> = [
  [/first[- ]time|first home|starter home|\brenters?\b/i, "first_time", "first-time buyers"],
  [/downsiz|empty[- ]nest|smaller (?:home|place)|right[- ]siz/i, "downsize", "downsizers"],
  [/upsiz|bigger (?:home|place)|more space|growing family|move[- ]up/i, "upsize", "move-up buyers"],
  [/relocat|moving (?:to|here)|new to (?:the )?area|transferr/i, "relocated", "people relocating"],
  [/investor|rental propert|cash flow|landlord/i, "investor", "investors"],
  [/retire|senior|\b55\+|aging in place/i, "senior", "retirees"],
  [/luxury|high[- ]end/i, "luxury", "luxury buyers"],
  [/military|veteran|\bVA\b|\bPCS\b/, "military", "military families"],
]
const PERSONA_WORDS: Readonly<Record<string, string>> = Object.fromEntries(GOAL_PERSONAS.map(([, k, w]) => [k, w]))
const NOT_A_PLACE = /^(?:January|February|March|April|May|June|July|August|September|October|November|December|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|Spring|Summer|Fall|Autumn|Winter|The|This|That|Time|Your|Our|My|Their|Every|Each|All|Q[1-4])$/
const escapeRe = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
function readGoal(goal: string | null, input: Pick<ThesisInput, "personas" | "cities">): GoalRead | null {
  if (!goal) return null
  const personas = GOAL_PERSONAS.filter(([re]) => re.test(goal)).map(([, k]) => k)
  const personasOnFile = personas.filter((p) => input.personas.some((x) => x.persona === p && x.count > 0))
  const onFile = [...input.cities].filter((c) => clean(c.city)).sort((x, y) => y.count - x.count).find((c) => new RegExp(`\\b${escapeRe(clean(c.city))}\\b`, "i").test(goal))
  const named = /\b(?:in|around|near|on)\s+([A-Z][a-z]+(?:\s[A-Z][a-z]+)?)/.exec(goal)?.[1]
  const city = onFile ? clean(onFile.city) : named && !NOT_A_PLACE.test(named.split(" ")[0]) ? named : null
  return { text: goal, personas, personasOnFile, city, cityReaders: onFile ? onFile.count : 0 }
}

/** PURE — the issue's thesis and why. Deterministic (ties fall to catalogue order); every input that moved the choice is
 *  named in whyChosen, and every alternative considered is kept with its score. */
/** "a", "a and b", "a, b and c" — a list as a sentence writes it. */
function listAnd(xs: readonly string[]): string {
  return xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`
}

export function chooseIssueThesis(input: ThesisInput): IssueThesis {
  const total = input.personas.reduce((n, p) => n + p.count, 0)
  const share = (p: string) => (total > 0 ? (input.personas.find((x) => x.persona === p)?.count ?? 0) / total : 0)
  const topCity = [...input.cities].filter((c) => clean(c.city)).sort((x, y) => y.count - x.count)[0]
  const market = input.candidates.find((c) => c.module === "market_education")
  const goal = input.goal && !GENERIC_GOAL.test(input.goal) ? clean(input.goal) : null
  const gr = readGoal(goal, input)
  // The goal's city localises the issue when readers live there — unless a market reading on file describes another area (its
  // figures are that area's, so the issue keeps the reading's name).
  const pulseArea = clean(market?.card?.pulse?.area) || null
  const goalArea = gr?.cityReaders ? gr.city : null
  const area = goalArea && (!pulseArea || pulseArea.toLowerCase() === goalArea.toLowerCase()) ? goalArea : pulseArea || clean(topCity?.city) || null
  const has = (m: SectionModule) => input.candidates.some((c) => c.module === m && c.quality >= MIN_QUALITY)
  const needMet = (n: Need) => n === null ? true
    : n === "market_stance" ? !!market?.card?.pulse?.stance
    : n === "market_figures" ? !!market?.card?.pulse?.figures.some((f) => f.key === "median_sale_price" || f.key === "price_12m" || f.key === "list_to_sale")
    // A reading that was ATTEMPTED and held (stale, thin, unreadable) is evidence for "why this month carries no figures";
    // a tenant with no reading ever on file has nothing pending, so that thesis would describe a month that never existed.
    : n === "market_held" ? !market && input.held.some((h) => h.module === "market_education" && h.reason !== "none_on_file")
    : has("community_value")
  const score = (d: ThesisDef, only?: string) => {
    const why: string[] = []
    if (!needMet(d.needs)) return { s: -Infinity, why: [`needs ${String(d.needs).replace(/_/g, " ")}`] }
    let s = 0
    const fit = only ? (d.personas[only] ?? 0) : total > 0 ? Object.entries(d.personas).reduce((n, [p, w]) => n + share(p) * w, 0) : (d.needs ? 0.3 : 0.2)
    s += fit; if (fit > 0) why.push(`audience fit ${fit.toFixed(2)}`)
    if (d.needs) { s += 0.35; why.push(`evidence on file (${String(d.needs).replace(/_/g, " ")})`) }
    const support = d.relevant.filter((m) => has(m)).length
    if (support) { s += Math.min(0.2, 0.1 * support); why.push(`${support} verified module(s) serve it`) }
    if (goal && d.goal.test(goal)) { s += 0.6; why.push("matches the agent's goal for this issue") }
    if (gr?.personas.length) {
      const fit = Math.max(...gr.personas.map((p) => d.personas[p] ?? 0))
      if (fit > 0) {
        const onFile = gr.personas.some((p) => (d.personas[p] ?? 0) === fit && gr.personasOnFile.includes(p))
        s += 0.4 * fit * (onFile ? 1 : 0.5)
        why.push(`serves the readers the goal names (${listAnd(gr.personas.map((p) => PERSONA_WORDS[p] ?? p))})${onFile ? ", who are on file" : ", though none are on file"}`)
      }
    }
    if (d.needs && market?.local) { s += 0.1; why.push("the reading is local to the audience") }
    if (input.edition === "brokerage" && (d.needs === "market_stance" || d.needs === "community")) { s += 0.1; why.push("brokerage edition: an area-wide subject") }
    if (input.prior?.thesisKey === d.key) { s -= 0.45; why.push("ran last issue (-0.45)") }
    return { s, why }
  }
  const scored = THESES.map((d) => ({ d, ...score(d) }))
  const eligible = scored.filter((x) => Number.isFinite(x.s) && x.s >= 0.25).sort((x, y) => y.s - x.s)
  const fallback = APPROVED_EDUCATIONAL(input.now)
  const pick = eligible[0] ?? { d: fallback, s: 0.15, why: ["nothing on file points to a thesis: an approved educational issue"] }
  const inputsMissing = [total === 0 ? "who the audience is (no subscriber personas on file)" : null, goal ? null : "a goal for this issue", market || has("community_value") || has("active_listing") || has("local_event") ? null : "a verified local reading"].filter((x): x is string => !!x)
  // The goal against the evidence, in words: who it names and how many of them are on file, where it names and who lives there.
  const readersOf = (p: string) => input.personas.find((x) => x.persona === p)?.count ?? 0
  const goalWhy = gr && (gr.personas.length || gr.city)
    ? `goal read against the readers on file: ${[gr.personas.length ? gr.personas.map((p) => `${PERSONA_WORDS[p] ?? p} (${readersOf(p)} of ${total} readers)`).join(", ") : null, gr.city ? `${gr.city} (${gr.cityReaders} reader${gr.cityReaders === 1 ? "" : "s"})` : null].filter(Boolean).join("; ")}`
    : null
  const topPersona = [...input.personas].sort((x, y) => y.count - x.count)[0]
  const goalQuestions = [
    gr && gr.personas.length && !gr.personasOnFile.length && total > 0 ? `Your goal names ${listAnd(gr.personas.map((p) => PERSONA_WORDS[p] ?? p))}, but none of your subscribers are on file as ${gr.personas.length > 1 ? "any of them" : PERSONA_WORDS[gr.personas[0]] ?? "those readers"}${topPersona ? ` (most are ${PERSONA_WORDS[topPersona.persona] ?? "other readers"})` : ""}. The issue is written as you asked; tell me if it should speak to the readers you have instead.` : null,
    gr?.city && !gr.cityReaders && topCity ? `Your goal names ${gr.city}, but none of your subscribers are on file there (most are in ${clean(topCity.city)}). Tell me if the issue should cover ${clean(topCity.city)} instead, or add readers in ${gr.city}.` : null,
  ].filter((x): x is string => !!x)
  const priorWhy = input.prior?.thesisKey
    ? `last issue: ${input.prior.thesisKey.replace(/_/g, " ")}${input.prior.openRate != null ? `, opened by ${Math.round(input.prior.openRate * (input.prior.openRate <= 1 ? 100 : 1))}%` : ""}${input.prior.clickRate != null ? `, clicked by ${Math.round(input.prior.clickRate * (input.prior.clickRate <= 1 ? 100 : 1))}%` : ""}`
    : "no prior issue on file"
  const variants: IssueThesis["variants"] = []
  for (const p of [...input.personas].sort((x, y) => y.count - x.count).slice(0, 3)) {
    const best = THESES.map((d) => ({ d, ...score(d, p.persona) })).filter((x) => Number.isFinite(x.s) && (x.d.personas[p.persona] ?? 0) >= 0.6).sort((x, y) => y.s - x.s)[0]
    if (best && best.d.key !== pick.d.key && !variants.some((v) => v.key === best.d.key)) variants.push({ persona: p.persona, key: best.d.key, title: best.d.title(area, input.now), angle: best.d.angle, cta: { ...best.d.cta } })
  }
  return {
    key: pick.d.key, title: pick.d.title(area, input.now), angle: pick.d.angle,
    whyChosen: [...pick.why, ...(goalWhy ? [goalWhy] : []), priorWhy, input.hasVoiceBrief ? "written in the sender's voice brief" : "no voice brief on file (default voice)", `${input.edition} edition`],
    considered: scored.map((x) => ({ key: x.d.key, score: Number.isFinite(x.s) ? Number(x.s.toFixed(3)) : -1, why: x.why.join("; ") })),
    relevantModules: [...pick.d.relevant],
    lead: { minWords: 120, maxWords: 220, mustCover: [...pick.d.mustCover], brief: `${pick.d.title(area, input.now)}. ${pick.d.angle}` },
    explainerSubject: pick.d.explainer, cta: { ...pick.d.cta }, locality: area, edition: input.edition,
    inputsMissing,
    askAgent: [pick.d.key === "approved_educational" ? `This is an approved educational issue. ${inputsMissing.length ? `Missing: ${listAnd(inputsMissing)}.` : "Nothing on file points clearly to one subject."} Tell me who it is for or what you want it to achieve this month, and the next issue is built around that.` : null, ...goalQuestions].filter(Boolean).join(" ") || null,
    variants, goalRead: gr,
  }
}

/**
 * PURE — choose 2–5 sections. Score = quality + locality + asset existence − repetition of last issue's module. One
 * section per module; fact modules below MIN_QUALITY are omitted; with no fact module the issue is evergreen education +
 * a next action (2 sections) — still nothing stated that is not verified.
 */
export function selectNewsletterSections(candidates: readonly SectionCandidate[], opts: { recentModules?: readonly string[]; now?: Date; thesis?: IssueThesis; held?: readonly HeldModuleRecord[] } = {}): SectionPlan {
  if (opts.thesis) return selectForThesis(candidates, { ...opts, thesis: opts.thesis })
  const recent = new Set(opts.recentModules ?? [])
  const scored = candidates
    .filter((c) => FACT_MODULES.includes(c.module))
    .map((c) => {
      const score = c.quality + (c.local ? 0.15 : 0) + (c.assetReady ? 0.05 : 0) - (recent.has(c.module) ? 0.2 : 0)
      const why = [`quality ${c.quality.toFixed(2)}`, c.local ? "in the audience's area" : null, c.assetReady ? "asset on file" : null, recent.has(c.module) ? "ran last issue (-0.2)" : null].filter(Boolean).join(", ")
      return { ...c, score, why }
    })
  const bestPerModule = new Map<SectionModule, PlannedSection>()
  for (const c of scored) { const cur = bestPerModule.get(c.module); if (!cur || c.score > cur.score) bestPerModule.set(c.module, c) }
  const omitted: SectionPlan["omitted"] = []
  const facts: PlannedSection[] = []
  for (const m of FACT_MODULES) {
    const c = bestPerModule.get(m)
    if (!c) omitted.push({ module: m, reason: "no_verified_fact" })
    else if (c.quality < MIN_QUALITY) omitted.push({ module: m, reason: `below_quality:${c.quality.toFixed(2)}` })
    else facts.push(c)
  }
  facts.sort((x, y) => y.score - x.score)
  const kept = facts.slice(0, MAX_SECTIONS - 1)
  for (const c of facts.slice(MAX_SECTIONS - 1)) omitted.push({ module: c.module, reason: "over_capacity" })
  const evergreen = evergreenFor(opts.now ?? new Date())
  const body: PlannedSection[] = kept.length > 0 ? kept : [{ ...evergreen, score: evergreen.quality, why: "no verified fact module — evergreen real-estate education only" }]
  const selected = [...body, { ...NEXT_ACTION, score: 1, why: "every issue ends with one next step" }]
    .sort((x, y) => NEWSLETTER_SECTION_TYPES[x.sectionType].defaultOrder - NEWSLETTER_SECTION_TYPES[y.sectionType].defaultOrder)
  return { format: SECTION_PLAN_FORMAT, decidedAt: (opts.now ?? new Date()).toISOString(), selected: selected.slice(0, Math.max(MIN_SECTIONS, Math.min(MAX_SECTIONS, selected.length))), omitted }
}


const MAX_THESIS_FACTS = 4
/**
 * WAVE 159 round QZ (lane QN, QZ18 — owner, 2026-12-15: "newsletter need a rung"; "those sections if nothing is new, then dont
 * show those sections for that market"): THE EDITORIAL PRIORITY RUNG. An issue reads top to bottom in this order — the lead
 * story, then verified local market facts and local news, then a relevant dated event, then original insight (the answer to a
 * question readers keep asking, then a deliberate, labeled explainer), then a real listing when one is authorized, and last
 * the one next step. A rung with no new, sourced, dated evidence for THIS market is not planned and is not drawn: the rungs
 * below it move up (the layout reads the same order — lib/kernel/newsletter/assemble.ts renderEditorialIssue). The staff
 * record keeps what was omitted and why (SectionPlan.omitted / held); a reader never sees a slot for it.
 */
export const EDITORIAL_RUNG: readonly SectionModule[] = ["lead_feature", "market_education", "local_news", "local_event", "community_value", "evergreen_education", "active_listing", "next_action"]
export const rungIndex = (m: string | null | undefined): number => { const i = EDITORIAL_RUNG.indexOf(m as SectionModule); return i < 0 ? EDITORIAL_RUNG.length : i }
/** PURE — the thesis plan: the lead story, the fact modules that SERVE the thesis (off-thesis ones omitted by name; at most
 *  four — the market band, the event card, the spotlight, the Q&A), a LABELED explainer only when it is chosen deliberately
 *  (the facts on the thesis are thin, or the thesis is the explainer's own), and one restrained next step (persona variants of
 *  the lead ride beside it), in the rung's order. */
function selectForThesis(candidates: readonly SectionCandidate[], opts: { recentModules?: readonly string[]; now?: Date; thesis: IssueThesis; held?: readonly HeldModuleRecord[] }): SectionPlan {
  const now = opts.now ?? new Date()
  const t = opts.thesis
  const recent = new Set(opts.recentModules ?? [])
  const best = new Map<SectionModule, PlannedSection>()
  for (const c of candidates.filter((x) => FACT_MODULES.includes(x.module))) {
    const score = c.quality + (c.local ? 0.15 : 0) + (c.assetReady ? 0.05 : 0) - (recent.has(c.module) ? 0.2 : 0)
    const why = [`quality ${c.quality.toFixed(2)}`, c.local ? "in the audience's area" : null, c.assetReady ? "asset on file" : null, recent.has(c.module) ? "ran last issue (-0.2)" : null, `serves the thesis "${t.key}"`].filter(Boolean).join(", ")
    const cur = best.get(c.module); if (!cur || score > cur.score) best.set(c.module, { ...c, score, why })
  }
  const omitted: SectionPlan["omitted"] = []
  const facts: PlannedSection[] = []
  for (const m of FACT_MODULES) {
    const c = best.get(m)
    if (!c) omitted.push({ module: m, reason: (opts.held ?? []).some((h) => h.module === m) ? `held:${(opts.held ?? []).find((h) => h.module === m)!.reason}` : "no_verified_fact" })
    else if (c.quality < MIN_QUALITY) omitted.push({ module: m, reason: `below_quality:${c.quality.toFixed(2)}` })
    else if (!t.relevantModules.includes(m)) omitted.push({ module: m, reason: `off_thesis:${t.key}` })
    else facts.push(c)
  }
  facts.sort((x, y) => y.score - x.score)
  const kept = facts.slice(0, MAX_THESIS_FACTS)
  for (const c of facts.slice(MAX_THESIS_FACTS)) omitted.push({ module: c.module, reason: "over_capacity" })
  const lead: PlannedSection = {
    module: "lead_feature", sectionType: "agent_intro", quality: 1, local: !!t.locality, assetReady: true, label: "Lead story", provenance: null, score: 1,
    why: `the issue's thesis: ${t.title}`,
    facts: [`Thesis: ${t.title} — ${t.angle}`, `${t.lead.minWords}–${t.lead.maxWords} words of real explanation, in the reader's terms. Cover: ${t.lead.mustCover.join("; ")}.`, "No figure, price, rate or date in the lead: the figures live in the market band, with their window and source."],
  }
  // TOMBSTONE (wave 159 round QZ, lane QN): "an explainer because the market reading is held", whose direction told the writer
  // to "say plainly that figures return when a current reading is recorded" — a maintenance line standing in the market's slot.
  // A rung with nothing new is OMITTED (owner, 2026-12-15). SURVIVOR: the explainer below, chosen only deliberately and labeled.
  const explainer: PlannedSection[] = kept.length < 2 || t.key === "reading_pending"
    ? [{ module: "evergreen_education", sectionType: "tips", quality: 0.5, local: false, assetReady: true, label: "How it works (evergreen education, labeled)", provenance: null, score: 0.5, why: kept.length < 2 ? "too few verified modules on the thesis: a deliberate, labeled explainer — never a filler fact" : "the thesis is the explainer's own",
        facts: ["Evergreen education only: no statistic, count, price, date, business, event or listing may be named.", `Subject: ${t.explainerSubject}. Teach how buying, selling or the market works — not home maintenance.`, "It is labeled as background reading that holds in any month; it never stands in for a market reading, an event or a listing."] }]
    : []
  const next: PlannedSection = { ...NEXT_ACTION, score: 1, why: "every issue ends with one restrained next step", facts: [`One next step, no urgency or scarcity: "${t.cta.label}" — ${t.cta.outcome}.`] }
  const selected = [lead, ...kept, ...explainer, next].sort((x, y) => rungIndex(x.module) - rungIndex(y.module))
  return { format: SECTION_PLAN_FORMAT, decidedAt: now.toISOString(), selected, omitted, thesis: t, held: [...(opts.held ?? [])] }
}

/** The local rungs — the modules that carry new, sourced, dated evidence for ONE market. */
export const LOCAL_EVIDENCE_MODULES: readonly SectionModule[] = ["market_education", "local_news", "local_event", "active_listing"]
const GATHER_TASK: Partial<Record<SectionModule, (area: string) => string>> = {
  market_education: (a) => `Record a current market reading for ${a}: dated within the last ${MARKET_PLAN_MAX_AGE_DAYS} days, with its source.`,
  local_news: (a) => `Add one local news item for ${a} from the last ${NEWS_MAX_AGE_DAYS} days, with its publisher and a link to it.`,
  local_event: (a) => `Add one upcoming event in ${a} within the next ${EVENT_HORIZON_DAYS} days, with its exact date, its place and a public source link.`,
  active_listing: () => "Feature one of your active listings, with its current price and a photo you have the rights to use.",
}
export type IssueSubstance =
  | { ok: true; localModules: SectionModule[] }
  | { ok: false; reason: string; words: string; gather: string[] }
/**
 * PURE — WAVE 159 round QZ (QN, DIRECTIVE §7: "If no sufficient substantive issue, hold with reason and task to gather
 * information, no fake event/market data"): is there enough for THIS issue? An edition whose premise is local curation (the
 * Insider Edit — events, development watch, the deal of the week) needs at least one local rung with new, sourced, dated
 * evidence; with none it is HELD with the reason in words and one gathering task per missing rung — never padded with an
 * invented event, a seasonal tip or an apology band. Any other template may run as a deliberate, labeled educational issue.
 */
export function decideIssueSubstance(plan: SectionPlan, opts: { requireLocal: boolean; area?: string | null }): IssueSubstance {
  const localModules = plan.selected.map((s) => s.module).filter((m) => LOCAL_EVIDENCE_MODULES.includes(m))
  if (!opts.requireLocal || localModules.length > 0) return { ok: true, localModules }
  const area = clean(opts.area) || plan.thesis?.locality || "your market"
  const gather = LOCAL_EVIDENCE_MODULES.map((m) => GATHER_TASK[m]?.(area)).filter((x): x is string => !!x)
  const why = plan.omitted.filter((o) => LOCAL_EVIDENCE_MODULES.includes(o.module)).map((o) => `${o.module}:${o.reason}`).join("|")
  return { ok: false, reason: `insufficient_substance:local_curation${why ? `:${why}` : ""}`.slice(0, 300), words: `Held: this edition is built from local news, events and listings, and nothing new with a source and a date is on file for ${area} this time. Nothing was written or kept. To run it, gather one of these, then draft again: ${gather.join(" ")}`, gather }
}

/** PURE — the writer's section directive. It replaces the template's fixed list; it is also the RULE. */
export function renderPlanForPrompt(plan: SectionPlan): string {
  const lines = plan.selected.map((s, i) => `${i + 1}. section_type="${s.sectionType}"${plan.thesis ? ` type="${s.module}"` : ""} — ${s.label}\n${s.facts.map((f) => `   • ${f}`).join("\n")}`)
  const omitted = plan.omitted.length ? `\nOMITTED (no verified fact — do NOT write these): ${plan.omitted.map((o) => o.module.replace(/_/g, " ")).join(", ")}` : ""
  const t = plan.thesis
  const thesis = t ? `═══ THIS ISSUE'S THESIS (chosen from the audience, the area, the last issue and the goal) ═══
Thesis: ${t.title}
Angle: ${t.angle}
Why this thesis: ${t.whyChosen.join("; ")}
${t.locality ? `Area: ${t.locality}\n` : ""}Every section serves this thesis; a module that does not was omitted. The lead story (section_type="agent_intro") explains the thesis in ${t.lead.minWords}–${t.lead.maxWords} words, opens with the reader's situation (not the agent), states no figure, and ends on the one next step.
${t.variants.length ? `Persona variants of the lead — write ONE extra agent_intro per line, with target_personas set to that persona, on its own angle:\n${t.variants.map((v) => `   • persona="${v.persona}": ${v.title} — ${v.angle}`).join("\n")}\n` : ""}${(plan.held ?? []).length ? `NOT IN THIS ISSUE (no new, sourced, dated evidence for this market — the layout omits them and the sections below move up; do NOT write them, mention that they are missing, or hint at a figure): ${(plan.held ?? []).map((h) => h.label).join(", ")}\n` : ""}Write the sections in the order listed (the editorial rung: market facts and local news, then the event, then the insight, then the listing, then the next step).\nQ&A wording: a question our clients ask is "a question our clients keep asking"; a public-conversation question is never called our clients'. Quote no one; name no one.\nSet each section's "type" to the type shown on its line (it tells the layout which module the section is).\n\n` : ""
  return `${thesis}═══ SECTIONS SELECTED FOR THIS ISSUE (from verified facts) ═══\nWrite EXACTLY these ${plan.selected.length} sections (persona / location variants of the same section are allowed). State only the facts listed under each section; a figure, listing, event, business or client quote that is not listed must not appear.\n${lines.join("\n")}${omitted}`
}

type AnySection = { type?: string; section_type?: string; title?: string; provenance?: unknown; plan_module?: unknown; editorial?: unknown }

/** The plan's section that owns this type. Two modules can own one type (a Q&A and an explainer are both `tips`): the
 *  writer's `type` names the module (renderPlanForPrompt asks for it on a thesis plan), so it picks between them; without
 *  that hint the first owner in plan order wins (the legacy rule). */
function moduleForType(plan: SectionPlan, t: NewsletterSectionType, hint?: unknown): PlannedSection | null {
  const owners = plan.selected.filter((s) => MODULE_SECTION_TYPES[s.module].includes(t))
  return owners.find((s) => typeof hint === "string" && s.module === hint.trim()) ?? owners[0] ?? null
}

/** PURE — drop fact-bearing sections the plan did not select; stamp provenance on the rest. */
export function enforcePlanOnSections<T extends AnySection>(sections: readonly T[], plan: SectionPlan): { sections: T[]; dropped: Array<{ title: string; sectionType: string; reason: string }> } {
  const dropped: Array<{ title: string; sectionType: string; reason: string }> = []
  const kept: T[] = []
  const record = editorialRecordFromPlan(plan)
  for (const s of sections) {
    const t = normalizeSectionType(s.section_type ?? s.type)
    const owner = moduleForType(plan, t, s.type)
    if (FACT_SECTION_TYPES.has(t) && !owner) { dropped.push({ title: clean(s.title), sectionType: t, reason: "no_verified_fact_for_section" }); continue }
    kept.push(stampOne(s, owner, record))
  }
  return { sections: keepIssueRecord(kept, record), dropped }
}

/** The issue-level record rides on the lead story. An issue WITHOUT a lead story (the writer left it out, or an editor
 *  deleted it) would otherwise lose the record with it, and both senders would then read the issue as a manual one and
 *  skip the editorial review — so the record moves to the first stamped section instead, and the review it unlocks
 *  holds the issue for its missing lead. */
function keepIssueRecord<T extends AnySection>(sections: T[], record: IssueEditorialRecord | null): T[] {
  if (!record || sections.some((s) => (s.editorial as { issue?: unknown } | undefined)?.issue)) return sections
  const at = sections.findIndex((s) => (s.editorial as { format?: unknown } | undefined)?.format === EDITORIAL_RECORD_FORMAT)
  if (at < 0) return sections
  return sections.map((s, i) => (i === at ? { ...s, editorial: { ...(s.editorial as object), issue: record } } : s))
}

/** PURE — FAIL CLOSED: an issue whose sections carry the editorial contract's stamp but no issue record anywhere was
 *  written under the contract and has lost the record the review needs. It is never mailed as if it were a manual issue. */
export function editorialRecordMissing(sections: readonly unknown[] | null): boolean {
  const stamped = (sections ?? []).some((s) => ((s as AnySection)?.editorial as { format?: unknown } | undefined)?.format === EDITORIAL_RECORD_FORMAT)
  return stamped && editorialFromStoredIssue(sections) === null
}

/** Client-supplied provenance / plan_module / editorial are ALWAYS stripped; the server's plan stamps. WAVE 159 (ZN): a plan
 *  with a thesis also stamps the editorial record — the issue-level record rides on the lead story (on the first stamped
 *  section when there is no lead: keepIssueRecord), each card on its own module's section — so the figures the layout
 *  prints come from the verified row, never from the browser's copy. */
function stampOne<T extends AnySection>(s: T, owner: PlannedSection | null, record: IssueEditorialRecord | null = null): T {
  const { provenance: _clientProvenance, plan_module: _clientModule, editorial: _clientEditorial, ...rest } = s
  void _clientProvenance; void _clientModule; void _clientEditorial
  if (!owner) return rest as unknown as T
  const stamped: Record<string, unknown> = { ...rest, plan_module: owner.module, provenance: owner.provenance ? [owner.provenance] : [] }
  if (record) stamped.editorial = { format: EDITORIAL_RECORD_FORMAT, thesis: record.thesis.key, module: owner.module, ...(owner.module === "lead_feature" ? { issue: record } : {}) }
  return stamped as unknown as T
}

/** PURE — the creator's stamp: client-supplied provenance is stripped; the authored plan (read server-side) stamps. */
export function stampSectionProvenance<T extends AnySection>(sections: readonly T[], plan: SectionPlan | null): T[] {
  const record = plan ? editorialRecordFromPlan(plan) : null
  return keepIssueRecord(sections.map((s) => stampOne(s, plan ? moduleForType(plan, normalizeSectionType(s.section_type ?? s.type), s.type) : null, record)), record)
}

/** PURE — the stored editorial record of a thesis plan (null for a plan without one). An edit-in-place carries the record
 *  the stored issue already had (planFromStoredIssue). */
export function editorialRecordFromPlan(plan: SectionPlan): IssueEditorialRecord | null {
  if (plan.editorialRecord) return plan.editorialRecord
  const t = plan.thesis
  if (!t) return null
  const card = (m: SectionModule) => plan.selected.find((x) => x.module === m)?.card
  return {
    format: EDITORIAL_RECORD_FORMAT, edition: t.edition,
    thesis: { key: t.key, title: t.title, angle: t.angle, cta: { ...t.cta }, variants: t.variants.map((v) => ({ ...v })) },
    pulse: card("market_education")?.pulse ?? null, held: [...(plan.held ?? [])],
    event: card("local_event")?.event ?? null, spotlight: card("active_listing")?.spotlight ?? null, qa: card("community_value")?.qa ?? null,
  }
}

/** PURE — the editorial record a stored issue carries (on its lead story), or null for a manual / pre-contract issue. */
export function editorialFromStoredIssue(sections: readonly unknown[] | null): IssueEditorialRecord | null {
  for (const s of sections ?? []) {
    const e = (s as AnySection)?.editorial as { issue?: IssueEditorialRecord } | undefined
    const r = e?.issue
    if (r && r.format === EDITORIAL_RECORD_FORMAT && r.thesis && typeof r.thesis.key === "string" && Array.isArray(r.held)) return r
  }
  return null
}

/** PURE — read back a stored plan (ai_generated_content.metadata.section_plan); anything else → null. */
export function parseSectionPlan(v: unknown): SectionPlan | null {
  if (!v || typeof v !== "object") return null
  const p = v as Partial<SectionPlan>
  if (p.format !== SECTION_PLAN_FORMAT || !Array.isArray(p.selected)) return null
  return {
    format: SECTION_PLAN_FORMAT, decidedAt: String(p.decidedAt ?? ""), selected: p.selected as PlannedSection[], omitted: Array.isArray(p.omitted) ? p.omitted : [],
    ...(p.thesis && typeof p.thesis === "object" && typeof (p.thesis as IssueThesis).key === "string" ? { thesis: p.thesis as IssueThesis, held: Array.isArray(p.held) ? p.held : [] } : {}),
  }
}

/** PURE — a plan rebuilt from an already-stored issue (edit-in-place keeps the provenance it had). */
export function planFromStoredIssue(content: unknown): SectionPlan | null {
  const issue = parseStoredIssue(content)
  if (!issue.sections) return null
  const selected: PlannedSection[] = []
  for (const s of issue.sections as AnySection[]) {
    const m = typeof s.plan_module === "string" ? (s.plan_module as SectionModule) : null
    if (!m || !(m in MODULE_SECTION_TYPES) || selected.some((x) => x.module === m)) continue
    const prov = Array.isArray(s.provenance) ? (s.provenance[0] as SectionProvenance | undefined) ?? null : null
    selected.push({ module: m, sectionType: normalizeSectionType(s.section_type ?? s.type), quality: 1, local: false, assetReady: true, facts: [], provenance: prov, label: m, score: 1, why: "carried from the stored issue" })
  }
  const editorialRecord = editorialFromStoredIssue(issue.sections)
  return selected.length ? { format: SECTION_PLAN_FORMAT, decidedAt: "", selected, omitted: [], ...(editorialRecord ? { editorialRecord } : {}) } : null
}

/**
 * PURE — newsletter_campaigns.content is either HTML / prose (the manual editor) or the creator's JSON section array.
 * The array is NOT an intro: its sections are already rendered from newsletter_sections, so the intro is empty. (Before
 * this, both senders put the raw JSON text at the top of every email.)
 */
export function parseStoredIssue(content: unknown): { introHtml: string | null; sections: unknown[] | null; provenance: SectionProvenance[] } {
  if (Array.isArray(content)) return { introHtml: null, sections: content, provenance: collect(content) }
  if (typeof content !== "string") return { introHtml: null, sections: null, provenance: [] }
  const t = content.trim()
  if (t.startsWith("[")) {
    try {
      const parsed = JSON.parse(t)
      if (Array.isArray(parsed) && parsed.every((s) => s && typeof s === "object")) return { introHtml: null, sections: parsed, provenance: collect(parsed) }
    } catch { /* prose that starts with a bracket */ }
  }
  return { introHtml: t || null, sections: null, provenance: [] }
}

function provKey(p: SectionProvenance): string {
  return p.kind === "market_data" ? `m:${p.id}` : p.kind === "listing" ? `l:${p.listingId}` : `t:${p.topicId}`
}
function collect(sections: unknown[]): SectionProvenance[] {
  const out = new Map<string, SectionProvenance>()
  for (const s of sections) {
    const list = (s as AnySection)?.provenance
    if (!Array.isArray(list)) continue
    for (const p of list as SectionProvenance[]) if (p && typeof p === "object" && typeof p.kind === "string") out.set(provKey(p), p)
  }
  return [...out.values()]
}

/** The previous issue's modules (the frequency signal the planner penalises). WAVE 159 (ZN): extended to the brokerage
 *  edition — an issue with no agent reads the tenant's previous brokerage issue (agent_id is null) instead of nothing. */
export async function recentPlanModules(db: Db, a: { brokerageId: string; agentId: string | null }): Promise<string[]> {
  if (!a.brokerageId) return []
  try {
    let q = db.from("newsletter_campaigns").select("content").eq("brokerage_id", a.brokerageId)
    q = a.agentId ? q.eq("agent_id", a.agentId) : q.is("agent_id", null)
    const { data, error } = await q.order("created_at", { ascending: false }).limit(1)
    if (error) return []
    const issue = parseStoredIssue(((data ?? []) as Array<{ content: unknown }>)[0]?.content)
    return [...new Set((issue.sections ?? []).map((s) => (s as AnySection).plan_module).filter((m): m is string => typeof m === "string"))]
  } catch { return [] }
}

/** WAVE 159 (ZN): the author's previous issue as an INPUT to the next thesis — its thesis and how it was read
 *  (newsletter_campaigns.open_rate / click_rate). Its modules stay with recentPlanModules above (the frequency signal).
 *  Never throws; a refused read is "no prior issue", said in whyChosen. */
export async function priorIssueSignal(db: Db, a: { brokerageId: string; agentId: string | null }): Promise<{ thesisKey: string | null; openRate: number | null; clickRate: number | null }> {
  const none = { thesisKey: null, openRate: null, clickRate: null }
  if (!a.brokerageId) return none
  try {
    let q = db.from("newsletter_campaigns").select("content, open_rate, click_rate").eq("brokerage_id", a.brokerageId)
    q = a.agentId ? q.eq("agent_id", a.agentId) : q.is("agent_id", null)
    const { data, error } = await q.order("created_at", { ascending: false }).limit(1)
    if (error) return none
    const row = ((data ?? []) as Array<{ content: unknown; open_rate: unknown; click_rate: unknown }>)[0]
    if (!row) return none
    const rec = editorialFromStoredIssue(parseStoredIssue(row.content).sections)
    const num = (v: unknown) => (v == null || !Number.isFinite(Number(v)) ? null : Number(v))
    return { thesisKey: rec?.thesis.key ?? null, openRate: num(row.open_rate), clickRate: num(row.click_rate) }
  } catch { return none }
}

// ── Send-time verification ───────────────────────────────────────────────────────────────────────────────────────

type ProvenanceVerdict =
  | { ok: true; checked: number }
  | { ok: false; hold: boolean; reason: string; invalid: Array<{ kind: SectionProvenance["kind"]; id: string; reason: string }>; unverifiable: string[] }

/**
 * Re-checks every fact an issue states, against the live rows, before a send. INVALID (hold: the content must be revised
 * and re-approved): an event canceled / postponed / rescheduled / withdrawn / past, a listing that is not ACTIVE (sold,
 * pending, withdrawn, deleted, gone), a retired resource, a market row gone or older than 60 days. UNVERIFIABLE (a read
 * refused or threw) fails CLOSED too, as a plain deferral. Tenant-pinned. Never throws.
 */
export async function verifyIssueProvenance(db: Db, brokerageId: string, provenance: readonly SectionProvenance[], now: Date = new Date()): Promise<ProvenanceVerdict> {
  if (provenance.length === 0) return { ok: true, checked: 0 }
  const invalid: Array<{ kind: SectionProvenance["kind"]; id: string; reason: string }> = []
  const unverifiable: string[] = []
  const today = ymd(now)
  const ids = <K extends SectionProvenance["kind"]>(k: K) => provenance.filter((p): p is Extract<SectionProvenance, { kind: K }> => p.kind === k)
  const read = async (table: string, cols: string, list: string[], scope: "tenant" | "tenant_or_platform") => {
    try {
      let q = db.from(table).select(cols).in("id", list)
      q = scope === "tenant" ? q.eq("brokerage_id", brokerageId) : q.or(`brokerage_id.is.null,brokerage_id.eq.${brokerageId}`)
      const { data, error } = await q
      if (error) { unverifiable.push(`${table}: ${error.message ?? "refused"}`); return null }
      return new Map(((data ?? []) as Array<Record<string, any>>).map((r) => [String(r.id), r]))
    } catch (e) { unverifiable.push(`${table}: ${(e as Error)?.message ?? String(e)}`); return null }
  }

  const listings = ids("listing")
  if (listings.length) {
    const rows = await read("listings", "id, status, deleted_at", listings.map((p) => p.listingId), "tenant")
    if (rows) for (const p of listings) {
      const r = rows.get(p.listingId)
      const reason = !r ? "listing_gone" : r.deleted_at ? "listing_deleted" : r.status === "sold" ? "listing_sold" : r.status !== "active" ? `listing_not_active:${r.status}` : null
      if (reason) invalid.push({ kind: "listing", id: p.listingId, reason })
    }
  }
  const events = ids("local_event")
  const topics = ids("topic")
  if (events.length || topics.length) {
    const rows = await read("content_topic_bank", "id, status, raw_data", [...events.map((p) => p.topicId), ...topics.map((p) => p.topicId)], "tenant_or_platform")
    if (rows) {
      for (const p of events) {
        const r = rows.get(p.topicId)
        const le = r?.raw_data?.local_event as Record<string, any> | undefined
        const st = clean(le?.status).toLowerCase()
        const end = (p.eventEnd ?? p.eventStart).slice(0, 10)
        const reason = !r ? "event_gone"
          : r.status === "rejected" ? "event_retired"
          : st === "canceled" || st === "cancelled" ? "event_canceled"
          : st === "postponed" ? "event_postponed"
          : le?.rescheduled_to || (le?.corrected_at && st === "rescheduled") ? "event_rescheduled"
          : r.raw_data?.local_fact == null ? "event_fact_withdrawn"
          : end < today ? "event_expired"
          : null
        if (reason) invalid.push({ kind: "local_event", id: p.topicId, reason })
      }
      for (const p of topics) {
        const r = rows.get(p.topicId)
        const reason = !r ? "resource_gone" : r.status === "rejected" ? "resource_retired" : null
        if (reason) invalid.push({ kind: "topic", id: p.topicId, reason })
      }
    }
  }
  const markets = ids("market_data")
  if (markets.length) {
    const rows = await read("market_data", "id, data_date", markets.map((p) => p.id), "tenant")
    const floor = ymd(new Date(now.getTime() - MARKET_SEND_MAX_AGE_DAYS * DAY_MS))
    if (rows) for (const p of markets) {
      const r = rows.get(p.id)
      const reason = !r ? "market_fact_gone" : String(r.data_date ?? "") < floor ? "market_fact_stale" : null
      if (reason) invalid.push({ kind: "market_data", id: p.id, reason })
    }
  }
  if (invalid.length) return { ok: false, hold: true, reason: `provenance_invalid:${invalid.map((i) => `${i.reason}:${i.id}`).join("|")}`.slice(0, 300), invalid, unverifiable }
  if (unverifiable.length) return { ok: false, hold: false, reason: `provenance_unverifiable:${unverifiable.join("|")}`.slice(0, 300), invalid, unverifiable }
  return { ok: true, checked: provenance.length }
}

// ── WAVE 159 (ZN, Z07 / Z17): THE EDITORIAL REVIEW — the arbiter's 0–5 rubric ─────────────────────────────────────────
//
// Eight categories, each 0–5 with its notes. A CRITICAL failure in source fidelity, thematic coherence, legal compliance,
// accessibility or brand fit BLOCKS the issue: the writer does not keep the draft, and both senders hold the issue (deferred,
// back to review) before any recipient is mailed. Deterministic — no model grades its own copy. A figure written in WORDS ("six
// hundred fifty thousand", "two point one percent") is held to the digit rule through THE one worded-amount finder, and a
// personal name in the reader question, or in its answer, is a legal failure. Blind spots (published): a COUNT ("forty-two
// sales", in digits or words) is not a figure to this rule, only money and percentages are; a worded amount under one thousand
// is not policed; a bare name with no cue is not caught (personalName above); the originality score is a duplicate-and-cliché
// measure, not a judgement of insight.

export type RubricCategory = "source_fidelity" | "recipient_usefulness" | "thematic_coherence" | "originality" | "design_sophistication" | "legal_compliance" | "accessibility" | "brand_fit"
export const RUBRIC_CATEGORIES: readonly RubricCategory[] = ["source_fidelity", "recipient_usefulness", "thematic_coherence", "originality", "design_sophistication", "legal_compliance", "accessibility", "brand_fit"]
export interface EditorialReview {
  format: "newsletter_editorial_review_v1"
  stage: "draft" | "send"
  scores: Record<RubricCategory, { score: number; notes: string[] }>
  critical: Array<{ category: RubricCategory; reason: string }>
  blocked: boolean
  total: number
}
type ReviewSection = { section_type?: string | null; type?: string | null; title?: string | null; content?: string | null; plan_module?: unknown; target_personas?: string[] | null }

// Thousands groups are matched as groups, so the comma that ends a clause ("$615,000, up from…") is not part of the figure.
const FIGURE_RE = /\$\s?\d+(?:,\d{3})*(?:\.\d+)?(?:\s?(?:k|m|million|thousand)\b)?|[+-]?\d+(?:\.\d+)?\s?(?:%|percent\b|per cent\b)/gi
// Every digit run (with its $ and magnitude word) is set aside before the worded pass, because FIGURE_RE judged it; a decade
// written as digits ("the low 400s") stays, so the finder can read it as the band it is.
const DIGIT_RUN_RE = /\$?\s*\d[\d,]*(?:\.\d+)?(?:\s*(?:k|grand|thousand|m|mm|mil|million)\b)?(?!\d|['’]?s\b)/gi
const PCT_WORDS_RE = /\b((?:[A-Za-z-]+\s+){1,4})(?:percent|per cent)\b/gi
/** PURE — the money and percentages a passage writes in WORDS, read by writtenAmounts (never a second finder). A percentage is the
 *  last amount in the four words before "percent" ("two point one percent" is 2.1, read to its last written digit). Money is an
 *  amount of one thousand or more; a whole 1900–2100 with no "dollar" in the passage is a year. */
function wordedFigures(text: string): Array<{ said: string; values: Array<{ value: number; tolerance: number }>; percent: boolean }> {
  const words = text.replace(DIGIT_RUN_RE, " ")
  const out: Array<{ said: string; values: Array<{ value: number; tolerance: number }>; percent: boolean }> = []
  for (const m of words.matchAll(PCT_WORDS_RE)) { const v = writtenAmounts(m[1]).at(-1); if (v) out.push({ said: `words:${v.value}%`, values: [v], percent: true }) }
  const dollars = /dollar/i.test(words)
  for (const a of writtenAmounts(words.replace(PCT_WORDS_RE, " "))) {
    if (a.value < 1_000) continue
    if (Number.isInteger(a.value) && a.value >= 1900 && a.value <= 2100 && !dollars) continue
    out.push({ said: `words:${a.value}`, values: [a], percent: false })
  }
  return out
}
// WAVE 159 round QZ (lane QN, Z08): a COUNT is a figure ("42 homes sold", "forty-two new listings"), and so is a small amount
// written in WORDS ("five hundred dollars" — wordedFigures above judges words only from one thousand). A count is a number
// beside a market noun; counts under five read as ordinary speech ("carrying two homes for a while") and are not judged (a
// published blind spot), as is a count with no market noun after it.
const COUNT_NOUN = "(?:homes?|houses?|listings?|sales?|properties|property|condos?|townhomes?|buyers?|sellers?|offers?|units?|transactions?|closings?|showings?|households)"
const COUNT_LEAD = "(?:(?:new|active|more|fewer|additional|closed|pending|sold|listed|available)\\s+)?"
const NUM_WORD = "(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand)"
const NUM_PHRASE = `${NUM_WORD}(?:[\\s-]+(?:and[\\s-]+)?${NUM_WORD})*`
const COUNT_DIGIT_RE = new RegExp(`(?<![$\\d.,])\\b(\\d{1,3}(?:,\\d{3})+|\\d+)\\s+${COUNT_LEAD}${COUNT_NOUN}\\b`, "gi")
const COUNT_WORD_RE = new RegExp(`\\b(${NUM_PHRASE})\\s+${COUNT_LEAD}${COUNT_NOUN}\\b`, "gi")
const SMALL_MONEY_WORD_RE = new RegExp(`\\b(${NUM_PHRASE})\\s+dollars?\\b`, "gi")
/** PURE — the counts and the small worded amounts a passage states (each with the words a reviewer reads in the reason). */
function countedFigures(text: string): Array<{ value: number; said: string }> {
  const out: Array<{ value: number; said: string }> = []
  for (const m of text.matchAll(COUNT_DIGIT_RE)) { const v = Number(m[1].replace(/,/g, "")); if (Number.isFinite(v) && v >= 5) out.push({ value: v, said: m[0].trim() }) }
  for (const m of text.matchAll(COUNT_WORD_RE)) { const v = writtenAmounts(m[1])[0]?.value; if (typeof v === "number" && Number.isInteger(v) && v >= 5) out.push({ value: v, said: `${m[0].trim()} (${v})` }) }
  for (const m of text.matchAll(SMALL_MONEY_WORD_RE)) { const v = writtenAmounts(m[1])[0]?.value; if (typeof v === "number" && v > 0 && v < 1_000) out.push({ value: v, said: `words:${v}` }) }
  return out
}
const MAINTENANCE_RE = /\b(?:gutters?|furnace filters?|air filters?|hvac|smoke (?:alarms?|detectors?)|caulk(?:ing)?|lawn|mulch|pressure[- ]wash(?:ing)?|dryer vents?|winteriz(?:e|ing)|leaf blow|fallen leaves|water heater)\b/i
const CLICHE_RE = /\b(?:dream home|in today'?s market|don'?t hesitate|nestled|look no further|hot market|act now|perfect for|whether you'?re)\b/gi
const EXPLAIN_RE = /\b(?:because|which means|so that|that is why|this matters|in practice|for example|for instance|if you)\b/gi
const CTA_VERB_RE = /^(?:ask|book|reply|send|start|map|get|see|request|call|schedule|read|find|tell)\b/i
const plain = (h: unknown) => String(h ?? "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim()
const normFig = (f: string) => f.replace(/per\s?cent/gi, "%").replace(/\s+/g, "").replace(/^\+/, "").toLowerCase()
const relevantFor = (key: string, now: Date): readonly SectionModule[] => (THESES.find((d) => d.key === key) ?? APPROVED_EDUCATIONAL(now)).relevant

/** PURE — the editorial arbiter's rubric over an issue's sections and its editorial record. `stage: "send"` also requires
 *  the campaign tenant's brand frame (sender identity, business address, the tenant's own brand — never another tenant's). */
export function scoreEditorialIssue(a: {
  sections: readonly ReviewSection[]
  editorial: IssueEditorialRecord | null
  stage: "draft" | "send"
  tenantId: string
  frame?: NewsletterBrandFrame | null
  fairHousingFlags?: readonly string[]
  priorThesisKey?: string | null
  now?: Date
}): EditorialReview {
  const now = a.now ?? new Date()
  const ed = a.editorial
  const critical: EditorialReview["critical"] = []
  const crit = (category: RubricCategory, reason: string) => critical.push({ category, reason })
  const note: Record<RubricCategory, string[]> = Object.fromEntries(RUBRIC_CATEGORIES.map((c) => [c, [] as string[]])) as Record<RubricCategory, string[]>
  const parts = a.sections.map((s) => ({ s, type: normalizeSectionType(s.section_type ?? s.type), module: typeof s.plan_module === "string" ? (s.plan_module as SectionModule) : null, text: plain(s.content) }))

  // 1 · source fidelity — every figure printed is a figure the reading holds, in the module that holds it.
  const pulseVals = new Set((ed?.pulse?.figures ?? []).map((f) => normFig(f.value)))
  for (const r of parts) {
    const figs = r.text.match(FIGURE_RE) ?? []
    if (!figs.length) continue
    if (r.module === "market_education") {
      if (!ed?.pulse) { crit("source_fidelity", "market_section_without_reading"); continue }
      for (const f of figs) if (!pulseVals.has(normFig(f))) crit("source_fidelity", `figure_not_in_reading:${f.trim()}`)
    } else if (r.module === "active_listing") {
      for (const f of figs) if (normFig(f) !== normFig(ed?.spotlight?.price ?? "")) crit("source_fidelity", `figure_not_on_listing:${f.trim()}`)
    } else if (r.module !== "local_event" && r.module !== "local_news") {
      crit("source_fidelity", `unsourced_figure:${r.module ?? r.type}:${(figs[0] ?? "").trim()}`)
    }
  }
  // …and the same rule for a figure written in WORDS: in the market module it must be a figure the reading holds (to the
  // precision it was written to), in the spotlight the listing's price, and nowhere else at all.
  const pulseMoney = (ed?.pulse?.figures ?? []).filter((f) => !/%$/.test(f.value)).map((f) => Math.abs(f.raw))
  const pulsePct = (ed?.pulse?.figures ?? []).filter((f) => /%$/.test(f.value)).map((f) => Math.abs(f.raw))
  const listPrice = Number(String(ed?.spotlight?.price ?? "").replace(/[^0-9.]/g, "")) || null
  for (const r of parts) {
    if (r.module === "local_event" || r.module === "local_news") continue
    for (const w of wordedFigures(r.text)) {
      const pool = r.module === "market_education" ? (w.percent ? pulsePct : pulseMoney) : r.module === "active_listing" && !w.percent && listPrice ? [listPrice] : []
      if (w.values.some((v) => pool.some((x) => Math.abs(x - Math.abs(v.value)) <= v.tolerance))) continue
      crit("source_fidelity", r.module === "market_education" ? (ed?.pulse ? `figure_not_in_reading:${w.said}` : "market_section_without_reading") : r.module === "active_listing" ? `figure_not_on_listing:${w.said}` : `unsourced_figure:${r.module ?? r.type}:${w.said}`)
    }
  }
  // …and a COUNT or a small worded amount (wave 159 round QZ, QN — Z08): in the market module it must be a count the reading
  // holds; outside the modules that carry their own source (the listing, the event, the news item) it has none.
  const pulseCounts = (ed?.pulse?.figures ?? []).filter((f) => !/[%$]/.test(f.value)).map((f) => Math.abs(f.raw))
  for (const r of parts) {
    if (r.module === "local_event" || r.module === "local_news" || r.module === "active_listing") continue
    for (const c of countedFigures(r.text)) {
      if (r.module === "market_education") { if (ed?.pulse && !c.said.startsWith("words:") && pulseCounts.includes(c.value)) continue; crit("source_fidelity", ed?.pulse ? `figure_not_in_reading:${c.said}` : "market_section_without_reading"); continue }
      crit("source_fidelity", `unsourced_figure:${r.module ?? r.type}:${c.said}`)
    }
  }
  if (ed?.event && (!/^\d{4}-\d{2}-\d{2}$/.test(ed.event.date) || !clean(ed.event.place) || !/^https?:\/\//.test(ed.event.sourceUrl))) crit("source_fidelity", "event_card_unverified")
  if (ed?.pulse) note.source_fidelity.push(`market figures from ${ed.pulse.source}, as of ${ed.pulse.asOf}`)

  // 2 · recipient usefulness — a lead that explains (120–220 words), a specific next step.
  const leads = parts.filter((r) => r.module === "lead_feature" || (!r.module && r.type === "agent_intro"))
  const words = leads.map((r) => r.text.split(/\s+/).filter(Boolean).length)
  const minW = words.length ? Math.min(...words) : 0, maxW = words.length ? Math.max(...words) : 0
  let useful = !leads.length ? 0 : minW >= 120 && maxW <= 220 ? 3 : minW >= 90 && maxW <= 260 ? 2 : 1
  note.recipient_usefulness.push(leads.length ? `lead ${minW === maxW ? minW : `${minW}–${maxW}`} words (contract 120–220)` : "no lead story")
  if (leads.some((r) => (r.text.match(EXPLAIN_RE) ?? []).length >= 2)) useful++
  if (ed && CTA_VERB_RE.test(ed.thesis.cta.label) && ed.thesis.cta.outcome.split(/\s+/).length >= 4) useful++
  else note.recipient_usefulness.push("the next step is not a specific action with an outcome")

  // 3 · thematic coherence — one thesis, every module serving it, never a maintenance dump.
  let coherence = 5
  if (!ed) { crit("thematic_coherence", "no_thesis"); coherence = 0 }
  else {
    note.thematic_coherence.push(`thesis: ${ed.thesis.title}`)
    const relevant = relevantFor(ed.thesis.key, now)
    for (const r of parts) if (r.module && FACT_MODULES.includes(r.module) && !relevant.includes(r.module)) { crit("thematic_coherence", `off_thesis_module:${r.module}`); coherence = 1 }
  }
  if (!leads.length) { crit("thematic_coherence", "no_lead_story"); coherence = 0 }
  const sentences = parts.flatMap((r) => r.text.split(/(?<=[.!?])\s+/)).filter((x) => x.split(/\s+/).length >= 3)
  const maint = sentences.filter((x) => MAINTENANCE_RE.test(x)).length
  // A module whose prose is mostly home-care chores has replaced its subject with a seasonal tip list (the slot-filler
  // failure) even when the rest of a long issue dilutes the whole-issue share — judged per module as well as overall.
  const dumpedModule = parts.map((r) => {
    const ss = r.text.split(/(?<=[.!?])\s+/).filter((x) => x.split(/\s+/).length >= 3)
    const m = ss.filter((x) => MAINTENANCE_RE.test(x)).length
    return { at: r.module ?? r.type, m, n: ss.length }
  }).find((x) => x.m >= 2 && x.m / x.n > 0.5)
  if (dumpedModule) { crit("thematic_coherence", `maintenance_dump:${dumpedModule.at}:${dumpedModule.m}/${dumpedModule.n}`); coherence = 0 }
  else if (sentences.length && maint / sentences.length > 0.25) { crit("thematic_coherence", `maintenance_dump:${maint}/${sentences.length}`); coherence = 0 }
  else if (maint) { coherence = Math.min(coherence, 4); note.thematic_coherence.push(`${maint} home-care line(s) — allowed as an aside, never the issue`) }

  // 4 · originality — repeated sentences, stock phrases, a repeated thesis.
  const seen = new Map<string, number>()
  for (const x of sentences) { const k = x.toLowerCase().replace(/[^a-z0-9 ]/g, ""); seen.set(k, (seen.get(k) ?? 0) + 1) }
  const dups = [...seen.values()].filter((n) => n > 1).length
  const cliches = parts.reduce((n, r) => n + (r.text.match(CLICHE_RE) ?? []).length, 0)
  let original = 5 - Math.min(2, dups) - Math.min(2, cliches)
  if (ed && a.priorThesisKey && a.priorThesisKey === ed.thesis.key) { original--; note.originality.push("same thesis as the last issue") }
  if (dups) note.originality.push(`${dups} repeated sentence(s)`)
  if (cliches) note.originality.push(`${cliches} stock phrase(s)`)

  // 5 · design sophistication — the layout's modules are present and there is ONE next step.
  const universalCtas = parts.filter((r) => r.type === "cta" && !(r.s.target_personas ?? []).length).length
  // The market rung earns its point by a sourced band, or by being OMITTED cleanly — no market section printed without a reading
  // (wave 159 round QZ, QN: a held module is no longer drawn for the reader, so a band in its place earns nothing).
  const marketClean = !!ed?.pulse || !parts.some((r) => r.module === "market_education" || r.type === "market_update")
  const design = (leads.length ? 1 : 0) + (marketClean ? 1 : 0) + (ed?.event || ed?.spotlight ? 1 : 0) + (ed?.qa ? 1 : 0) + (universalCtas === 1 ? 1 : 0)
  if (universalCtas > 1) note.design_sophistication.push(`${universalCtas} competing next steps`)

  // 6 · legal compliance — fair housing, the listing's representation, no identifiable consumer, the sender's identity.
  for (const f of a.fairHousingFlags ?? []) crit("legal_compliance", `fair_housing:${f}`)
  if (parts.some((r) => r.module === "active_listing") && !(ed?.spotlight?.representation && ed.spotlight.price)) crit("legal_compliance", "listing_without_representation")
  if (ed?.qa && identifiableDetail(ed.qa.question)) crit("legal_compliance", `identifiable_detail:${identifiableDetail(ed.qa.question)}`)
  // The ANSWER is read too: a name (or a handle, an address, a long quote) that reaches the community module's prose identifies the
  // person whatever the question said. Phone and email are left to the question: the agent's own contact lines are not a consumer's.
  for (const r of parts) if (r.module === "community_value") {
    const kind = identifiableDetail(r.text)
    if (kind && kind !== "phone" && kind !== "email") crit("legal_compliance", `identifiable_detail_in_answer:${kind}`)
  }
  let legal = 5
  if (a.stage === "send") {
    if (!a.frame) crit("legal_compliance", "no_sender_identity")
    else {
      if (!clean(a.frame.postalAddress)) crit("legal_compliance", "no_business_address")
      if (ed?.edition === "agent" && !clean(a.frame.agentName)) crit("legal_compliance", "no_agent_identity")
      if (!clean(a.frame.licenseLine) && !clean(a.frame.brokerageLicenseLine)) { legal = 4; note.legal_compliance.push("no license line on file") }
    }
    note.legal_compliance.push("unsubscribe, postal address and the advertisement label are appended and enforced at dispatch (marketing footer gate)")
  }

  // 7 · accessibility — alt text, masthead contrast, link text that says where it goes.
  let access = 5
  if (ed?.spotlight?.photo && !clean(ed.spotlight.photo.alt)) crit("accessibility", "image_without_alt")
  const pal = mastheadPalette(a.frame?.primaryColor ?? null)
  if (pal.contrast < 4.5) crit("accessibility", `masthead_contrast:${pal.contrast.toFixed(2)}`)
  note.accessibility.push(`masthead contrast ${pal.contrast.toFixed(1)}:1`)
  if (ed && /^(?:click here|here|more)$/i.test(ed.thesis.cta.label.trim())) { access--; note.accessibility.push("the link text does not say where it goes") }

  // 8 · brand fit — the CAMPAIGN tenant's brand, never another tenant's, never a platform token.
  let brand = 3
  if (a.frame) {
    if (a.frame.tenantId !== a.tenantId) crit("brand_fit", "cross_tenant_brand")
    if (!clean(a.frame.brandName)) crit("brand_fit", "no_brand_name")
    brand = 3 + (a.frame.primaryColor ? 1 : 0) + (a.frame.logoUrl ? 1 : 0)
    if (!a.frame.primaryColor) note.brand_fit.push("no brand colour recorded — the neutral masthead is used")
  } else if (a.stage === "send") crit("brand_fit", "no_brand_frame")
  else note.brand_fit.push("the brand frame is applied at send")

  const zeroIf = (c: RubricCategory, v: number) => (critical.some((x) => x.category === c) ? 0 : Math.max(0, Math.min(5, v)))
  const scores = {
    source_fidelity: { score: zeroIf("source_fidelity", 5), notes: note.source_fidelity },
    recipient_usefulness: { score: zeroIf("recipient_usefulness", useful), notes: note.recipient_usefulness },
    thematic_coherence: { score: zeroIf("thematic_coherence", coherence), notes: note.thematic_coherence },
    originality: { score: zeroIf("originality", Math.max(1, original)), notes: note.originality },
    design_sophistication: { score: zeroIf("design_sophistication", design), notes: note.design_sophistication },
    legal_compliance: { score: zeroIf("legal_compliance", legal), notes: note.legal_compliance },
    accessibility: { score: zeroIf("accessibility", access), notes: note.accessibility },
    brand_fit: { score: zeroIf("brand_fit", brand), notes: note.brand_fit },
  } satisfies EditorialReview["scores"]
  return { format: "newsletter_editorial_review_v1", stage: a.stage, scores, critical, blocked: critical.length > 0, total: RUBRIC_CATEGORIES.reduce((n, c) => n + scores[c].score, 0) }
}

/** PURE — a review's critical reasons as one defer reason (≤ 300 chars, machine words — shown to staff as the reason code). */
export function editorialBlockReason(r: EditorialReview): string {
  return `editorial_review:${r.critical.map((c) => `${c.category}:${c.reason}`).join("|")}`.slice(0, 300)
}

// ── The optional QR's destination (the code is minted by THE ONE minter, never here) ─────────────────────────────

/** PURE — a REAL public page or null: the planned listing's public page, else the agent's public profile. */
function newsletterQrDestination(provenance: readonly SectionProvenance[], agentPublicSlug: string | null, origin: string): { url: string; type: "listing_detail" | "landing_page"; listingId: string | null } | null {
  const o = origin.replace(/\/$/, "")
  const listing = provenance.find((p): p is Extract<SectionProvenance, { kind: "listing" }> => p.kind === "listing")
  if (listing) return { url: `${o}/listings/${encodeURIComponent(listing.listingId)}`, type: "listing_detail", listingId: listing.listingId }
  const slug = clean(agentPublicSlug)
  if (slug) return { url: `${o}/p/${encodeURIComponent(slug)}`, type: "landing_page", listingId: null }
  return null
}

type SlotResolver = (args: Record<string, unknown>, client?: unknown) => Promise<{ status: string; scanUrl?: string; qrCodeDataUrl?: string | null; reason?: string }>

/**
 * The newsletter's ONE email QR slot (155E carry-in): resolved ONCE per campaign, before the recipient loop. The email form
 * is a clickable TRACKED link (lib/kernel/newsletter/assemble.ts newsletterQrBlock). No real destination, a tenant who
 * chose none, a held / cross-tenant code → no block (the issue still sends). Never throws.
 */
export async function resolveNewsletterEmailQr(db: Db, c: { id: string; brokerage_id: string; agent_id: string | null; created_by: string | null; marketing_campaign_id: string | null }, provenance: readonly SectionProvenance[], deps: { resolve?: SlotResolver; origin?: string } = {}): Promise<{ qr: { form: "email"; scanUrl: string } | null; status: string }> {
  try {
    let slug: string | null = null
    if (c.agent_id) {
      const { data, error } = await db.from("agents").select("public_slug").eq("id", c.agent_id).eq("brokerage_id", c.brokerage_id).limit(1)
      if (!error) slug = ((data ?? []) as Array<{ public_slug: string | null }>)[0]?.public_slug ?? null
    }
    const tracked = deps.resolve && deps.origin ? null : await import("@/lib/marketing/tracked-qr")
    const origin = deps.origin ?? tracked!.normalizeOrigin()
    const dest = newsletterQrDestination(provenance, slug, origin)
    if (!dest) return { qr: null, status: "no_public_destination" }
    const resolve: SlotResolver = deps.resolve ?? (tracked!.resolveArtifactQrSlot as unknown as SlotResolver)
    const r = await resolve({
      brokerageId: c.brokerage_id, sourceTable: "newsletter_campaigns", sourceId: c.id, slot: "email_link",
      destinationUrl: dest.url, destinationType: dest.type, purpose: dest.listingId ? "listing" : "general",
      creatorUserId: c.created_by ?? null, marketingCampaignId: c.marketing_campaign_id ?? null, listingId: dest.listingId, origin,
    }, db)
    return r.status === "placed" && r.scanUrl ? { qr: { form: "email", scanUrl: r.scanUrl }, status: "placed" } : { qr: null, status: `${r.status}${r.reason ? `:${r.reason}` : ""}` }
  } catch (e) {
    return { qr: null, status: `error:${(e as Error)?.message ?? String(e)}` }
  }
}
