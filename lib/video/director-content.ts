// lib/video/director-content.ts
// ─────────────────────────────────────────────────────────────────────────────
// WHAT THE DIRECTOR IS ACTUALLY DIRECTING.
//
// commissionVideo picked a composition, minted a QR, drafted and gated a hook,
// sourced B-roll, consulted the format-learning layer — and then staged a prop
// payload that contained the QR, the music mood, the b-roll and the bookends
// and NOT ONE FACT ABOUT THE SUBJECT. Remotion merges input props over each
// composition's Studio defaults, so the missing half did not render blank: an
// equity report rendered $600,000 against $500,000 paid, a listing reel rendered
// 123 Main Street at $625,000, a testimonial rendered a five-star review from a
// client who does not exist.
//
// The callers were not the problem. equity-trigger already hands over a
// RentCast-backed valuation and the closed transaction's basis price;
// video-plays already hands over a real agent_reviews row. The Director read
// those facts ONLY to feed the hook copy's fact list, and dropped them.
//
// THIS MODULE IS THE MISSING HALF: situation + composition → the content props
// that composition states as fact, resolved from the live tables
// (listings / open_houses / market_data / neighborhood_reports / agent_reviews)
// or from facts the caller already established.
//
// ── THE RULE IT FOLLOWS ─────────────────────────────────────────────────────
// It NEVER invents. Every value here traces to a row or to a caller-supplied
// fact. When a fact is not available the prop is simply omitted, and
// lib/remotion/content-contract.ts refuses the commission with the prop names
// in the reason. A refused commission is a manager telling a human "I could not
// establish these numbers"; a fabricated one is the OS lying on their behalf.
//
// The pure builders are exported separately from the reads so the simulator can
// prove the mapping without a database.

import type { SituationKind, VideoSituation } from "./video-director"
// PURE imports only — this module is exercised by the simulator without a DB.
import { companionCard, seoHintFromNarration, VIDEO_COVER_THUMB } from "@/lib/geo/video-landing"
import { describeMissingContent } from "@/lib/remotion/content-contract"
import { daysBetween as dateDaysBetween } from "@/lib/format/dates"
import { hookWordBudget, SHORT_FORM_HOOK_MAX_SECONDS } from "@/lib/video/script-structure"

type AnyClient = any

export interface DirectorIdentity {
  agentName: string
  agentPhone: string
  agentPhotoUrl: string | null
  brokerageName: string
  primaryColor: string
  accentColor: string
  logoUrl: string | null
  fontFamily?: string | null
}

/** The brand block every composition takes, from the resolved identity. */
export function brandBlock(id: DirectorIdentity): Record<string, unknown> {
  return {
    primaryColor: id.primaryColor,
    accentColor: id.accentColor,
    brokerageName: id.brokerageName,
    showEhoMark: true,
    ...(id.agentName ? { agentName: id.agentName } : {}),
    ...(id.agentPhone ? { agentPhone: id.agentPhone } : {}),
    ...(id.agentPhotoUrl ? { agentPhotoUrl: id.agentPhotoUrl } : {}),
    ...(id.logoUrl ? { logoUrl: id.logoUrl } : {}),
    ...(id.fontFamily ? { fontFamily: id.fontFamily } : {}),
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// THE COMPANION SHARE CARD — the Director's half of the thumbnail contract.
//
// Every moving composition the Director commissions declares a
// thumbnail_composition_id (VideoCoverThumb), so render-composition renders a
// still beside the video and writes it to thumbnail_url — the og:image and the
// player poster on /v/[slug]. The Director staged NO thumbnail_props, so that
// still was completed from VideoCoverThumb's Studio fixture: "Just Listed — 123
// Main Street", "$625K · 3 bd · 2 ba · Brickell, FL", "Your Agent". The same
// defect this whole module exists to close, one composition further down the
// pipe. (The render backstop now SKIPS such a card rather than publishing it —
// app/api/internal/remotion/render-composition/route.ts — which is why the
// Director must supply one for its reels to have a share image at all.)
//
// THE RULE IS THE MODULE'S RULE: nothing here is authored. The title and
// subtitle are the SAME resolved facts the video puts on screen, re-read out of
// the props that were already established from live rows; the seoHint is cut
// VERBATIM from the hook that already passed the compliance gate
// (draftAndGateHook → evaluateOutbound). A composition whose facts do not yield
// an honest title gets NO card, and the video ships without a share image.
// ─────────────────────────────────────────────────────────────────────────────

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "")

/** kind + the two lines, per composition, read out of props this module built.
 *  A composition absent from this table gets no card (see the two rulings
 *  below it) — the safe direction, because the alternative is a card completed
 *  from the fixture. */
const SHARE_CARD_COPY: Record<
  string,
  { kind: string; eyebrow: string; title: (p: Record<string, unknown>) => string; subtitle: (p: Record<string, unknown>) => string }
> = {
  JustListedReel:           { kind: "listing", eyebrow: "JUST LISTED", title: (p) => str(p.address), subtitle: (p) => str(p.cityState) },
  JustListedReelSquare:     { kind: "listing", eyebrow: "JUST LISTED", title: (p) => str(p.address), subtitle: (p) => str(p.cityState) },
  JustListedReelHorizontal: { kind: "listing", eyebrow: "JUST LISTED", title: (p) => str(p.address), subtitle: (p) => str(p.cityState) },
  PhotoWalkthroughReel:     { kind: "listing", eyebrow: "STEP INSIDE",  title: (p) => str(p.address), subtitle: (p) => str(p.cityState) },
  JustSoldReelSquare:       { kind: "listing", eyebrow: "JUST SOLD",    title: (p) => str(p.address), subtitle: (p) => str(p.cityState) },
  ComingSoonReel:           { kind: "coming_soon", eyebrow: "COMING SOON", title: (p) => str(p.address), subtitle: (p) => str(p.whenString) || str(p.cityState) },
  OpenHouseAnnounceReel:    { kind: "open_house", eyebrow: "OPEN HOUSE", title: (p) => str(p.address), subtitle: (p) => [str(p.dateLabel), str(p.timeLabel)].filter(Boolean).join(" · ") },
  MarketUpdateReel:         { kind: "market_update", eyebrow: "MARKET UPDATE", title: (p) => str(p.areaName), subtitle: (p) => str(p.period) },
  NeighborhoodSpotlightReel:{ kind: "neighborhood", eyebrow: "NEIGHBORHOOD", title: (p) => str(p.neighborhood), subtitle: (p) => str(p.tagline) },
  TestimonialReel:          { kind: "testimonial", eyebrow: "CLIENT REVIEW", title: (p) => str(p.clientName), subtitle: (p) => str(p.clientRole) || str(p.closingLabel) },
  AgentTalkingHeadReel:     { kind: "agent_avatar", eyebrow: "FROM YOUR AGENT", title: (p) => str(p.agentName), subtitle: (p) => str(p.caption) || str(p.hook) },
  AgentExplainerReel:       { kind: "explainer", eyebrow: "EXPLAINER", title: (p) => str(p.title), subtitle: (p) => str(p.eyebrow) },
  TeammateExplainerReel:    { kind: "explainer", eyebrow: "EXPLAINER", title: (p) => str(p.title), subtitle: (p) => str(p.eyebrow) },
  ExplainerAnimReel:        { kind: "explainer", eyebrow: "EXPLAINER", title: (p) => str(p.title), subtitle: (p) => str(p.caption) },
}

/**
 * TWO COMPOSITIONS ARE DELIBERATELY ABSENT FROM THE TABLE, and the reason is
 * CLAUDE.md §5, not a gap:
 *
 *   · EquityReportReel — the card would summarise ONE past client's equity
 *     position in the home they live in. A share card is a public artefact
 *     (og:image, player poster, the text an AI search engine quotes); a
 *     person's financial position is not something the OS publishes on their
 *     behalf, however true it is. The reel still ships; it ships without a
 *     share image.
 *   · CMAReel and the presentation slides — the Director marks these
 *     `audience_type: 'in_house'` and the caller passes that through, so the
 *     audience arm below refuses them before this table is consulted. A CMA's
 *     card would carry a seller's valuation, which the composition itself
 *     already refuses to show a customer (lib/charts/cma-reel-data.ts prices
 *     the customer cut off the market median, never the subject).
 */
export function directorShareCard(
  compositionId: string,
  props: Record<string, unknown>,
  opts: { hookLine: string; audienceType: "customer_facing" | "in_house" },
): { card: Record<string, unknown> | null; skipReason: string | null } {
  // An internal-audience reel is shown BY the agent, not broadcast. Its
  // companion still would be published as a public summary of an in-house
  // analysis, so there is none.
  if (opts.audienceType === "in_house") {
    return { card: null, skipReason: `${compositionId}: in-house audience — no public share card is produced for an in-house reel` }
  }
  const copy = SHARE_CARD_COPY[compositionId]
  if (!copy) {
    return { card: null, skipReason: `${compositionId}: no share-card copy is declared for this composition (see the ruling in lib/video/director-content.ts)` }
  }
  const brand = (props.brand && typeof props.brand === "object") ? props.brand as Record<string, unknown> : null
  // `agentName` falls back to the BROKERAGE name, never to VideoCoverThumb's own
  // sample "Your Agent": that string is the fixture, and staging it by hand
  // would satisfy isSupplied while meaning exactly what the contract refuses.
  const agentName = str(props.agentName) || str(brand?.brokerageName)
  const images: unknown[] = Array.isArray(props.imageUrls) ? props.imageUrls : []
  const firstImage: unknown = images.length > 0 ? images[0] : null
  const hero: string | null = str(firstImage) || str(props.heroImageUrl) || null

  const card: Record<string, unknown> = {
    kind:     copy.kind,
    title:    copy.title(props),
    subtitle: copy.subtitle(props),
    eyebrow:  copy.eyebrow,
    agentName,
    ...(props.agentPhotoUrl ? { agentPhotoUrl: props.agentPhotoUrl } : {}),
    ...(hero ? { heroImageUrl: hero } : {}),
    ...(brand ? { brand } : {}),
    // The hook is the ONE line on this commission that has been through
    // evaluateOutbound (and, on a violation, the one redraft) — see
    // draftAndGateHook in lib/video/video-director.ts. Cutting the hint from it
    // means the public summary cannot say anything the gate did not see.
    seoHint:  seoHintFromNarration(opts.hookLine),
  }
  const decision = companionCard(VIDEO_COVER_THUMB, card)
  if (!decision.card) {
    return { card: null, skipReason: `${compositionId}: ${describeMissingContent(VIDEO_COVER_THUMB, decision.missing)}` }
  }
  return { card: decision.card, skipReason: null }
}

// ─────────────────────────────────────────────────────────────────────────────
// PURE BUILDERS — row shape in, composition props out. No I/O.
// ─────────────────────────────────────────────────────────────────────────────

export interface ListingRow {
  address?: string | null
  city?: string | null
  state?: string | null
  list_price?: number | null
  sold_price?: number | null
  bedrooms?: number | null
  bathrooms?: number | null
  sqft?: number | null
  property_type?: string | null
  public_remarks?: string | null
  photos?: unknown
  primary_photo_url?: string | null
  listing_date?: string | null
  sold_date?: string | null
  go_live_date?: string | null
  lifecycle_stage?: string | null
}

export function money(n: number | null | undefined): string | null {
  if (typeof n !== "number" || !Number.isFinite(n) || n <= 0) return null
  return `$${Math.round(n).toLocaleString("en-US")}`
}

// internal helper — called in-file by the prop builders behind resolveDirectorContentProps
function cityStateOf(l: ListingRow): string | null {
  const s = [l.city, l.state].filter((v) => typeof v === "string" && v.trim()).join(", ")
  return s || null
}

// internal helper — called in-file by the prop builders behind resolveDirectorContentProps
function photoUrlsOf(l: ListingRow, max = 6): string[] {
  const list = Array.isArray(l.photos) ? (l.photos as unknown[]) : []
  const urls = [
    l.primary_photo_url,
    ...list.map((p) => (typeof p === "string" ? p : (p as { url?: string } | null)?.url)),
  ].filter((u): u is string => typeof u === "string" && u.startsWith("http"))
  return Array.from(new Set(urls)).slice(0, max)
}

// TOMBSTONE (§1.1, 2026-09-08): the day-diff arithmetic lived here; survivor
// lib/format/dates.ts:daysBetween. The null-on-missing/bad-input/negative
// guard is this caller's own honesty policy (never show a fabricated or
// backwards date-diff on a video), not shared date math, so it stays as a
// thin wrapper around the survivor.
/** Whole days between two dates; null when either is unusable. */
export function daysBetween(fromIso: string | null | undefined, toIso: string): number | null {
  if (!fromIso) return null
  const a = Date.parse(fromIso), b = Date.parse(toIso)
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null
  const d = dateDaysBetween(a, b, { round: "floor" })
  return d >= 0 ? d : null
}

/**
 * The JustListed family (also serves price_drop and photo_walkthrough).
 *
 * Omits any prop the row cannot establish, so an incomplete listing is REFUSED
 * by the contract naming the exact missing fields — never padded to look
 * complete. bedrooms/bathrooms/sqft are strings because that is the prop shape
 * the compositions render.
 */
export function listingReelProps(l: ListingRow, hook: string): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  if (hook.trim()) out.hook = hook.trim()
  if (l.address?.trim()) out.address = l.address.trim()
  const cs = cityStateOf(l); if (cs) out.cityState = cs
  const price = money(l.list_price); if (price) out.price = price
  if (l.bedrooms != null) out.bedrooms = String(l.bedrooms)
  if (l.bathrooms != null) out.bathrooms = String(l.bathrooms)
  if (l.sqft != null && Number(l.sqft) > 0) out.sqft = Number(l.sqft).toLocaleString("en-US")
  const photos = photoUrlsOf(l); if (photos.length) out.imageUrls = photos
  // SOUND-OFF CAPTIONS FALLBACK (wave 61 caption-consolidation audit): this
  // resolver has no ElevenLabs alignment to build real captionsCues from (that
  // is built at render time by the promo-composition/render-just-listed path,
  // from real TTS alignment — see lib/video/caption-plan.ts buildCaptionPlan).
  // Never invents new copy (this module's own rule, header above): the gated
  // hook line is the one sentence already established for this commission, so
  // it is the honest fallback script CaptionLayer estimates timing from.
  if (out.hook) out.captionScript = out.hook
  return out
}

/** JustSoldReelSquare — the agent's public track record, so every number is the row's. */
export function justSoldProps(l: ListingRow, nowIso: string): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  if (l.address?.trim()) out.address = l.address.trim()
  const cs = cityStateOf(l); if (cs) out.cityState = cs
  const sold = money(l.sold_price); if (sold) out.soldPrice = sold
  const list = money(l.list_price); if (list) out.listPrice = list
  // Days on market from the row's own dates — listed → sold, or listed → today
  // when the sold date is missing. Never estimated.
  const dom = daysBetween(l.listing_date ?? l.go_live_date, l.sold_date ?? nowIso)
  if (dom != null) out.daysOnMarket = dom
  const photos = photoUrlsOf(l); if (photos.length) out.imageUrls = photos
  return out
}

/** ComingSoonReel — a teaser and a date the viewer plans around. */
export function comingSoonProps(l: ListingRow, id: DirectorIdentity): Record<string, unknown> {
  const out: Record<string, unknown> = { agentName: id.agentName }
  if (l.address?.trim()) out.address = l.address.trim()
  const cs = cityStateOf(l); if (cs) out.cityState = cs
  // The teaser is the listing's own beds + first real remark — never invented.
  const bits: string[] = []
  if (l.bedrooms != null) bits.push(`${l.bedrooms} BD`)
  if (l.bathrooms != null) bits.push(`${l.bathrooms} BA`)
  const remark = String(l.public_remarks ?? "").split(/[.\n]/).map((s) => s.trim())
    .find((s) => s.length > 8 && s.length < 60)
  if (remark) bits.push(remark)
  if (bits.length) out.teaser = bits.join(" · ")
  const when = l.go_live_date ?? l.listing_date
  if (when) {
    const d = new Date(when)
    if (!Number.isNaN(d.getTime())) {
      out.whenString = d.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" })
    }
  }
  const photos = photoUrlsOf(l, 1); if (photos[0]) out.heroImageUrl = photos[0]
  // SOUND-OFF CAPTIONS FALLBACK (wave 61) — the teaser IS the one sentence this
  // builder already assembled from the listing's own facts; falls back to the
  // agent's display name only when even that could not be built, so a caption
  // is never fabricated from nothing.
  out.captionScript = typeof out.teaser === "string" ? out.teaser : id.agentName
  return out
}

export interface OpenHouseRow {
  property_address?: string | null
  description?: string | null
  event_date?: string | null
  start_time?: string | null
  end_time?: string | null
}

/**
 * OpenHouseAnnounceReel.
 *
 * The single worst composition in the library to render from defaults: the
 * sample props announce Saturday 12–2 at 185 Berry Street, so a defaulted reel
 * sends buyers to a house on a day nobody will be there. Date and time come
 * from the open_houses row or the reel does not render.
 */
export function openHouseProps(
  oh: OpenHouseRow, l: ListingRow | null, id: DirectorIdentity,
): Record<string, unknown> {
  const out: Record<string, unknown> = { agentName: id.agentName }
  if (id.agentPhone.trim()) out.agentPhone = id.agentPhone.trim()
  const address = (oh.property_address ?? l?.address ?? "").trim()
  if (address) out.address = address
  const cs = l ? cityStateOf(l) : null; if (cs) out.cityState = cs
  if (oh.event_date) {
    const d = new Date(oh.event_date)
    if (!Number.isNaN(d.getTime())) {
      out.dateLabel = d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" })
    }
  }
  const t = formatTimeWindow(oh.start_time, oh.end_time)
  if (t) out.timeLabel = t
  const body = (oh.description ?? l?.public_remarks ?? "").trim()
  if (body) out.bodyLine = body.split(/[.\n]/)[0].trim().slice(0, 120)
  if (l) { const photos = photoUrlsOf(l); if (photos.length) out.imageUrls = photos }
  // SOUND-OFF CAPTIONS FALLBACK (wave 61) — bodyLine is the same on-screen
  // sentence this builder already cut from the row's own description/remarks;
  // falls back to the date+time headline (also real) when there is no body line.
  out.captionScript = typeof out.bodyLine === "string"
    ? out.bodyLine
    : [out.dateLabel, out.timeLabel].filter((v): v is string => typeof v === "string").join(" · ") || id.agentName
  return out
}

/** "12:00 - 2:00 PM" from two HH:MM[:SS] strings; null when either is missing. */
export function formatTimeWindow(start?: string | null, end?: string | null): string | null {
  const f = (t?: string | null): string | null => {
    if (!t) return null
    const m = /^(\d{1,2}):(\d{2})/.exec(t)
    if (!m) return null
    const h = Number(m[1]), mm = m[2]
    if (!Number.isFinite(h) || h > 23) return null
    const ampm = h >= 12 ? "PM" : "AM"
    const h12 = h % 12 === 0 ? 12 : h % 12
    return `${h12}:${mm} ${ampm}`
  }
  const a = f(start), b = f(end)
  if (!a || !b) return null
  // One meridiem when both sides share it — "12:00 - 2:00 PM".
  const sameHalf = a.slice(-2) === b.slice(-2)
  return sameHalf ? `${a.slice(0, -3)} - ${b}` : `${a} - ${b}`
}

export interface MarketDataRow {
  market_area?: string | null
  city?: string | null
  data_date?: string | null
  median_sale_price?: number | null
  avg_days_on_market?: number | null
  active_listings?: number | null
  price_trend_pct_30d?: number | null
  dom_trend?: string | null
}

/**
 * MarketUpdateReel — three stat cards, each EARNED from market_data.
 *
 * A card only appears when its column has a value, so a thin snapshot produces
 * a shorter honest reel rather than three cards where two are the sample's.
 * `direction` is the composition's colour semantics: for a seller a rising
 * median is good, falling days-on-market is good, rising inventory is not.
 */
export function marketUpdateProps(md: MarketDataRow, id: DirectorIdentity): Record<string, unknown> {
  const stats: Array<Record<string, unknown>> = []
  if (md.median_sale_price != null && md.median_sale_price > 0) {
    const pct = md.price_trend_pct_30d
    stats.push({
      value: compactMoney(md.median_sale_price),
      label: "MEDIAN SALE PRICE",
      delta: pct != null ? `${pct >= 0 ? "+" : ""}${pct.toFixed(1)}% MoM` : null,
      direction: pct == null ? "flat" : pct >= 0 ? "up_good" : "down_bad",
    })
  }
  if (md.avg_days_on_market != null && md.avg_days_on_market > 0) {
    // dom_trend is the enum decreasing|stable|increasing — not a human delta
    // line. (Sourced from market_insights.dom_trend, the only spelling of this
    // fact anything writes; see readMarketData.) Passing it through verbatim would print
    // the word "decreasing" where the card shows "-3 days vs Sept", and would
    // also have hardcoded the arrow: for a seller, days-on-market FALLING is
    // good news and RISING is not, and the column already says which.
    const d = DOM_TREND[String(md.dom_trend ?? "")] ?? null
    stats.push({
      value: `${Math.round(md.avg_days_on_market)} days`,
      label: "AVG DAYS ON MARKET",
      delta: d?.delta ?? null,
      direction: d?.direction ?? "flat",
    })
  }
  if (md.active_listings != null && md.active_listings > 0) {
    stats.push({ value: String(md.active_listings), label: "ACTIVE LISTINGS", delta: null, direction: "up_bad" })
  }

  // SOUND-OFF CAPTIONS FALLBACK (wave 62) — this is a pure data reel with no
  // narration sentence anywhere in its facts; the honest text is the exact
  // value+label already printed on each stat card below (same "assemble
  // already-established on-screen strings, never invent prose" rule
  // OpenHouseAnnounceReel's dateLabel/timeLabel join already follows).
  const captionScript = stats.length ? stats.map((s) => `${s.value} ${s.label}`).join(" · ") : null

  const out: Record<string, unknown> = { agentName: id.agentName }
  if (id.agentPhone.trim()) out.agentPhone = id.agentPhone.trim()
  const area = (md.market_area ?? md.city ?? "").trim()
  if (area) out.areaName = area
  if (md.data_date) {
    const d = new Date(md.data_date)
    if (!Number.isNaN(d.getTime())) out.period = d.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" })
  }
  if (stats.length) out.stats = stats
  if (captionScript) out.captionScript = captionScript
  return out
}

/**
 * market_insights.dom_trend's live vocabulary, mapped to what the card shows.
 *
 * The generator's schema (lib/intelligence/market-insight-generator.ts:76) and
 * the CHECK on the twin market_data column agree: decreasing|stable|increasing.
 * Read from the live schema rather than assumed: the first cut of this file put the raw column
 * value into the card's delta line, which would have rendered the literal word
 * "decreasing" in the slot the composition reserves for "-3 days vs Sept".
 */
const DOM_TREND: Record<string, { delta: string; direction: string }> = {
  decreasing: { delta: "selling faster", direction: "down_good" },
  increasing: { delta: "sitting longer", direction: "up_bad" },
  stable:     { delta: "holding steady", direction: "flat" },
}

export function compactMoney(n: number): string {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `$${Math.round(n / 1000)}K`
  return `$${Math.round(n)}`
}

export interface NeighborhoodRow {
  neighborhood_name?: string | null
  city?: string | null
  median_home_price?: number | null
  walk_score?: number | null
  avg_days_on_market?: number | null
  ai_summary?: string | null
}

/** NeighborhoodSpotlightReel — highlights earned from neighborhood_reports. */
export function neighborhoodProps(n: NeighborhoodRow, id: DirectorIdentity): Record<string, unknown> {
  const highlights: Array<{ label: string; value: string }> = []
  if (n.median_home_price != null && n.median_home_price > 0) {
    highlights.push({ label: "MEDIAN PRICE", value: compactMoney(n.median_home_price) })
  }
  if (n.walk_score != null && n.walk_score > 0) highlights.push({ label: "WALK SCORE", value: String(Math.round(n.walk_score)) })
  if (n.avg_days_on_market != null && n.avg_days_on_market > 0) {
    highlights.push({ label: "AVG DAYS ON MARKET", value: String(Math.round(n.avg_days_on_market)) })
  }
  const out: Record<string, unknown> = { agentName: id.agentName }
  if (id.agentPhone.trim()) out.agentPhone = id.agentPhone.trim()
  const name = (n.neighborhood_name ?? n.city ?? "").trim()
  if (name) out.neighborhood = name
  // The tagline is the report's own AI summary sentence — the OS already wrote
  // and stored it against real data; the reel quotes it rather than re-drafting.
  const tag = String(n.ai_summary ?? "").split(/[.\n]/).map((s) => s.trim()).find((s) => s.length > 12 && s.length < 90)
  if (tag) out.tagline = tag
  if (highlights.length) out.highlights = highlights
  // SOUND-OFF CAPTIONS FALLBACK (wave 62) — the tagline IS the narration: it
  // is the report's own AI summary sentence resolved just above, quoted
  // rather than re-drafted — the same rule TestimonialReel's captionScript
  // follows for a client's own words.
  if (typeof out.tagline === "string") out.captionScript = out.tagline
  return out
}

export interface ReviewRow {
  review_text?: string | null
  reviewer_name?: string | null
  rating?: number | null
  created_at?: string | null
  kind?: string | null
}

/**
 * TestimonialReel.
 *
 * A fabricated endorsement is the one default in this library that is not just
 * wrong but a representation about a named agent to the public. Every field
 * here is the agent_reviews row's; nothing is inferred, including the rating.
 */
export function testimonialProps(r: ReviewRow, id: DirectorIdentity): Record<string, unknown> {
  const out: Record<string, unknown> = { agentName: id.agentName }
  const quote = String(r.review_text ?? "").trim()
  if (quote) out.quote = quote.slice(0, 320)
  const who = String(r.reviewer_name ?? "").trim()
  if (who) out.clientName = who
  // The review's own kind is the role; absent, we say "Client" — true of every
  // reviewer, and never the sample's specific "Buyer" claim.
  out.clientRole = r.kind === "buyer" || r.kind === "seller"
    ? r.kind.charAt(0).toUpperCase() + r.kind.slice(1)
    : "Client"
  if (r.created_at) {
    const d = new Date(r.created_at)
    if (!Number.isNaN(d.getTime())) {
      out.closingLabel = `Reviewed ${d.toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" })}`
    }
  }
  if (r.rating != null && Number(r.rating) > 0) out.stars = Math.round(Number(r.rating))
  // SOUND-OFF CAPTIONS FALLBACK (wave 61) — the quote IS the narration: this
  // reel's entire premise is the client's own words on screen, so captioning
  // anything else would caption a different sentence than the one displayed.
  if (typeof out.quote === "string") out.captionScript = out.quote
  return out
}

/**
 * EquityReportReel — THE proven case.
 *
 * equity-trigger computes all five numbers from a RentCast AVM plus the closed
 * transaction's basis price and passes them on situation.facts. This reads them
 * back with no arithmetic of its own: recomputing here would let this module and
 * the trigger disagree about a client's equity, which is a worse failure than
 * the one being fixed.
 */
export function equityProps(
  facts: Record<string, unknown>, address: string | null, id: DirectorIdentity, hookLine?: string,
): Record<string, unknown> {
  const out: Record<string, unknown> = { agentName: id.agentName }
  if (id.agentPhotoUrl) out.agentPhotoUrl = id.agentPhotoUrl
  if (address?.trim()) out.address = address.trim()
  for (const k of ["estimatedValue", "purchasePrice", "appreciation", "appreciationPct", "estimatedEquity", "yearsHeld"] as const) {
    const v = facts[k]
    if (typeof v === "number" && Number.isFinite(v)) out[k] = k === "appreciationPct" ? Math.round(v * 10) / 10 : Math.round(v)
  }
  out.brandColors = brandBlock(id)
  // SOUND-OFF CAPTIONS FALLBACK (wave 62) — this builder resolves only
  // numbers, no sentence: the compliance-gated hookLine already established
  // for this commission (resolveDirectorContentProps' own args) is the same
  // honest fallback AgentTalkingHeadReel's captionScript uses when nothing
  // fuller exists — never a fabricated equity narration.
  if (hookLine?.trim()) out.captionScript = hookLine.trim()
  return out
}

// ─────────────────────────────────────────────────────────────────────────────
// THE RESOLVER — one situation, one composition, the reads it needs.
// ─────────────────────────────────────────────────────────────────────────────

export interface ResolveContentArgs {
  brokerageId: string
  agentUserId: string
  listingId?: string | null
  contactId?: string | null
  hookLine: string
  nowIso?: string
}

/** The agent + brokerage identity every composition footer names. */
export async function resolveDirectorIdentity(
  svc: AnyClient, brokerageId: string, agentUserId: string,
): Promise<DirectorIdentity> {
  let agentName = "", agentPhone = "", agentPhotoUrl: string | null = null
  try {
    const { data: u } = await svc.from("users").select("first_name, last_name, phone").eq("id", agentUserId).maybeSingle()
    const full = [u?.first_name, u?.last_name].filter(Boolean).join(" ").trim()
    if (full) agentName = full
    if (u?.phone) agentPhone = String(u.phone)
  } catch { /* the contract refuses on a blank agentName rather than guess one */ }
  try {
    const { data: a } = await svc.from("agents").select("photo_url, profile_image_url").eq("user_id", agentUserId).maybeSingle()
    agentPhotoUrl = a?.photo_url ?? a?.profile_image_url ?? null
  } catch { /* a photo is cosmetic */ }
  const { resolveReelBrand } = await import("./reel-brand")
  // Agent-scoped: the ONE brand cascade's team tier applies (lane 76D).
  const brand = await resolveReelBrand(svc, brokerageId, { agentUserId })
  return {
    agentName, agentPhone, agentPhotoUrl,
    brokerageName: brand.brokerageName,
    primaryColor: brand.primaryColor,
    accentColor: brand.accentColor,
    logoUrl: brand.logoUrl,
    fontFamily: brand.fontFamily,
  }
}

/**
 * The content props for THIS commission, resolved from live rows.
 *
 * Returns whatever it could establish. Nothing here throws and nothing here
 * substitutes: an unresolvable fact is an absent key, and the caller runs it
 * through missingContentProps to decide whether the reel can honestly be made.
 */
export async function resolveDirectorContentProps(
  svc: AnyClient,
  situation: VideoSituation,
  compositionId: string,
  args: ResolveContentArgs,
): Promise<Record<string, unknown>> {
  const nowIso = args.nowIso ?? new Date().toISOString()
  const facts = (situation.facts ?? {}) as Record<string, unknown>
  const id = await resolveDirectorIdentity(svc, args.brokerageId, args.agentUserId)
  const base: Record<string, unknown> = { brand: brandBlock(id) }
  if (id.agentPhotoUrl) base.agentPhotoUrl = id.agentPhotoUrl

  const listing = args.listingId ? await readListing(svc, args.listingId) : null

  // Wave 81C — a DESCRIBED video: the brief's own content (script, bullets,
  // title, photos, stats — whatever the describer supplied) is the fact set;
  // the brand block and the agent identity ride under it like every other
  // kind, and the composition's contract still refuses what is missing.
  // Nothing is authored here for it.
  if (situation.kind === "custom") {
    const plan = facts.customPlan as { content?: Record<string, unknown> } | undefined
    const content = plan && typeof plan === "object" && plan.content && typeof plan.content === "object" ? plan.content : {}
    const listingProps = listing ? listingReelProps(listing, args.hookLine) : {}
    return { ...base, agentName: id.agentName, hook: args.hookLine, ...listingProps, ...content }
  }

  try {
    switch (compositionId) {
      case "JustListedReel":
      case "JustListedReelSquare":
      case "JustListedReelHorizontal":
        return listing ? { ...base, ...listingReelProps(listing, args.hookLine) } : base

      case "PhotoWalkthroughReel":
        return listing ? { ...base, ...listingReelProps(listing, args.hookLine) } : base

      case "JustSoldReelSquare":
        return listing ? { ...base, ...justSoldProps(listing, nowIso) } : base

      case "ComingSoonReel":
        return listing ? { ...base, ...comingSoonProps(listing, id) } : base

      case "OpenHouseAnnounceReel": {
        if (!args.listingId) return base
        const oh = await readOpenHouse(svc, args.listingId, nowIso)
        return oh ? { ...base, ...openHouseProps(oh, listing, id) } : base
      }

      case "MarketUpdateReel": {
        const md = await readMarketData(svc, args.brokerageId, listing, facts)
        return md ? { ...base, ...marketUpdateProps(md, id) } : base
      }

      case "NeighborhoodSpotlightReel": {
        const n = await readNeighborhood(svc, args.brokerageId, args.listingId ?? null)
        return n ? { ...base, ...neighborhoodProps(n, id) } : base
      }

      case "TestimonialReel": {
        const r = await readReview(svc, args.brokerageId, facts)
        return r ? { ...base, ...testimonialProps(r, id) } : base
      }

      case "EquityReportReel": {
        const address = (typeof facts.address === "string" && facts.address.trim())
          ? facts.address
          : listing?.address ?? await readClientAddress(svc, args.brokerageId, args.contactId ?? null)
        return { ...base, ...equityProps(facts, address, id, args.hookLine) }
      }

      case "AgentExplainerReel":
      case "TeammateExplainerReel": {
        // AI-authored through the SAME compliance-gated author the Video Studio
        // uses — one drafting rail, not a second one that could drift from it.
        // A failed draft returns nothing and the contract refuses; there is no
        // canned fallback, because a canned explainer IS demo data.
        const topic = typeof facts.topic === "string" && facts.topic.trim()
          ? facts.topic.trim() : args.hookLine
        const { authorExplainerContent } = await import("./avatar-explainer")
        const authored = await authorExplainerContent({
          brokerageId: args.brokerageId, agentUserId: args.agentUserId,
          topic, audience: audienceFor(situation.kind),
          // The narration budget derives from the composition THIS case is
          // resolving — AgentExplainerReel (18s) and TeammateExplainerReel
          // (30s) speak different word counts, so the writer is told which.
          compositionId,
        })
        if (!authored.ok) return { ...base, agentName: id.agentName }
        return {
          ...base,
          agentName: id.agentName,
          eyebrow: authored.content.eyebrow,
          title: authored.content.title,
          bullets: authored.content.bullets,
          ctaLabel: authored.content.ctaLabel,
          captionScript: authored.content.narration,
        }
      }

      case "AgentTalkingHeadReel":
        // captionScript reuses the SAME gated hookLine as the static `caption`
        // strip (§6 — one line, not two) — the honest fallback until this
        // situational path has a fuller narration script to build real
        // alignment-backed captionsCues from.
        return { ...base, agentName: id.agentName, hook: args.hookLine, caption: args.hookLine, captionScript: args.hookLine }

      case "ExplainerAnimReel": {
        // The DRAWN explainer (concept_animation). Its entire fact set is the
        // deterministic diagram spec from lib/charts/explainer-diagram.ts —
        // the in-stack Manim. The topic rides on situation.facts
        // (explainerDiagramSpec itself reads facts.topic / facts.explainerTopic),
        // and every number in the diagram is computed from the caller's own
        // facts (purchase price, rate, loan amount, monthly budget). Nothing
        // is invented: an unknown topic falls back to the always-teachable
        // closing timeline, and a topic whose facts cannot support the math
        // comes back hasData:false with a reason.
        const { explainerDiagramSpec } = await import("../charts/explainer-diagram")
        const spec = explainerDiagramSpec(undefined, facts)
        const out: Record<string, unknown> = {
          ...base,
          agentName: id.agentName,
          title: spec.title,
          caption: spec.caption,
          hasData: spec.hasData,
        }
        if (spec.hasData && spec.data) out.diagram = spec.data
        // HONEST REFUSAL: when the spec has no data (spec.reason names why —
        // e.g. "no purchase price / home value in facts"), `diagram` is
        // deliberately left ABSENT rather than staged as {} or the sample
        // curve. The contract requires it (lib/remotion/content-contract.ts,
        // ExplainerAnimReel.required), so missingContentProps refuses the
        // commission naming `diagram` — the manager reads "could not
        // establish the diagram" instead of a client receiving the Studio
        // sample equity curve as their own numbers.
        return out
      }

      default:
        // CMAReel, the presentation slides and the print stills all have
        // dedicated producers that already resolve their own data
        // (cma-reel-orchestrator, section-render, video-plays). The Director
        // does not re-derive them badly — it stages what it has and the
        // contract refuses if that is not enough.
        return base
    }
  } catch {
    // A read failure must not fabricate. Returning the base leaves the content
    // props absent, which the contract turns into an explicit refusal.
    return base
  }
}

/**
 * WHO a Director video speaks to, by situation — the persona every Director
 * writer draws with (the explainer author below AND the hook drafts in
 * lib/video/video-director.ts commissionVideo / draftAndGateHook).
 *
 * WAVE 91 (lane 91E — "all video scripts … on an advanced level"): the hook
 * drafts wrote with `persona: { audience: "audience" }` — a placeholder that
 * tells the model nothing — so a just-listed hook, a market-update hook and an
 * anniversary hook were all written for nobody. Extended here (the survivor)
 * rather than a second table: listing situations speak to someone SHOPPING,
 * value situations to a HOMEOWNER, the area reel to someone WEIGHING A MOVE.
 * Every line names a SITUATION, never a group of people (Fair Housing: speak to
 * the circumstance, never to who the viewer "is"). The three pre-91 answers are
 * unchanged. PURE.
 */
export function audienceFor(kind: SituationKind): string {
  if (kind === "lead_intro") return "a new lead deciding whether to work with this agent"
  if (kind === "presentation") return "a homeowner considering listing"
  if (kind === "new_listing" || kind === "price_drop" || kind === "open_house" || kind === "coming_soon" || kind === "photo_walkthrough") {
    return "someone shopping for a home like this one"
  }
  if (kind === "just_sold") return "a nearby homeowner curious what homes like theirs sell for"
  if (kind === "market_update" || kind === "cma" || kind === "anniversary") return "a homeowner keeping an eye on what their home is worth"
  if (kind === "neighborhood") return "someone weighing a move to this area"
  if (kind === "testimonial") return "someone choosing an agent"
  return "a client of this agent"
}

/**
 * The writing constraints every Director HOOK draft carries (generatePersonaCopy
 * `directives` — rules, never facts). The hook is the first line on screen and,
 * on the presenter formats, the first words spoken, so it is written to the
 * short-form hook rule (lib/video/script-structure.ts — the SAME budget
 * assessScriptStructure checks afterwards) and leaves the ask to the close.
 * Fair housing and "no pressure" are already in the copy engine's own system
 * prompt (lib/kernel/ai-copy.ts rules 1 and 4); these add what it lacked. PURE.
 */
export function directorHookDirectives(): string[] {
  return [
    `This is the video's OPENING line — on screen first and, on presenter formats, the first words spoken. Open on the viewer's situation, one specific fact from the list, or a question; the first clause is ${hookWordBudget()} words or fewer so it lands inside ${SHORT_FORM_HOOK_MAX_SECONDS} seconds.`,
    "Never a greeting, a self-introduction or the brand name first.",
    "No call to action, urgency, guarantee or sales pitch in this line — the video's close carries its one no-pressure ask.",
  ]
}

// ── reads ───────────────────────────────────────────────────────────────────

async function readListing(svc: AnyClient, listingId: string): Promise<ListingRow | null> {
  try {
    const { data } = await svc.from("listings")
      .select("address, city, state, list_price, sold_price, bedrooms, bathrooms, sqft, property_type, public_remarks, photos, primary_photo_url, listing_date, sold_date, go_live_date, lifecycle_stage")
      .eq("id", listingId).maybeSingle()
    return (data as ListingRow | null) ?? null
  } catch { return null }
}

/** The NEXT scheduled open house for this listing — never a past one. */
async function readOpenHouse(svc: AnyClient, listingId: string, nowIso: string): Promise<OpenHouseRow | null> {
  try {
    // open_house_events is the survivor; `open_houses` was a second spelling of it
    // and was retired by m543 (property_address merged onto this table there).
    const { data } = await svc.from("open_house_events")
      .select("property_address, description, event_date, start_time, end_time")
      .eq("listing_id", listingId)
      .gte("event_date", nowIso.slice(0, 10))
      .neq("status", "cancelled")
      .order("event_date", { ascending: true })
      .limit(1).maybeSingle()
    return (data as OpenHouseRow | null) ?? null
  } catch { return null }
}

/** The freshest market_data row for the listing's city, else the brokerage's. */
async function readMarketData(
  svc: AnyClient, brokerageId: string, listing: ListingRow | null, facts: Record<string, unknown>,
): Promise<MarketDataRow | null> {
  const city = (typeof facts.area_name === "string" && facts.area_name.trim())
    || (typeof facts.city === "string" && facts.city.trim())
    || listing?.city?.trim()
    || null
  try {
    // `dom_trend` IS NOT SELECTED FROM market_data. The column exists there and
    // carries the same CHECK vocabulary, but nothing has ever written it — the
    // only upsert into market_data (lib/intelligence/market-insight-generator.ts:233)
    // names market_type and never dom_trend. The trend is DERIVED by comparing
    // market_trends snapshots, which is work the insight layer does, and it is
    // written exactly once, at
    // lib/intelligence/market-insight-generator.ts:434, onto
    // market_insights.dom_trend. One spelling (CLAUDE.md §6): that one. Reading
    // it from market_data made every MarketUpdateReel print the days-on-market
    // card with no delta line and a flat arrow, whatever the market was doing.
    let q = svc.from("market_data")
      .select("market_area, city, state, data_date, median_sale_price, avg_days_on_market, active_listings, price_trend_pct_30d")
      .eq("brokerage_id", brokerageId)
      .order("data_date", { ascending: false })
      .limit(1)
    if (city) q = q.ilike("city", city)
    const { data } = await q.maybeSingle()
    const row = (data as MarketDataRow | null) ?? null
    if (!row) return null

    // The freshest insight for the SAME market area, for its dom_trend alone.
    // A missing insight row leaves dom_trend null, which marketUpdateProps
    // already renders as "no delta, flat arrow" — an honest absence, not a
    // guessed direction.
    let iq = svc.from("market_insights")
      .select("dom_trend")
      .eq("brokerage_id", brokerageId)
      .order("insight_date", { ascending: false })
      .limit(1)
    const area = (row.market_area ?? row.city ?? city ?? "").trim()
    if (area) iq = iq.eq("market_area", area)
    const { data: insight } = await iq.maybeSingle()
    row.dom_trend = (insight as { dom_trend: string | null } | null)?.dom_trend ?? null
    return row
  } catch { return null }
}

async function readNeighborhood(
  svc: AnyClient, brokerageId: string, listingId: string | null,
): Promise<NeighborhoodRow | null> {
  try {
    let q = svc.from("neighborhood_reports")
      .select("neighborhood_name, city, median_home_price, walk_score, avg_days_on_market, ai_summary")
      .eq("brokerage_id", brokerageId)
      .order("generated_at", { ascending: false })
      .limit(1)
    if (listingId) q = q.eq("listing_id", listingId)
    const { data } = await q.maybeSingle()
    return (data as NeighborhoodRow | null) ?? null
  } catch { return null }
}

/**
 * The review this reel is about.
 *
 * video-plays already passes the reviewId it selected, so the reel quotes THAT
 * review — falling back to "the newest published one" would mean the reel and
 * the commission that requested it could be about different reviews.
 */
async function readReview(
  svc: AnyClient, brokerageId: string, facts: Record<string, unknown>,
): Promise<ReviewRow | null> {
  const reviewId = typeof facts.reviewId === "string" ? facts.reviewId : null
  try {
    let q = svc.from("agent_reviews")
      .select("review_text, reviewer_name, rating, created_at, kind")
      .eq("brokerage_id", brokerageId).limit(1)
    if (reviewId) q = q.eq("id", reviewId)
    else q = q.eq("is_published", true).order("created_at", { ascending: false })
    const { data } = await q.maybeSingle()
    return (data as ReviewRow | null) ?? null
  } catch { return null }
}

/** The address of the home an equity report is about — the closed transaction's. */
async function readClientAddress(
  svc: AnyClient, brokerageId: string, contactId: string | null,
): Promise<string | null> {
  if (!contactId) return null
  try {
    const { data } = await svc.from("transactions")
      .select("property_address")
      .eq("brokerage_id", brokerageId).eq("status", "closed")
      .or(`buyer_contact_id.eq.${contactId},contact_id.eq.${contactId}`)
      .order("close_date", { ascending: false })
      .limit(1).maybeSingle()
    const addr = (data as { property_address?: string | null } | null)?.property_address
    return addr?.trim() || null
  } catch { return null }
}
