/**
 * lib/design-studio/design-document.ts — THE ONE ARTIFACT DOCUMENT SCHEMA of the Design Studio (wave 159, lane 159S; OC-29,
 * gate G159-11; accountable manager asset_manager, with campaign_orchestrator for approval and delivery).
 *
 * WHAT THIS IS. A design is PAGES → ORDERED LAYERS (bottom first). Six layer kinds: text, image (a photo from the tenant's own
 * rights-recorded media, or the brand kit's own logo), shape (rectangle, ellipse, curved brand band, rule, icon), QR (a code
 * from the ONE minter, lib/marketing/tracked-qr.ts), data field (a real listing / agent / brokerage fact, resolved at render),
 * and the IMPRINT — the locked compliance footer (brokerage of record, License #, the Equal Housing Opportunity line and the
 * disclaimers the artifact type requires) that the editor can move and widen but never delete, hide, cover or re-word.
 *
 * ONE GEOMETRY FOR EVERY SURFACE. Units are PDF points (72 per inch) for print pieces and pixels for screen pieces, origin top
 * left. The editor's canvas, the PNG export and the PDF export all lay text out with the SAME line breaker (`layoutText`, on the
 * advance widths of the one print face — Inter, the repository's OFL font, lib/documents/artifact-pdf.ts PRINT_FONT_PATH), so the
 * lines a person sees are the lines that print. Bold is the same face filled and outlined (artifact-pdf's rule) everywhere.
 *
 * PURE and client-safe: no database, no network, no clock, no Node built-ins. The SVG renderer here is what the editor draws
 * and what the server rasterises for PNG (lib/design-studio/design-store.ts); the PDF is drawn by the store on the artifact-pdf
 * kit from the same layer list and the same text layout.
 *
 * ROUND Z (lane ZS) — THE PROFESSIONAL EDITOR'S MODEL, added, never replacing: rotation, opacity and blend on every layer; groups;
 * styled text runs (bold, italic, size, color, letter spacing per run) with a text-fit check; photo frames (rounded, ellipse, arch)
 * with the existing crop and focal point; linear and radial gradients with brand-token stops; triangle, polygon, star, arch, line
 * and frame shapes with dashed or dotted outlines. Each draws the same in pageSvg and in the store's PDF. A layer that uses none of
 * them draws byte-for-byte as before. The pure operations the editor runs (resize and rotate in a rotated frame, snapping with
 * equal-spacing hints, align and distribute, group and ungroup, the coalescing undo history, the three-way merge two tabs need,
 * the plain-words compare a named version shows) live here too, so the guard drives the editor's own arithmetic.
 *
 * TEMPLATES are first-party originals written for this product (origin first-party; author lane 159S, and lane 159Y2 for the
 * round-Y additions and upgrades — the box inserts, the seller and buyer guides, the buyer consultation worksheet, the market
 * newsletter, and the fuller box pieces, whose explanatory words come from the ONE shared copy lib/design-studio/template-copy.ts
 * that the printed seller box also reads). They take structure and
 * hierarchy lessons from the owner's reference pieces (a strong cover panel with a large photo, curved brand bands, icon rows, a
 * readable contact block, a small capitalised section label over a heading) and NOTHING else: every color is a brand token,
 * every name, phone, License # and logo comes from the tenant's brand kit at render time, and no reference words, photos or
 * marks are carried. No Etsy listing's design, text or image is used.
 */
import QRCode from "qrcode"
import { hasFairHousingViolation } from "@/lib/compliance/client-text-guard"
import { SELLER_SECTIONS, BUYER_SECTIONS, PRESENTATION_SECTION_KEYS, PREP_STEPS, SELLER_PREP_BRING, AGENT_TEAM, NEWSLETTER_COPY, BUYER_PLANNING_ROWS, BUYER_COMPARISON_ROWS, HOME_DESCRIPTION_COPY, SELLER_DISCOVERY_COPY, type TemplateSection } from "./template-copy"
// Round Z (lane ZT): the tri-fold sheet's real printer geometry and the premium families' words — the same pure leaf.
import { TRIFOLD_LETTER_SHEET, trifoldFoldsPt, trifoldPanelWidthsPt, PREP_TRIFOLD_COPY, LISTING_TRIFOLD_COPY, FAMILY_COPY, type TrifoldPanelRole, type TemplateCard } from "./template-copy"
// Round Y follow-up (integrator, 2026-12-09): the newsletter's sections are the ONE section model, and a printed QR code is held to
// the ONE placement minimum. Both are pure leaves (no imports), so this module stays client-safe.
import { ALL_SECTION_TYPES, type NewsletterSectionTypeDef } from "@/lib/kernel/newsletter/section-types"
import { QR_PLACEMENT_MINIMUMS } from "@/lib/marketing/qr-contract"

export const DESIGN_SCHEMA = "design_document/v1" as const
const DESIGN_TEMPLATE_AUTHOR = "lane 159S" as const
/** Round Y (owner 2026-12-09 point 3): the templates lane Y2 added or rewrote carry their own author. */
const DESIGN_TEMPLATE_AUTHOR_Y2 = "lane 159Y2" as const
/** Round Z (owner directive 2026-12-12 §2B–§2C): the tri-folds rebuilt on the real sheet and the premium families lane ZT rewrote. */
const DESIGN_TEMPLATE_AUTHOR_ZT = "lane 159ZT" as const

// ─── Sizes ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** `sides` (a folded size only): each printed side's panels left to right, as the printer sets them — page 0 is the outside,
 *  page 1 the inside (and so on, alternating, for a multi-sheet piece). `folds` is the OUTSIDE's creases, kept for readers that
 *  name no page; every rule reads the creases of the page it judges through `designFolds(key, pageIndex)`. */
interface DesignSize { label: string; width: number; height: number; print: boolean; bleed: number; safe: number; unit: "pt" | "px"; folds?: readonly number[]; sides?: readonly DesignSide[] }
interface DesignSide { name: "outside" | "inside"; panels: ReadonlyArray<{ role: TrifoldPanelRole; label: string; x: number; w: number; purpose: string }>; folds: readonly number[] }
/** The letter tri-fold's two sides from the one sheet spec (template-copy TRIFOLD_LETTER_SHEET): tuck 3.625 in, others 3.6875 in. */
const trifoldSides = (): readonly DesignSide[] => (["outside", "inside"] as const).map((name) => {
  const widths = trifoldPanelWidthsPt(name)
  let x = 0
  const panels = TRIFOLD_LETTER_SHEET.sides[name].map((p, i) => { const panel = { role: p.role, label: p.label, x, w: widths[i], purpose: p.purpose }; x += widths[i]; return panel })
  return { name, panels, folds: trifoldFoldsPt(name) }
})
const P = (label: string, width: number, height: number, safe = 18): DesignSize => ({ label, width, height, print: true, bleed: 9, safe, unit: "pt" })
const S = (label: string, width: number, height: number, safe = 48): DesignSize => ({ label, width, height, print: false, bleed: 0, safe, unit: "px" })
/** Print sizes carry a 0.125 in bleed and a safe margin inside the trim. The box-kit sizes are lane 159D's print sizes
 *  (artifact-pdf PRINT_PIECE_SIZES on that branch) by the same keys and dimensions. */
export const DESIGN_SIZES = {
  letter: P("US Letter 8.5×11 in", 612, 792),
  half_letter: P("Booklet 5.5×8.5 in", 396, 612),
  // FOLDS (owner, 2026-12-11): a tri-fold sheet is three panels; the x of each crease. No word and no imprint may cross one.
  // REAL GEOMETRY (round Z, lane ZT; owner 2026-12-12 §2C): a roll fold with the narrower tuck panel and MIRRORED panel order —
  // the outside's creases (261, 526.5 pt) are not the inside's (265.5, 531 pt). The spec and its source: template-copy.ts.
  trifold_letter: { ...P("Tri-fold on Letter landscape (roll fold, 3.625 in tuck panel)", 792, 612, 13.5), folds: trifoldFoldsPt("outside"), sides: trifoldSides() },
  postcard_6x9: P("Postcard 6×9 in", 648, 432),
  box_lid_12x9: P("Box lid 12×9 in", 864, 648, 27),
  sign_24x18: P("Yard sign 24×18 in", 1728, 1296, 54),
  sign_18x24: P("Sign 18×24 in (portrait)", 1296, 1728, 54),
  slide_16x9: S("Slide 16:9", 1280, 720, 48),
  square_1080: S("Square post 1080×1080", 1080, 1080, 64),
  portrait_1080x1350: S("Portrait post 1080×1350", 1080, 1350, 64),
  story_1080x1920: S("Story / reel cover 1080×1920", 1080, 1920, 96),
  thumb_1280x720: S("Video thumbnail 1280×720", 1280, 720, 48),
  email_header_600x200: S("Email header 600×200", 600, 200, 16),
} as const satisfies Record<string, DesignSize>
type DesignSizeKey = keyof typeof DESIGN_SIZES
/** The creases of a folded size ON ONE PAGE (x in the size's units), empty for a flat one — the editor draws them, the validator
 *  and the print QA hold them. Page 0 is the outside, page 1 the inside (mirrored: their creases differ). */
export const designFolds = (key: string, pageIndex = 0): readonly number[] => {
  if (!isDesignSizeKey(key)) return []
  const z = DESIGN_SIZES[key] as DesignSize
  return z.sides?.length ? z.sides[Math.abs(Math.trunc(pageIndex)) % z.sides.length].folds : z.folds ?? []
}
/** The panels of a folded size on one page (left to right, with their role), or null for a flat size (module-private: the
 *  editor and the proofs read a side through foldMap below). */
const designSide = (key: string, pageIndex = 0): DesignSide | null => {
  if (!isDesignSizeKey(key)) return null
  const z = DESIGN_SIZES[key] as DesignSize
  return z.sides?.length ? z.sides[Math.abs(Math.trunc(pageIndex)) % z.sides.length] : null
}
const isDesignSizeKey = (v: unknown): v is DesignSizeKey => typeof v === "string" && Object.prototype.hasOwnProperty.call(DESIGN_SIZES, v)

// ─── Artifact types ──────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The gate's list (G159-11), the addendum §H additions, and the seller's seven box-kit pieces (OC-30 — lane 159D's piece keys). */
export const DESIGN_ARTIFACT_TYPES = {
  flyer: { label: "Flyer", audience: "general", listing: true, mailed: false },
  newsletter: { label: "Newsletter", audience: "general", listing: false, mailed: true },
  social_post: { label: "Social post", audience: "general", listing: true, mailed: false },
  story_cover: { label: "Story or reel cover", audience: "general", listing: true, mailed: false },
  brochure: { label: "Listing brochure", audience: "general", listing: true, mailed: false },
  slide_deck: { label: "Slide deck", audience: "general", listing: false, mailed: false },
  book: { label: "Book or booklet", audience: "general", listing: false, mailed: false },
  postcard: { label: "Postcard (direct mail)", audience: "general", listing: false, mailed: true },
  property_sheet: { label: "Property sheet", audience: "general", listing: true, mailed: false },
  thumbnail: { label: "Video thumbnail", audience: "general", listing: false, mailed: false },
  lead_magnet: { label: "Lead magnet guide", audience: "general", listing: false, mailed: false },
  open_house_sign: { label: "Open-house sign", audience: "general", listing: true, mailed: false },
  cma_slides: { label: "Market analysis slides", audience: "seller", listing: false, mailed: false },
  buyer_presentation: { label: "Buyer consultation slides", audience: "buyer", listing: false, mailed: false },
  infographic: { label: "Infographic", audience: "general", listing: false, mailed: false },
  email_header: { label: "Email header", audience: "general", listing: false, mailed: false },
  seller_prep_booklet: { label: "Seller prep booklet (box kit)", audience: "seller", listing: false, mailed: false },
  seller_discovery: { label: "Seller discovery (box kit)", audience: "seller", listing: false, mailed: false },
  vip_pre_listing_experience_lid: { label: "Pre-listing box lid (box kit)", audience: "seller", listing: false, mailed: false },
  home_description_brochure: { label: "Home description brochure (box kit)", audience: "seller", listing: true, mailed: false },
  prep_your_home_brochure: { label: "Prep your home to sell (box kit)", audience: "seller", listing: false, mailed: false },
  just_listed_postcard: { label: "Just listed postcard (box kit)", audience: "seller", listing: true, mailed: true },
  just_listed_sign: { label: "Just listed sign (box kit)", audience: "seller", listing: true, mailed: false },
  // Round Y (lane Y2): the box inserts (box-kit-pieces SELLER_BOX_INSERTS), the guides, the buyer's digital worksheet, the newsletter.
  welcome_note: { label: "Welcome note (box kit insert)", audience: "seller", listing: false, mailed: false },
  agent_team_brochure: { label: "Agent and team brochure", audience: "general", listing: false, mailed: false },
  property_showcase: { label: "Property showcase", audience: "general", listing: true, mailed: false },
  seller_guide: { label: "Seller guide", audience: "seller", listing: false, mailed: false },
  buyer_guide: { label: "Buyer guide", audience: "buyer", listing: false, mailed: false },
  buyer_consultation_worksheet: { label: "Buyer consultation planning worksheet (digital)", audience: "buyer", listing: false, mailed: false },
  market_newsletter: { label: "Market newsletter", audience: "general", listing: true, mailed: true },
} as const satisfies Record<string, { label: string; audience: "seller" | "buyer" | "general"; listing: boolean; mailed: boolean }>
export type DesignArtifactType = keyof typeof DESIGN_ARTIFACT_TYPES
const isDesignArtifactType = (v: unknown): v is DesignArtifactType => typeof v === "string" && Object.prototype.hasOwnProperty.call(DESIGN_ARTIFACT_TYPES, v)
/** TOMBSTONE (wave 159 round QZ, lane QT — owner 2026-12-15: "presentation deck is for a presentation for the agent and doesn't
 *  actually go in the kit"): the box's first piece was the design type `pre_listing_presentation` (template
 *  fp-box-pre-listing-presentation — the agent's presentation printed for the seller, with a page filled in together at the
 *  meeting). Survivor: `seller_prep_booklet` (template fp-box-seller-prep-booklet, below), the same key as the box's piece
 *  (lib/listing-presentation/presell-policy.ts BOX_KIT_PIECES). A design SAVED under the old key is the tenant's own work, so it
 *  is read under the survivor's key — never refused as a type the studio does not make, never silently re-laid-out. */
const RETIRED_DESIGN_ARTIFACT_TYPES: Readonly<Record<string, DesignArtifactType>> = Object.freeze({ pre_listing_presentation: "seller_prep_booklet" })
/** PURE — a stored design document under its current artifact type (a retired key reads as its survivor; anything else unchanged). */
export function withCurrentArtifactType<T>(doc: T): T {
  const d = doc as { artifactType?: unknown } | null
  if (!d || typeof d !== "object" || typeof d.artifactType !== "string" || !Object.prototype.hasOwnProperty.call(RETIRED_DESIGN_ARTIFACT_TYPES, d.artifactType)) return doc
  return { ...d, artifactType: RETIRED_DESIGN_ARTIFACT_TYPES[d.artifactType] } as T
}
/** The seven box-kit pieces (OC-30), in the owner's order.
 *  @proofSeam scripts/wave159-s-guard.ts asserts all seven have a gallery template and are listed here; this mirrors the survivor lib/listing-presentation/presell-policy.ts:324 BOX_KIT_PIECES, kept as its own literal because this module is pure and client-reached. */
export const BOX_KIT_DESIGN_TYPES = ["seller_prep_booklet", "seller_discovery", "vip_pre_listing_experience_lid", "home_description_brochure", "prep_your_home_brochure", "just_listed_postcard", "just_listed_sign"] as const

// ─── The imprint (locked compliance footer) ──────────────────────────────────────────────────────────────────────────────────

/** The disclaimers an imprint can carry, by key. Words are the product's existing ones where one exists (the CMA line is
 *  lib/cma/disclaimer.ts; the listing and solicitation lines are lib/documents/listing-brochure.ts's). */
const DESIGN_DISCLAIMERS = {
  listing_facts: "Information deemed reliable but not guaranteed. Buyers should verify all facts, figures and measurements.",
  not_solicitation: "If your home is currently listed with another broker, this is not a solicitation.",
  cma: "This Comparative Market Analysis (CMA) is provided for informational purposes only and is not an appraisal. An appraisal can only be performed by a licensed appraiser.",
  estimates: "Figures are estimates for discussion, not an appraisal, a guarantee or legal or tax advice.",
} as const
type DesignDisclaimerKey = keyof typeof DESIGN_DISCLAIMERS

/** PURE — the disclaimers an artifact type REQUIRES (exactly these: a missing one or a foreign one is the wrong disclaimer). */
function requiredDisclaimers(type: DesignArtifactType): DesignDisclaimerKey[] {
  const t = DESIGN_ARTIFACT_TYPES[type]
  const out: DesignDisclaimerKey[] = []
  if (t.listing) out.push("listing_facts")
  if (type === "cma_slides") out.push("cma")
  if (type === "seller_prep_booklet" || type === "seller_discovery") out.push("estimates")
  if (t.mailed || type === "lead_magnet" || type === "seller_guide") out.push("not_solicitation")
  return out
}

// ─── Colors, fonts, fields ──────────────────────────────────────────────────────────────────────────────────────────────────

/** A color is a BRAND TOKEN (resolved from the tenant's brand kit at render) or a literal #rrggbb. */
export const BRAND_COLOR_TOKENS = ["brand:primary", "brand:secondary", "brand:accent", "ink", "paper", "muted", "white"] as const
export type DesignColor = (typeof BRAND_COLOR_TOKENS)[number] | `#${string}`
export const COLOR_TOKEN_LABEL: Record<(typeof BRAND_COLOR_TOKENS)[number], string> = { "brand:primary": "Brand primary", "brand:secondary": "Brand secondary", "brand:accent": "Brand accent", ink: "Ink", paper: "Paper", muted: "Muted", white: "White" }

/** The data fields a layer may bind to — real records only, resolved at render (never typed into the template). */
export const DESIGN_FIELDS = {
  "agent.name": "Agent name", "agent.phone": "Agent phone", "agent.license": "License #", "brokerage.name": "Brokerage name",
  "brand.display_name": "Brand name", "brand.website": "Website", "brand.tagline": "Tagline",
  "listing.address": "Listing address", "listing.city_state": "City and state", "listing.price": "List price",
  "listing.beds": "Bedrooms", "listing.baths": "Bathrooms", "listing.sqft": "Square feet",
  // Round Y follow-up: the sender's mailing address (the brokerages row the email footer reads), the newsletter issue (its send
  // record), and the market snapshot (the market twin's reading — each label is the twin's own, so an asking price is never
  // printed as a sale price).
  "brokerage.postal_address": "Office mailing address",
  "issue.label": "Newsletter issue",
  "market.active_listings": "Active listings", "market.new_listings_30d": "New listings (30 days)",
  "market.median_asking_price": "Median asking price (homes listed for sale)", "market.avg_days_on_market": "Average days on market (listings)",
  "market.source": "Market source and date",
  // Wave 159 (lane MD, Z03): the MARKET CHART — a record-shaped field (COMPOSITE_FIELDS) drawn only from a dated, sourced series
  // (DesignMarketSeries, held to marketSeriesVerdict below): one bar per reading, each dated, the source under it — or its held line.
  "market.chart": "Market chart: a dated, sourced series",
  // Round Z (lane ZT2): the two paragraphs a piece used to ask the agent to type — the listing's public description (the
  // listing record's public remarks, the words already approved for the MLS) and the agent's own bio (the agents row). Each
  // prints a HELD line composed only from facts on file when the record is empty (DESIGN_HELD_FIELDS), never a placeholder.
  "listing.description": "Listing description", "agent.bio": "Agent bio",
  // The open-house DATE the listing desk set (listings.open_house_event_date) — a sign never prints a day nobody scheduled.
  "listing.open_house": "Open-house date",
  // The RECENT SALES of the bound listing's own analysis (cma_reports.listing_id → cma_comparables): only sales that carry a sale
  // price, a sale date AND a recorded source (DesignCmaFacts). Each column prints one line per sale; with none, the columns print
  // blank and the source line says why — no sale is ever typed into a slide.
  "cma.addresses": "Recent sales: addresses", "cma.sold_dates": "Recent sales: sale dates", "cma.sale_prices": "Recent sales: sale prices",
  "cma.rooms": "Recent sales: beds and baths", "cma.source": "Recent sales: source",
  // ROUND 2 (ZT2) — RECORD-SHAPED fields (COMPOSITE_FIELDS below): one layer that draws the record itself, as many rows as it holds,
  // or one designed HELD state — never ruled blank rows. The sales: one row per sourced sale, the strip that places each by its
  // recorded price, and the source line. The issue's verified event and listing spotlight: the modules lane ZN's newsletter writer
  // stored on the bound issue (lib/kernel/newsletter/section-planner.ts editorialFromStoredIssue), or the held sentence it stored.
  "cma.sales": "Recent sales: the sales and where their prices fall", "issue.event": "This issue: the verified local event",
  "issue.spotlight": "This issue: the featured listing",
} as const
export type DesignFieldKey = keyof typeof DESIGN_FIELDS
const isDesignFieldKey = (v: unknown): v is DesignFieldKey => typeof v === "string" && Object.prototype.hasOwnProperty.call(DESIGN_FIELDS, v)
/** Fields a SOURCED reading fills. With no source they print BLANK and the export goes on (a figure is never invented, and an
 *  empty market reading is not a reason to stop a newsletter); every other field with no value refuses the export. */
export const DESIGN_SOURCED_FIELDS: ReadonlySet<DesignFieldKey> = new Set(["market.active_listings", "market.new_listings_30d", "market.median_asking_price", "market.avg_days_on_market", "market.source", "market.chart", "cma.addresses", "cma.sold_dates", "cma.sale_prices", "cma.rooms", "cma.sales", "issue.event", "issue.spotlight"])
/** Paragraph fields (round Z, lane ZT2). With no words on the record they print a HELD line built only from facts on file (the
 *  beds, baths and size; the agent's name, brand and telephone) — an empty description never stops a flyer, and nothing is
 *  invented. With words, the paragraph is cut to the whole sentences its box holds (it never runs past the box). */
export const DESIGN_HELD_FIELDS: ReadonlySet<DesignFieldKey> = new Set(["listing.description", "agent.bio", "listing.open_house", "cma.source"])

/** A market reading for the snapshot (lib/market-reports/market-twin.ts loadMarketTwin, mapped by the store): one ZIP, its
 *  source and as-of date, and the figures the reading carried, already formatted. A figure the reading lacks is absent. */
export interface DesignMarketFacts {
  zip: string
  asOf: string
  source: string
  figures: Partial<Record<"active_listings" | "new_listings_30d" | "median_asking_price" | "avg_days_on_market", string>>
}
/** Facts beyond the brand and the listing that a design binds to, read by the server at render (null = not bound / not read). */
export interface DesignBoundFacts {
  issue?: { id: string; label: string } | null
  market?: DesignMarketFacts | null
  /** Wave 159 (lane MD, Z03) — the dated series the market chart draws (the store reads the listing ZIP's stored readings,
   *  lib/market-reports/market-twin.ts loadMarketSeries). Absent / null = not bound or not read: the chart prints its held line. */
  marketSeries?: DesignMarketSeries | null
  cma?: DesignCmaFacts | null
  /** ROUND 2 (ZT2) — the bound issue's EDITORIAL RECORD as lane ZN's newsletter writer stored it on newsletter_campaigns.content
   *  (section-planner.ts editorialFromStoredIssue): the verified event and listing spotlight it planned, and each module it HELD
   *  with the sentence a reader sees. Absent or null = no record on the issue; those sections print their held state. */
  editorial?: {
    event: { title: string; date: string; endDate: string | null; place: string; sourceName: string } | null
    spotlight: { listingId: string; address: string; cityLine: string; price: string; specs: string; representation: string } | null
    held: Array<{ module: string; label: string; sentence: string }>
  } | null
}
// ─── Z03 (wave 159, lane MD) — THE MARKET CHART'S DATED-SERIES CONTRACT ─────────────────────────────────────────────────────────
// WHY. The studio's market reading is four figures for ONE day, so a chart had nothing honest to draw and the editor HELD it. A chart
// is a claim about change over time, so every bar must say WHEN it was read and WHERE it came from. The contract below is checked
// BEFORE a single bar is composed (marketChartLayers runs it first): a series it refuses draws no bar — the chart prints its held
// line and the export says why. The newsletter's chart follows the same rule for one window (lib/kernel/newsletter/assemble.ts
// pulseChart: no sourced axis, no chart); this is the dated-series form of it.
/** One reading of a market series: its value, the calendar day it is AS OF, where it came from, and — when the series mixes
 *  sources — the short label a reader matches to the source line. */
export interface DesignSeriesPoint { asOf: string; value: number; source: string; sourceLabel?: string | null }
/** A dated, sourced series for ONE ZIP and ONE measure (the twin's own label, so a listing figure is never printed as a sale). */
export interface DesignMarketSeries {
  zip: string
  label: string
  unit: "count" | "usd" | "days"
  /** The day the server read the series (YYYY-MM-DD). A reading dated after it cannot exist. */
  readAt?: string | null
  points: DesignSeriesPoint[]
}
export const MARKET_SERIES_LIMITS = { minPoints: 2, maxPoints: 24 } as const
export type MarketSeriesVerdict =
  | { ok: true; points: DesignSeriesPoint[]; sources: Array<{ source: string; label: string | null }>; attribution: string }
  | { ok: false; refused: string[] }
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/
/** A real calendar day (2026-02-30 is not one), or null. */
function calendarDay(v: unknown): string | null {
  if (typeof v !== "string" || !ISO_DAY.test(v)) return null
  const t = Date.parse(`${v}T00:00:00Z`)
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === v ? v : null
}
/** PURE — THE CONTRACT. A series is drawn only when every point carries a real as-of day that is not after today (nor after the
 *  day it was read), a value and a source; the days run forward, one reading per day; and a series that MIXES sources labels every
 *  point, so a reader can tell them apart. Anything less is refused with every reason — never drawn, never repaired. */
export function marketSeriesVerdict(series: DesignMarketSeries | null | undefined, now: Date = new Date()): MarketSeriesVerdict {
  if (!series || !Array.isArray(series.points)) return { ok: false, refused: ["no dated series is on file"] }
  const refused: string[] = []
  const pts = series.points
  if (typeof series.label !== "string" || !series.label.trim()) refused.push("the series names no measure")
  if (!["count", "usd", "days"].includes(series.unit)) refused.push("the series names no unit")
  if (pts.length < MARKET_SERIES_LIMITS.minPoints) refused.push(`a chart needs at least ${MARKET_SERIES_LIMITS.minPoints} dated readings (this series has ${pts.length})`)
  if (pts.length > MARKET_SERIES_LIMITS.maxPoints) refused.push(`a chart draws at most ${MARKET_SERIES_LIMITS.maxPoints} readings (this series has ${pts.length})`)
  const read = calendarDay(series.readAt)
  const today = now.toISOString().slice(0, 10)
  const ceiling = read && read < today ? read : today
  let prev: string | null = null
  pts.forEach((p, i) => {
    const n = i + 1
    const raw = p?.asOf
    const day = calendarDay(raw)
    if (raw == null || (typeof raw === "string" && !raw.trim())) refused.push(`reading ${n} has no as-of date`)
    else if (!day) refused.push(`reading ${n}'s as-of date (${String(raw).slice(0, 24)}) is not a calendar day`)
    else if (day > ceiling) refused.push(`reading ${n} is dated ${day}, after ${ceiling === read ? `the day the series was read (${read})` : `today (${today})`} — a reading cannot come from the future`)
    else if (prev && day <= prev) refused.push(`reading ${n} (${day}) is not after the reading before it (${prev}) — a series runs forward, one reading per day`)
    if (day) prev = day
    if (typeof p?.value !== "number" || !Number.isFinite(p.value) || p.value < 0) refused.push(`reading ${n} has no value`)
    if (typeof p?.source !== "string" || !p.source.trim()) refused.push(`reading ${n} names no source`)
  })
  const distinct = [...new Set(pts.map((p) => (typeof p?.source === "string" ? p.source.trim() : "")).filter(Boolean))]
  if (distinct.length > 1) {
    const unlabeled = pts.flatMap((p, i) => (typeof p?.sourceLabel === "string" && p.sourceLabel.trim() ? [] : [i + 1]))
    if (unlabeled.length) refused.push(`the series mixes ${distinct.length} sources (${distinct.join("; ")}) and reading(s) ${unlabeled.join(", ")} carry no source label — a reader could not tell them apart`)
    const labelsOf = new Map<string, Set<string>>()
    for (const p of pts) if (typeof p?.sourceLabel === "string" && p.sourceLabel.trim() && typeof p.source === "string") (labelsOf.get(p.sourceLabel.trim()) ?? labelsOf.set(p.sourceLabel.trim(), new Set()).get(p.sourceLabel.trim())!).add(p.source.trim())
    const shared = [...labelsOf].filter(([, srcs]) => srcs.size > 1).map(([lab]) => lab)
    if (shared.length) refused.push(`the label(s) ${shared.join(", ")} name more than one source`)
  }
  if (refused.length) return { ok: false, refused }
  const sources = distinct.map((source) => ({ source, label: distinct.length > 1 ? String(pts.find((p) => p.source.trim() === source)!.sourceLabel).trim() : null }))
  const first = pts[0].asOf, last = pts[pts.length - 1].asOf
  const attribution = distinct.length === 1
    ? `Source: ${distinct[0]}, ZIP ${series.zip}, readings dated ${first} to ${last}.`
    : `Sources: ${sources.map((x) => `${x.label} = ${x.source}`).join("; ")}. ZIP ${series.zip}, readings dated ${first} to ${last}.`
  return { ok: true, points: pts.map((p) => ({ ...p, source: p.source.trim(), sourceLabel: distinct.length > 1 ? String(p.sourceLabel).trim() : null })), sources, attribution }
}
/** The line a reader sees where the chart is held (the reasons go to the person exporting, not onto the piece). */
export const MARKET_CHART_HELD_LINE = "A market chart appears here once dated, sourced readings for this ZIP are on file."

/** The bound listing's newest analysis, as its recent-sales table prints it (lane ZT2; read by the store at export): its date, the
 *  attribution line of every source represented, and at most five SOLD comparables — each with a sale price, a sale date and a
 *  recorded source, formatted. A comparable missing any of the three is not here. */
export interface DesignCmaFacts {
  asOf: string
  attribution: string
  comps: Array<{ address: string; sold: string; price: string; rooms: string }>
}

/** The tenant's brand kit as the studio reads it (lib/branding/resolve-brand-context.ts resolveBrandContext, mapped). */
export interface DesignBrand {
  brokerageName: string
  displayName: string
  agentName: string | null
  phone: string | null
  website: string | null
  tagline: string | null
  /** The agent's License # line (the responsible licensee), else the office's / brokerage's. */
  licenseLine: string | null
  brokerageLicenseLine: string | null
  primary: string
  secondary: string
  accent: string
  /** The brand kit's OWN approved logo — the only logo an image layer may carry. */
  logoUrl: string | null
  fairHousing: string
  fontFamily: string | null
  /** The sender's MAILABLE postal address (street, city, state and a 5-digit ZIP) from the brokerages row — the same columns and
   *  the same rule the email footer uses (assemble-email.ts senderIdentityFrom). Absent or null = not on file. */
  postalAddress?: string | null
  /** The agent's own bio (agents.bio for the design's owner, read by the store at render). Absent or null = none on file. */
  agentBio?: string | null
}

/** A listing's facts for binding (read under the session's listing scope). `zip` places the market snapshot. */
export interface DesignListingFacts { id: string; address: string | null; city: string | null; state: string | null; price: number | null; beds: number | null; baths: number | null; sqft: number | null; zip?: string | null
  /** The listing record's public remarks (listings.public_remarks) — the words already written for the public. Absent = none. */
  description?: string | null
  /** The open-house date the listing desk set (listings.open_house_event_date, YYYY-MM-DD). Absent = none scheduled. */
  openHouse?: string | null }

// ─── Layers ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Blend modes a layer may use — exactly the ones BOTH renderers draw the same way (SVG mix-blend-mode, which the editor's browser
 *  and the PNG rasteriser honor, and the PDF ExtGState /BM). Round Z, lane ZS. */
export const DESIGN_BLEND_MODES = ["normal", "multiply", "screen", "overlay", "darken", "lighten"] as const
export type DesignBlend = (typeof DESIGN_BLEND_MODES)[number]
export const BLEND_LABEL: Record<DesignBlend, string> = { normal: "Normal", multiply: "Multiply", screen: "Screen", overlay: "Overlay", darken: "Darken", lighten: "Lighten" }
/**
 * Round Z (lane ZS) — every layer can be ROTATED (degrees clockwise about its box center), faded (`opacity`, the whole layer — for a
 * shape, its fill and its outline, which is what a shape's long-standing `opacity` already did to an outline-less shape), blended,
 * and GROUPED (layers sharing a `groupId` select, move, resize and rotate as one; the page's `groups` list names them). The
 * compliance imprint stays upright, full strength, unblended and ungrouped; a QR code stays upright, full strength and unblended
 * (it may travel in a group) — the save refuses otherwise.
 */
interface LayerBase { id: string; name: string; x: number; y: number; w: number; h: number; locked?: boolean; hidden?: boolean; rotation?: number; opacity?: number; blend?: DesignBlend; groupId?: string }
/** One styled run of a text layer's words (round Z, lane ZS). Unset properties take the layer's. The runs' words joined are
 *  EXACTLY the layer's `text` (the save refuses a mismatch), so every reader of `text` — the fair-housing gate, the preview, the
 *  approval's content gate — reads the same words a person sees. */
export interface TextRun { text: string; bold?: boolean; italic?: boolean; size?: number; color?: DesignColor; tracking?: number }
/**
 * THE TWO PRINT FACES (round Z, lane ZT2). Absent `face` = the TEXT face, Inter — every layer drawn before ZT2 keeps it byte for
 * byte. `face: "display"` = the DISPLAY face, Newsreader (SIL OFL 1.1, public/fonts/newsreader — the license beside it): the
 * editorial serif the galleries set their headlines in. Both are measured here on their own advance widths, embedded in the PDF
 * (lib/documents/artifact-pdf.ts), loaded by the editor (@font-face) and, in an export PNG, drawn as the font's own outlines so
 * the raster never depends on what the server's font configuration happens to hold.
 */
export const DESIGN_FACES = ["text", "display"] as const
export type DesignFace = "display"
/** What the editor's Typeface control calls each face — the ONE list and the one spelling. Before (wave 159 round Z, opposite-missing)
 *  the control spelled its own `[["text", "Inter"], ["display", "Serif"]]` while this table said "Inter (text)" / "Newsreader (display
 *  serif)" to nobody: two vocabularies for one choice (CLAUDE.md §6). The control now reads DESIGN_FACES and this table, with the
 *  labels a person already saw; the brand-kit note beside it names Newsreader. */
export const FACE_LABEL: Record<(typeof DESIGN_FACES)[number], string> = { text: "Inter", display: "Serif" }
/** `italic` is the print face slanted (12°) the same way on every surface; `tracking` is extra space after each letter in 1/1000 em. */
interface TextLayer extends LayerBase { kind: "text"; text: string; fontSize: number; bold?: boolean; italic?: boolean; tracking?: number; color: DesignColor; align?: "left" | "center" | "right"; lineHeight?: number; caps?: boolean; runs?: TextRun[]; face?: DesignFace }
/** `lineHeight` (ZT2) lets a field that holds a paragraph — the listing's description, the agent's bio — breathe like body copy;
 *  absent, a field keeps the 1.2 it always had. */
interface FieldLayer extends LayerBase { kind: "field"; field: DesignFieldKey; prefix?: string; fontSize: number; bold?: boolean; italic?: boolean; tracking?: number; color: DesignColor; align?: "left" | "center" | "right"; face?: DesignFace; lineHeight?: number }
/** Rights as the SERVER stamped them from the media record (the client never supplies them). */
export interface DesignImageRights { basis: string; holder: string; credit?: string | null; licenseRef?: string | null; source: "marketing_assets" | "listing_media" | "brand_kit" }
export interface ImageLayer extends LayerBase {
  kind: "image"
  role: "photo" | "logo"
  /** photo: the tenant media record it came from. logo: always null — the logo is the brand kit's. */
  assetRef: { table: "marketing_assets" | "listing_media"; id: string } | null
  /** Display URL (photo: the media record's; logo: "brand:logo"). Re-resolved from the record at export — never trusted. */
  src: string | null
  naturalWidth?: number | null
  naturalHeight?: number | null
  fit: "cover" | "contain"
  /** cover only: 1 = fill, up to 4 = crop in. */
  zoom?: number
  /** cover only: the focal point (0..1) the crop keeps. */
  focusX?: number
  focusY?: number
  /** The frame the photo is cut to (round Z: + rounded corners, ellipse, arch). `maskRadius` is the rounded frame's corner. */
  mask?: DesignMask
  maskRadius?: number
  rights?: DesignImageRights | null
  alt?: string
}
export const IMAGE_MASKS = ["rect", "rounded", "circle", "ellipse", "arch"] as const
export type DesignMask = (typeof IMAGE_MASKS)[number]
export const MASK_LABEL: Record<DesignMask, string> = { rect: "Rectangle", rounded: "Rounded", circle: "Circle", ellipse: "Ellipse", arch: "Arch" }
/** Round Z (lane ZS): + triangle, polygon (3–12 sides), star / burst (4–24 points), arch, line and the double-rule frame. */
const SHAPE_KINDS = ["rect", "ellipse", "band", "rule", "icon", "triangle", "polygon", "star", "arch", "line", "frame"] as const
export type DesignShapeKind = (typeof SHAPE_KINDS)[number]
export const SHAPE_LABEL: Record<DesignShapeKind, string> = { rect: "Rectangle", ellipse: "Ellipse", band: "Curved band", rule: "Rule", icon: "Icon", triangle: "Triangle", polygon: "Polygon", star: "Star", arch: "Arch", line: "Line", frame: "Frame" }
/** A gradient fill (round Z, lane ZS): linear at an angle (0° = left to right, 90° = top to bottom) or radial from a center (0..1 of
 *  the box) with a radius (a multiple of the half diagonal). Stops are brand tokens or #rrggbb, each with its own opacity — so a
 *  photo scrim (brand color → clear) is one shape. Drawn the same in SVG and in the PDF (an axial / radial shading). */
export interface DesignGradient { type: "linear" | "radial"; angle?: number; cx?: number; cy?: number; r?: number; stops: Array<{ at: number; color: DesignColor; opacity?: number }> }
export const DESIGN_ICONS = ["home", "check", "camera", "phone", "mail", "globe", "key", "calendar", "star", "tag", "sparkle", "tools", "box", "pin"] as const
export type DesignIcon = (typeof DESIGN_ICONS)[number]
interface ShapeLayer extends LayerBase { kind: "shape"; shape: DesignShapeKind; fill: DesignColor | null; stroke?: DesignColor | null; strokeWidth?: number; radius?: number; opacity?: number; flip?: boolean; icon?: DesignIcon; gradient?: DesignGradient | null; sides?: number; points?: number; inner?: number; dash?: "solid" | "dashed" | "dotted" }
interface QrLayer extends LayerBase { kind: "qr"; destinationUrl: string | null; scanUrl: string | null; qrCodeId: string | null; slug: string | null }
interface ImprintLayer extends LayerBase { kind: "imprint"; locked: true; disclaimers: DesignDisclaimerKey[]; fontSize: number; color: DesignColor; align?: "left" | "center" }
export type DesignLayer = TextLayer | FieldLayer | ImageLayer | ShapeLayer | QrLayer | ImprintLayer
type DesignLayerKind = DesignLayer["kind"]

interface DesignPage { id: string; name: string; background: DesignColor; layers: DesignLayer[]; groups?: Array<{ id: string; name: string }> }
export interface DesignDocument {
  schema: typeof DESIGN_SCHEMA
  artifactType: DesignArtifactType
  size: DesignSizeKey
  title: string
  pages: DesignPage[]
  /** The record the data fields bind to (null = brand / agent fields only); `issueId` = the newsletter issue
   *  (newsletter_campaigns) whose send record labels a newsletter. */
  bindings: { listingId: string | null; issueId?: string | null }
  template: { id: string; origin: "first-party" | "tenant"; author: string; label: string } | null
}

export const DESIGN_LIMITS = { pages: 24, layersPerPage: 120, textChars: 2000, title: 120, runs: 200, groupsPerPage: 40, gradientStops: 6 } as const

// ─── Text layout on the print face's metrics ─────────────────────────────────────────────────────────────────────────────────

/** Inter (public/fonts/inter, the one print face) advance widths for U+0020..U+007E, in 1/1000 em — read from the font file
 *  through lib/documents/artifact-pdf.ts readTrueTypeFace (scripts/wave159-s-guard.ts re-reads them and holds them equal). */
export const PRINT_FACE_ASCII_ADVANCE: readonly number[] = [281, 288, 466, 633, 642, 982, 644, 300, 365, 365, 501, 662, 288, 460, 288, 360, 631, 407, 610, 618, 646, 593, 620, 566, 619, 620, 288, 302, 662, 662, 662, 511, 966, 690, 654, 730, 722, 601, 590, 746, 743, 269, 571, 672, 565, 903, 753, 765, 639, 765, 644, 642, 646, 744, 690, 985, 682, 679, 629, 365, 360, 365, 471, 456, 323, 562, 612, 571, 612, 583, 370, 613, 591, 242, 242, 549, 242, 876, 591, 600, 612, 612, 376, 528, 327, 591, 562, 818, 546, 562, 552, 426, 333, 426, 662]
const HIGH_ADVANCE: Record<string, number> = { "’": 261, "‘": 261, "“": 440, "”": 440, "–": 500, "—": 1000, "•": 563, "·": 288, "©": 914, "®": 666, "€": 667, "é": 583, "…": 864, "×": 662, "½": 900 }
const PRINT_FACE_ASCENT = 0.969
/** Newsreader (public/fonts/newsreader, the DISPLAY face) advance widths for U+0020..U+007E, in 1/1000 em — read from the font
 *  file through lib/documents/artifact-pdf.ts readTrueTypeFace; scripts/wave159-zt2-guard.ts re-reads them and holds them equal. */
export const DISPLAY_FACE_ASCII_ADVANCE: readonly number[] = [229, 270, 354, 567, 567, 781, 717, 199, 285, 285, 435, 512, 239, 354, 230, 401, 567, 567, 567, 567, 567, 567, 567, 567, 567, 567, 253, 269, 512, 512, 512, 441, 891, 711, 644, 705, 763, 640, 592, 751, 800, 339, 446, 730, 603, 979, 771, 777, 609, 777, 645, 555, 670, 768, 692, 967, 719, 684, 634, 329, 401, 330, 512, 410, 500, 460, 546, 437, 556, 462, 345, 496, 561, 280, 247, 541, 269, 832, 573, 526, 564, 545, 394, 384, 342, 537, 527, 743, 507, 524, 431, 322, 252, 322, 512]
/** @proofSeam the display face's advances past ASCII (the punctuation a headline uses); scripts/wave159-zt2-guard.ts holds each to the file. */
export const DISPLAY_HIGH_ADVANCE: Readonly<Record<string, number>> = { "’": 237, "‘": 236, "“": 411, "”": 412, "–": 521, "—": 686, "•": 413, "·": 247, "©": 819, "®": 549, "€": 567, "é": 462, "…": 641, "×": 512, "½": 788 }
/** The display face's hhea ascent and descent (1470 / 530 of 2000 units): its baseline sits 0.735 em below the box top. */
export const DISPLAY_FACE_ASCENT = 0.735
const DISPLAY_FACE_DESCENT = 0.265
const faceAscent = (face?: DesignFace | null) => (face === "display" ? DISPLAY_FACE_ASCENT : PRINT_FACE_ASCENT)
const faceDescent = (face?: DesignFace | null) => (face === "display" ? DISPLAY_FACE_DESCENT : PRINT_FACE_DESCENT)
/** The SVG font stack each face is drawn with (the editor loads both files by these family names). */
export const faceFamily = (face?: DesignFace | null) => (face === "display" ? "Newsreader, Georgia, serif" : "Inter, sans-serif")
/** The WinAnsi repertoire the embedded print font encodes (artifact-pdf printableText keeps exactly this). */
const CP1252_HIGH = [0x20ac, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, 0x017d, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, 0x017e, 0x0178]
const printable = (cp: number) => (cp >= 32 && cp <= 126) || (cp >= 160 && cp <= 255) || CP1252_HIGH.includes(cp)

/** PURE — text the print face can encode (the editor keeps only this, so the screen never shows a glyph the PDF drops). */
function printableDesignText(s: string): string {
  let out = ""
  for (const ch of String(s ?? "").replace(/\r\n?/g, "\n")) {
    const cp = ch.codePointAt(0) ?? 0
    if (ch === "\n" || printable(cp)) out += ch
    else if (ch === "\t") out += " "
  }
  return out
}
export function advance1000(ch: string, face?: DesignFace | null): number {
  const cp = ch.codePointAt(0) ?? 32
  if (face === "display") return cp >= 32 && cp <= 126 ? DISPLAY_FACE_ASCII_ADVANCE[cp - 32] : DISPLAY_HIGH_ADVANCE[ch] ?? 520
  if (cp >= 32 && cp <= 126) return PRINT_FACE_ASCII_ADVANCE[cp - 32]
  return HIGH_ADVANCE[ch] ?? 600
}
/** PURE — a string's width in page units on a face (absent = the text face). Not exported (round 2, orphan rule): its readers are this
 *  module's line breaker and composers; a proof measures through layoutText, the export every surface already reads. */
function textWidth(s: string, size: number, face?: DesignFace | null): number {
  let u = 0
  for (const ch of s) u += advance1000(ch, face)
  return (u * size) / 1000
}
/** PURE — THE line breaker (greedy on words; an explicit newline breaks; a word wider than the box is broken by characters),
 *  measured on the layer's face (absent = the text face, exactly as before ZT2). */
export function layoutText(text: string, size: number, width: number, face?: DesignFace | null): string[] {
  const out: string[] = []
  for (const para of printableDesignText(text).split("\n")) {
    const words = para.split(/ +/).filter((w) => w.length > 0)
    if (!words.length) { out.push(""); continue }
    let cur = ""
    for (const word of words) {
      const cand = cur ? `${cur} ${word}` : word
      if (textWidth(cand, size, face) <= width) { cur = cand; continue }
      if (cur) out.push(cur)
      if (textWidth(word, size, face) <= width) { cur = word; continue }
      let piece = ""
      for (const ch of word) {
        if (textWidth(piece + ch, size, face) > width && piece) { out.push(piece); piece = ch } else piece += ch
      }
      cur = piece
    }
    out.push(cur)
  }
  return out
}
const lineAdvance = (size: number, lh = 1.25) => size * lh

/** A layout line with its own x (alignment is resolved here once, for every surface). */
interface PlacedLine { text: string; x: number; baseline: number; size: number; bold: boolean; face?: DesignFace }
export function placeLines(lines: string[], box: { x: number; y: number; w: number }, size: number, align: "left" | "center" | "right" = "left", lh = 1.25, bold = false, face?: DesignFace | null): PlacedLine[] {
  return lines.map((t, i) => {
    const tw = textWidth(t, size, face)
    const x = align === "center" ? box.x + (box.w - tw) / 2 : align === "right" ? box.x + box.w - tw : box.x
    return { text: t, x, baseline: box.y + size * faceAscent(face) + i * lineAdvance(size, lh), size, bold, ...(face === "display" ? { face } : {}) }
  })
}

// ─── Rich text (round Z, lane ZS): styled runs on the same face, the same breaker rule, every surface ───────────────────────
//
// A text layer with RUNS (or a layer-wide italic or letter-spacing) is laid out here, character by character, on the print face's
// advance widths plus each character's tracking. The rule is layoutText's — greedy on words, an explicit newline breaks, a word
// wider than the box breaks by characters — and a line takes the height of its largest run. A layer with none of these styles never
// reaches this path: it keeps layoutText / placeLines exactly, so every existing design draws byte-for-byte as before.

/** Synthetic italic: the one face slanted this many degrees — SVG skewX, PDF text-space skew — so screen and print slant alike. */
export const ITALIC_SLANT_DEG = 12
type RichStyle = { bold: boolean; italic: boolean; size: number; color: DesignColor; tracking: number }
type StyledChar = RichStyle & { ch: string }
/** One styled stretch of a laid-out line (absolute page x; `width` includes its letters' tracking). */
export interface RichSegment extends RichStyle { text: string; x: number; width: number }
export interface RichLine { segments: RichSegment[]; baseline: number; size: number; width: number; text: string }
type RichSource = Pick<TextLayer, "text" | "fontSize" | "color" | "x" | "y" | "w"> & { runs?: TextRun[]; bold?: boolean; italic?: boolean; tracking?: number; caps?: boolean; align?: "left" | "center" | "right"; lineHeight?: number; face?: DesignFace }
const clampTracking = (t: unknown) => (typeof t === "number" && Number.isFinite(t) ? Math.max(-200, Math.min(1000, t)) : 0)
/** PURE — does this text or field layer need the rich path (runs, italic or tracking)? */
export function isRichText(l: DesignLayer): boolean {
  if (l.kind === "text") return !!(l.runs && l.runs.length) || !!l.italic || clampTracking(l.tracking) !== 0
  if (l.kind === "field") return !!l.italic || clampTracking(l.tracking) !== 0
  return false
}
/** PURE — a text layer's runs (a plain layer is one run carrying no overrides). */
export function textRunsOf(l: Pick<TextLayer, "text" | "runs">): TextRun[] {
  return l.runs && l.runs.length ? l.runs : [{ text: l.text }]
}
function styledChars(l: RichSource): StyledChar[] {
  const out: StyledChar[] = []
  for (const r of l.runs && l.runs.length ? l.runs : [{ text: l.text }]) {
    const st: RichStyle = { bold: r.bold ?? !!l.bold, italic: r.italic ?? !!l.italic, size: typeof r.size === "number" && r.size > 0 ? r.size : l.fontSize, color: r.color ?? l.color, tracking: clampTracking(r.tracking ?? l.tracking) }
    const t = printableDesignText(l.caps ? String(r.text ?? "").toUpperCase() : String(r.text ?? ""))
    for (const ch of t) out.push({ ...st, ch })
  }
  return out
}
const charW = (c: StyledChar, face?: DesignFace | null) => ((advance1000(c.ch, face) + c.tracking) * c.size) / 1000
const sameStyle = (a: RichStyle, b: RichStyle) => a.bold === b.bold && a.italic === b.italic && a.size === b.size && a.color === b.color && a.tracking === b.tracking
/** PURE — THE rich line breaker and placer. Uniform styles give layoutText's lines; baselines step by each line's own size. */
export function layoutRichText(l: RichSource): RichLine[] {
  const chars = styledChars(l)
  const lh = l.lineHeight ?? 1.25
  const paras: StyledChar[][] = [[]]
  const breaks: StyledChar[] = []
  for (const c of chars) { if (c.ch === "\n") { breaks.push(c); paras.push([]) } else paras[paras.length - 1].push(c) }
  const lines: Array<{ chars: StyledChar[]; empty: RichStyle | null }> = []
  const base: RichStyle = { bold: !!l.bold, italic: !!l.italic, size: l.fontSize, color: l.color, tracking: clampTracking(l.tracking) }
  const width = (cs: StyledChar[]) => cs.reduce((s, c) => s + charW(c, l.face), 0)
  paras.forEach((para, pi) => {
    // words, each with the space that follows it (that space's style joins the next word on the same line)
    const words: Array<{ cs: StyledChar[]; sep: StyledChar | null }> = []
    let cur: StyledChar[] = []
    for (const c of para) {
      if (c.ch === " ") { if (cur.length) { words.push({ cs: cur, sep: c }); cur = [] } else if (words.length && !words[words.length - 1].sep) words[words.length - 1].sep = c }
      else cur.push(c)
    }
    if (cur.length) words.push({ cs: cur, sep: null })
    if (!words.length) { lines.push({ chars: [], empty: breaks[pi - 1] ?? para[0] ?? base }); return }
    let line: StyledChar[] = []
    let lastSep: StyledChar | null = null
    for (const wd of words) {
      const join = line.length ? [lastSep ?? { ...wd.cs[0], ch: " " }] : []
      if (width([...line, ...join, ...wd.cs]) <= l.w) { line = [...line, ...join, ...wd.cs]; lastSep = wd.sep; continue }
      if (line.length) lines.push({ chars: line, empty: null })
      line = []
      if (width(wd.cs) <= l.w) { line = [...wd.cs]; lastSep = wd.sep; continue }
      let piece: StyledChar[] = []
      for (const c of wd.cs) {
        if (width([...piece, c]) > l.w && piece.length) { lines.push({ chars: piece, empty: null }); piece = [c] } else piece.push(c)
      }
      line = piece
      lastSep = wd.sep
    }
    lines.push({ chars: line, empty: null })
  })
  const out: RichLine[] = []
  let top = l.y
  for (const ln of lines) {
    const size = ln.chars.length ? Math.max(...ln.chars.map((c) => c.size)) : (ln.empty ?? base).size
    const lineW = ln.chars.length ? width(ln.chars) - (ln.chars[ln.chars.length - 1].tracking * ln.chars[ln.chars.length - 1].size) / 1000 : 0
    const align = l.align ?? "left"
    let x = align === "center" ? l.x + (l.w - lineW) / 2 : align === "right" ? l.x + l.w - lineW : l.x
    const segments: RichSegment[] = []
    for (const c of ln.chars) {
      const last = segments[segments.length - 1]
      const w = charW(c, l.face)
      if (last && sameStyle(last, c)) { last.text += c.ch; last.width += w } else segments.push({ text: c.ch, x, width: w, bold: c.bold, italic: c.italic, size: c.size, color: c.color, tracking: c.tracking })
      x += w
    }
    out.push({ segments, baseline: top + size * faceAscent(l.face), size, width: lineW, text: ln.chars.map((c) => c.ch).join("") })
    top += size * lh
  }
  return out
}
/** Descender of the print face (1/1000 em ≈ 242): what hangs below the last baseline. */
const PRINT_FACE_DESCENT = 0.242
/** PURE — where a text layer's words end: the last line's baseline (from the box top) and that line's size. */
function textExtent(l: TextLayer): { lastBaseline: number; lastSize: number; lines: number } {
  if (isRichText(l)) {
    const lines = layoutRichText(l)
    if (!lines.length) return { lastBaseline: 0, lastSize: l.fontSize, lines: 0 }
    const last = lines[lines.length - 1]
    return { lastBaseline: last.baseline - l.y, lastSize: last.size, lines: lines.length }
  }
  const lines = layoutText(l.caps ? l.text.toUpperCase() : l.text, l.fontSize, l.w, l.face)
  return { lastBaseline: lines.length ? l.fontSize * faceAscent(l.face) + (lines.length - 1) * lineAdvance(l.fontSize, l.lineHeight ?? 1.25) : 0, lastSize: l.fontSize, lines: lines.length }
}
/** PURE — the height a text layer's words need at its width (top of the box to the last line's descender). */
function textNeededHeight(l: TextLayer): number {
  const e = textExtent(l)
  return e.lines ? e.lastBaseline + e.lastSize * faceDescent(l.face) : 0
}
/**
 * PURE — TEXT FIT: does the box hold its words? A LINE that sits below the box's bottom edge does not fit (the words have wrapped
 * past the box a person drew and run over whatever is under it). Descenders hanging just past a tight box are how type is set and
 * are not flagged. `over` is how far the last baseline sits past the bottom (0 = it fits).
 */
export function textFit(l: TextLayer): { needed: number; over: number; fits: boolean; lines: number } {
  const e = textExtent(l)
  const over = Math.max(0, e.lastBaseline - l.h)
  return { needed: textNeededHeight(l), over, fits: over <= 0.5, lines: e.lines }
}
/** PURE — "Fit text": the largest scale (≤ 1, in half-point steps of the base size) at which the words fit the box. Every run's size
 *  scales with the layer's, so the hierarchy a person set is kept. Returns the layer unchanged when it already fits. */
export function fitTextToBox(l: TextLayer): TextLayer {
  if (textFit(l).fits) return l
  const scaled = (fs: number): TextLayer => {
    const f = fs / l.fontSize
    return { ...l, fontSize: fs, runs: l.runs?.map((r) => (typeof r.size === "number" ? { ...r, size: Math.max(4, Math.round(r.size * f * 2) / 2) } : r)) }
  }
  for (let fs = Math.floor(l.fontSize * 2) / 2 - 0.5; fs >= 4; fs -= 0.5) {
    const c = scaled(fs)
    if (textFit(c).fits) return c
  }
  return scaled(4)
}
/** PURE — STYLE A RANGE of a text layer's characters [start, end) (bold, italic, size, color, tracking; `null` clears an override).
 *  Runs split at the range ends, adjacent runs that end up alike merge, and a layer whose runs all carry no override is plain again.
 *  The words never change, so `text` stays the runs' words joined. */
export function styleTextRange(l: TextLayer, start: number, end: number, style: { bold?: boolean | null; italic?: boolean | null; size?: number | null; color?: DesignColor | null; tracking?: number | null }): TextLayer {
  const a = Math.max(0, Math.min(start, end)), b = Math.min(l.text.length, Math.max(start, end))
  if (b <= a) return l
  const pieces: TextRun[] = []
  let at = 0
  for (const r of textRunsOf(l)) {
    const t = String(r.text ?? "")
    const s = at, e = at + t.length
    at = e
    const cuts = [s, Math.max(s, Math.min(e, a)), Math.max(s, Math.min(e, b)), e]
    for (let i = 0; i < 3; i++) {
      if (cuts[i + 1] <= cuts[i]) continue
      const piece: TextRun = { ...r, text: t.slice(cuts[i] - s, cuts[i + 1] - s) }
      if (i === 1) { const bag = piece as unknown as Record<string, unknown>; for (const [key, v] of Object.entries(style) as Array<[keyof TextRun, unknown]>) { if (v === undefined) continue; if (v === null) delete bag[key]; else bag[key] = v } }
      pieces.push(piece)
    }
  }
  return withRuns(l, pieces)
}
/** PURE — normalise runs onto a layer: merge alike neighbours, drop empty runs, and go plain when no run carries an override. */
function withRuns(l: TextLayer, runs: TextRun[]): TextLayer {
  const keyOf = (r: TextRun) => JSON.stringify([r.bold ?? null, r.italic ?? null, r.size ?? null, r.color ?? null, r.tracking ?? null])
  const merged: TextRun[] = []
  for (const r of runs) {
    if (!r.text) continue
    const last = merged[merged.length - 1]
    if (last && keyOf(last) === keyOf(r)) last.text += r.text
    else merged.push({ ...r })
  }
  const text = merged.map((r) => r.text).join("")
  const plain = merged.every((r) => keyOf(r) === keyOf({ text: "" }))
  const { runs: _drop, ...rest } = l
  void _drop
  return plain ? { ...rest, text } : { ...rest, text, runs: merged }
}
/** PURE — RE-WORD a styled layer, keeping every run's style: the words a person kept keep their runs, and typed words take the
 *  style of the character before them (or after, at the very start). */
export function retextRuns(l: TextLayer, next: string): TextLayer {
  const old = l.text
  if (next === old) return l
  if (!l.runs || !l.runs.length) return { ...l, text: next }
  let p = 0
  while (p < old.length && p < next.length && old[p] === next[p]) p++
  let s = 0
  while (s < old.length - p && s < next.length - p && old[old.length - 1 - s] === next[next.length - 1 - s]) s++
  const styleAt = (i: number): TextRun => { let at = 0; for (const r of l.runs!) { if (i < at + r.text.length) return r; at += r.text.length } return l.runs![l.runs!.length - 1] }
  const chars: TextRun[] = []
  for (let i = 0; i < p; i++) chars.push({ ...styleAt(i), text: old[i] })
  const insStyle = p > 0 ? styleAt(p - 1) : styleAt(old.length - s)
  for (const ch of next.slice(p, next.length - s)) chars.push({ ...insStyle, text: ch })
  for (let i = old.length - s; i < old.length; i++) chars.push({ ...styleAt(i), text: old[i] })
  return withRuns(l, chars)
}

// ─── Resolution: colors, fields, imprint ───────────────────────────────────────────────────────────────────────────────────

const HEX = /^#[0-9a-fA-F]{6}$/
export function resolveColor(c: DesignColor | null | undefined, brand: Pick<DesignBrand, "primary" | "secondary" | "accent">): string | null {
  if (!c) return null
  switch (c) {
    case "brand:primary": return HEX.test(brand.primary) ? brand.primary : "#102946"
    case "brand:secondary": return HEX.test(brand.secondary) ? brand.secondary : "#345cdd"
    case "brand:accent": return HEX.test(brand.accent) ? brand.accent : "#187995"
    case "ink": return "#12223a"
    case "paper": return "#f7f8fa"
    case "muted": return "#5b6474"
    case "white": return "#ffffff"
    default: return HEX.test(c) ? c.toLowerCase() : null
  }
}
export const isDesignColor = (v: unknown): v is DesignColor => typeof v === "string" && ((BRAND_COLOR_TOKENS as readonly string[]).includes(v) || HEX.test(v))

const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`
/** PURE — a bound field's value, or null when the record does not carry it (the export refuses — or, for a SOURCED field, prints
 *  it blank; nothing is invented). `facts` = the issue and market reading the server read for this render. */
export function resolveField(field: DesignFieldKey, brand: DesignBrand, listing: DesignListingFacts | null, facts: DesignBoundFacts | null = null): string | null {
  const v = (x: unknown) => (typeof x === "string" && x.trim() ? x.trim() : null)
  const m = facts?.market ?? null
  switch (field) {
    case "brokerage.postal_address": return v(brand.postalAddress)
    case "issue.label": return v(facts?.issue?.label)
    case "market.active_listings": return v(m?.figures.active_listings)
    case "market.new_listings_30d": return v(m?.figures.new_listings_30d)
    case "market.median_asking_price": return v(m?.figures.median_asking_price)
    case "market.avg_days_on_market": return v(m?.figures.avg_days_on_market)
    // The source line exists only when the reading carried at least one figure — a source under four blanks would vouch for nothing.
    case "market.source": return m && Object.values(m.figures).some((x) => v(x)) && v(m.source) && v(m.asOf) ? `Source: ${m.source}, ZIP ${m.zip}, as of ${m.asOf}.` : null
    case "market.chart": { const vd = marketSeriesVerdict(facts?.marketSeries ?? null); return vd.ok ? `${facts!.marketSeries!.label}: ${vd.points.map((p) => `${p.asOf} ${seriesValue(p.value, facts!.marketSeries!.unit)}`).join(" · ")}. ${vd.attribution}` : null }
    case "cma.addresses": return cmaColumn(facts, (c) => c.address)
    case "cma.sold_dates": return cmaColumn(facts, (c) => c.sold)
    case "cma.sale_prices": return cmaColumn(facts, (c) => c.price)
    case "cma.rooms": return cmaColumn(facts, (c) => c.rooms)
    case "cma.source": return cmaSourceLine(facts)
    // the record-shaped fields read as plain lines where a surface wants words (the field list, a search); they DRAW through
    // expandDesignLayers — one row per sale, the issue's verified card
    case "cma.sales": return cmaColumn(facts, (c) => `${c.address} · sold ${c.sold} · ${c.price}`)
    case "issue.event": { const e = facts?.editorial?.event; return e && v(e.title) && /^\d{4}-\d{2}-\d{2}$/.test(e.date) ? `${e.title.trim()} · ${eventWhen(e.date, e.endDate)} · ${e.place}` : null }
    case "issue.spotlight": { const sp = facts?.editorial?.spotlight; return sp && v(sp.address) && v(sp.price) ? `${sp.address.trim()} · ${sp.price}` : null }
    case "agent.name": return v(brand.agentName)
    case "agent.phone": return v(brand.phone)
    case "agent.license": return v(brand.licenseLine)
    case "brokerage.name": return v(brand.brokerageName)
    case "brand.display_name": return v(brand.displayName)
    case "brand.website": return v(brand.website)
    case "brand.tagline": return v(brand.tagline)
    case "listing.address": return listing ? v(listing.address) : null
    case "listing.city_state": return listing ? v([listing.city, listing.state].filter(Boolean).join(", ")) : null
    case "listing.price": return listing && listing.price != null && listing.price > 0 ? money(listing.price) : null
    case "listing.beds": return listing && listing.beds != null ? `${listing.beds} bed${listing.beds === 1 ? "" : "s"}` : null
    case "listing.baths": return listing && listing.baths != null ? `${listing.baths} bath${listing.baths === 1 ? "" : "s"}` : null
    case "listing.sqft": return listing && listing.sqft != null && listing.sqft > 0 ? `${Math.round(listing.sqft).toLocaleString("en-US")} sq ft` : null
    case "listing.description": return listing ? v(listing.description?.replace(/\s+/g, " ")) : null
    case "agent.bio": return v(brand.agentBio?.replace(/\s+/g, " "))
    case "listing.open_house": return listing && listing.openHouse && /^\d{4}-\d{2}-\d{2}$/.test(listing.openHouse) ? new Date(`${listing.openHouse}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" }) : null
  }
}
/** The recent sales' source line: the attribution of every source represented and the analysis date (null with no sourced sale). */
function cmaSourceLine(facts: DesignBoundFacts | null): string | null {
  const c = facts?.cma, a = typeof c?.attribution === "string" ? c.attribution.trim() : ""
  return c && c.comps.length && typeof c.asOf === "string" && c.asOf.trim() ? `${a ? `${a}${/[.!?]$/.test(a) ? "" : "."} ` : ""}Recorded sale prices from the analysis of ${c.asOf.trim()}, each with its date and source.` : null
}
/** An event's day, read from its exact date (YYYY-MM-DD; a multi-day event names its last day). */
function eventWhen(date: string, end: string | null): string {
  const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })
  return end && /^\d{4}-\d{2}-\d{2}$/.test(end) && end !== date ? `${day(date)} to ${day(end)}` : day(date)
}
/** One recent-sales column, a line per sale (null with no sourced sale — the column prints blank). */
const cmaColumn = (facts: DesignBoundFacts | null, pick: (c: DesignCmaFacts["comps"][number]) => string): string | null => {
  const rows = facts?.cma?.comps ?? []
  return rows.length ? rows.map((c) => pick(c).replace(/\s+/g, " ").trim() || "—").join("\n") : null
}
const CMA_HELD_LINE = "No recent sale with a recorded price, date and source is on file for this listing's analysis, so none is shown here."
const SMALL = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"]
const countWord = (n: number) => (Number.isInteger(n) && n >= 0 && n < 10 ? SMALL[n] : String(n))
/** PURE — the HELD line of a paragraph field: words built only from facts on file, said plainly; null when the field is not
 *  held, or a listing field has no listing bound (that export refuses — bind the listing first). Not exported (round 2, orphan
 *  rule): its one reader is fieldShown below, the reading every surface uses — a proof reads the held line through fieldShown. */
function heldFieldText(field: DesignFieldKey, brand: DesignBrand, listing: DesignListingFacts | null): string | null {
  const v = (x: unknown) => (typeof x === "string" && x.trim() ? x.trim() : null)
  const agent = v(brand.agentName), phone = v(brand.phone), who = v(brand.displayName) ?? v(brand.brokerageName)
  if (field === "listing.description") {
    if (!listing) return null
    const parts: string[] = []
    if (listing.beds != null && listing.beds > 0) parts.push(`${countWord(listing.beds)} bedroom${listing.beds === 1 ? "" : "s"}`)
    if (listing.baths != null && listing.baths > 0) parts.push(`${countWord(listing.baths)} bath${listing.baths === 1 ? "" : "s"}`)
    if (listing.sqft != null && listing.sqft > 0) parts.push(`${Math.round(listing.sqft).toLocaleString("en-US")} square feet`)
    const place = v([listing.city, listing.state].filter(Boolean).join(", "))
    const facts = parts.length ? `${parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0]}${place ? ` in ${place}` : ""}.` : ""
    const ask = `Ask ${agent ?? "us"} for the full description, the disclosures and a private showing.`
    return `${facts ? facts.charAt(0).toUpperCase() + facts.slice(1) + " " : ""}${ask}`
  }
  // no sourced sale on file: the table says so instead of standing empty without a word
  if (field === "cma.source") return CMA_HELD_LINE
  // no date on the listing: an invitation that claims no day and no hour
  if (field === "listing.open_house") return listing ? "Come in and look around" : null
  if (field === "agent.bio") {
    if (!agent) return null
    return `${agent}${who ? ` works with ${who}` : " is your agent"}.${phone ? ` Call or text ${phone} to talk through your plans.` : ""}`
  }
  return null
}
/**
 * PURE — WHAT A FIELD PRINTS, the one reading every surface uses (editor, PNG, PDF, the print check): the record's value with the
 * layer's prefix; for a paragraph field with nothing on the record, its HELD line; and a paragraph cut to the whole sentences
 * its box holds (a sentence that cannot fit alone is cut at a word, with an ellipsis). null = nothing to print.
 */
export function fieldShown(l: Pick<FieldLayer, "field" | "prefix" | "fontSize" | "w" | "h" | "face" | "lineHeight">, brand: DesignBrand, listing: DesignListingFacts | null, facts: DesignBoundFacts | null = null): { text: string; held: boolean; cut: boolean } | null {
  const value = resolveField(l.field, brand, listing, facts)
  const held = !value && DESIGN_HELD_FIELDS.has(l.field) ? heldFieldText(l.field, brand, listing) : null
  const raw = value ?? held
  if (!raw) return null
  const text = `${l.prefix ?? ""}${raw}`
  if (!DESIGN_HELD_FIELDS.has(l.field)) return { text, held: false, cut: false }
  const fs = l.fontSize, lh = l.lineHeight ?? 1.2
  const fits = (s: string) => {
    const n = layoutText(s, fs, l.w, l.face).length
    return fs * faceAscent(l.face) + (n - 1) * fs * lh <= l.h + 0.01 && n * fs * lh - (lh - 1) * fs <= l.h + 0.5
  }
  if (fits(text)) return { text, held: !value, cut: false }
  const sentences = text.match(/[^.!?]+[.!?]+["”’)]*\s*|[^.!?]+$/g) ?? [text]
  let out = ""
  for (const sn of sentences) { const cand = (out + sn).trim(); if (fits(cand)) out = cand + " "; else break }
  if (out.trim()) return { text: out.trim(), held: !value, cut: true }
  const words = text.split(/\s+/)
  let w = ""
  for (const wd of words) { const cand = w ? `${w} ${wd}` : wd; if (fits(`${cand}…`)) w = cand; else break }
  return w ? { text: `${w.replace(/[,;:]$/, "")}…`, held: !value, cut: true } : null
}

// ═══ ROUND 2 (ZT2) — RECORD-SHAPED FIELDS ═════════════════════════════════════════════════════════════════════════════════
//
// WHY. The analysis slide drew FIVE ruled rows whatever the record held, so an analysis with two sales printed two sales over three
// blank rules (integrator review, round 2: "reads unfinished — the table must collapse to the comps that exist or show a designed
// held state, never blank rows"). A record-shaped field draws the RECORD: one row per sale and the strip that places each by its
// recorded price; the issue's verified event card or listing card — or ONE designed held state. expandDesignLayers is the one
// expansion, read by pageSvg (the editor and the PNG), the store's PDF and the print check, so the three cannot disagree. Nothing is
// computed beyond order and position: no median, no average, no estimate, and no figure for the seller's own home.
const COMPOSITE_FIELDS: ReadonlySet<DesignFieldKey> = new Set(["cma.sales", "issue.event", "issue.spotlight", "market.chart"])
const isComposite = (l: DesignLayer): l is FieldLayer => !!l && l.kind === "field" && COMPOSITE_FIELDS.has(l.field)

/** PURE — a page's layers with every visible record-shaped field drawn as the plain layers it prints (their ids are `<layer
 *  id>.<part>` — a stored id never carries a dot — so a finding on a part names the layer the agent placed). A page without one
 *  comes back unchanged. */
export function expandDesignLayers(layers: readonly DesignLayer[], brand: DesignBrand, listing: DesignListingFacts | null, facts: DesignBoundFacts | null, print = true): DesignLayer[] {
  if (!layers.some((l) => isComposite(l) && !l.hidden)) return layers as DesignLayer[]
  // no part is set smaller than the print check allows on the piece (6 pt on paper, 14 px on a screen)
  const floor = print ? PRINT_TEXT_MIN_PT : SCREEN_TEXT_MIN_PX
  return layers.flatMap((l) => (isComposite(l) && !l.hidden ? (l.field === "cma.sales" ? cmaSalesLayers(l, facts, floor) : l.field === "market.chart" ? marketChartLayers(l, facts, floor) : l.field === "issue.event" ? issueEventLayers(l, facts, floor) : issueSpotlightLayers(l, brand, listing, facts, floor)) : [l]))
}
/** The plain parts of one record-shaped layer: a text part's height is the lines it takes in its width (it never overflows). */
function partsOf(l: FieldLayer, floor: number) {
  const id = (k: string) => `${l.id}.${k.replace(/[^A-Za-z0-9]+/g, "-")}`, nm = (k: string) => `${l.name}: ${k}`.slice(0, 60)
  const t = (k: string, text: string, x: number, y: number, w: number, size0: number, o: Partial<TextLayer> = {}): TextLayer => {
    const size = Math.max(floor, size0), lh = o.lineHeight ?? 1.25, n = Math.max(1, layoutText(o.caps ? text.toUpperCase() : text, size, w, o.face).length)
    return { kind: "text", id: id(k), name: nm(k), text, x, y, w, h: n * size * lh, fontSize: size, color: "ink", align: "left", ...o }
  }
  const s = (k: string, shape: ShapeLayer["shape"], x: number, y: number, w: number, h: number, fill: DesignColor | null, o: Partial<ShapeLayer> = {}): ShapeLayer => ({ kind: "shape", id: id(k), name: nm(k), shape, x, y, w, h, fill, ...o })
  return { t, s }
}
/** One line in a width: the words, or as many as fit with an ellipsis (a record's address never wraps into the next row). */
function oneLine(text: string, size: number, w: number, face?: DesignFace | null): string {
  const s = text.replace(/\s+/g, " ").trim()
  if (textWidth(s, size, face) <= w) return s
  let out = s
  while (out.length > 1 && textWidth(`${out}…`, size, face) > w) out = out.slice(0, -1)
  return `${out.trimEnd()}…`
}
/** Whole sentences that fit a box (a held sentence the record supplied can be longer than the box the template gave it). */
function fitSentences(text: string, size: number, w: number, maxH: number, lh: number): string {
  const fits = (t: string) => layoutText(t, size, w).length * size * lh - (lh - 1) * size <= maxH + 0.5
  if (fits(text)) return text
  let out = ""
  for (const sn of text.match(/[^.!?]+[.!?]+\s*|[^.!?]+$/g) ?? [text]) { const c = (out + sn).trim(); if (fits(c)) out = `${c} `; else break }
  return out.trim() || oneLine(text, size, w)
}
/** THE HELD STATE of a record-shaped field: a small tag and the sentence a reader sees, centered in the box. */
function heldNoteLayers(l: FieldLayer, sentence: string, floor: number): DesignLayer[] {
  const { t } = partsOf(l, floor)
  const FS = l.fontSize, tagFs = Math.max(7, FS * 0.72), gap = FS * 0.45
  const tag = t("held tag", NEWSLETTER_COPY.held.tag, l.x, 0, l.w, tagFs, { bold: true, caps: true, color: "brand:primary" })
  const room = Math.max(FS, l.h - tag.h - gap)
  const body = t("held line", fitSentences(sentence, Math.max(floor, FS * 0.95), l.w, room, 1.35), l.x, 0, l.w, FS * 0.95, { color: "muted", lineHeight: 1.35 })
  const y0 = l.y + Math.max(0, (l.h - (tag.h + gap + body.h)) / 2)
  return [{ ...tag, y: y0 }, { ...body, y: y0 + tag.h + gap }]
}
/** A series value as the chart prints it (whole days, whole dollars, whole counts). */
function seriesValue(v: number, unit: DesignMarketSeries["unit"]): string {
  const r = Math.round(v).toLocaleString("en-US")
  return unit === "usd" ? `$${r}` : unit === "days" ? `${r} days` : r
}
const SERIES_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
/** THE MARKET CHART (Z03) — the CONTRACT runs first (marketSeriesVerdict): a refused series composes NO bar and prints the held
 *  line. A series it passes draws its measure, one bar per reading scaled to the largest, each bar's value above it and its as-of
 *  day (and source label, when the series mixes sources) under it, and the source line at the foot. */
function marketChartLayers(l: FieldLayer, facts: DesignBoundFacts | null, floor: number): DesignLayer[] {
  const series = facts?.marketSeries ?? null
  const vd = marketSeriesVerdict(series)
  if (!vd.ok || !series) return heldNoteLayers(l, MARKET_CHART_HELD_LINE, floor)
  const { t, s } = partsOf(l, floor)
  const FS = l.fontSize, x = l.x, w = l.w, n = vd.points.length
  const head = t("measure", oneLine(series.label, FS * 0.72, w), x, l.y, w, FS * 0.72, { bold: true, caps: true, color: "muted" })
  const src = t("source", vd.attribution, x, 0, w, FS * 0.68, { color: "muted", lineHeight: 1.3 })
  const monthsDistinct = new Set(vd.points.map((p) => p.asOf.slice(0, 7))).size === n
  const dayLabel = (d: string) => (monthsDistinct ? `${SERIES_MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}` : `${SERIES_MONTHS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}`)
  const gap = Math.max(4, Math.min(FS * 0.8, w / (n * 5))), bw = (w - gap * (n - 1)) / n
  const valFs = Math.max(floor, Math.min(FS * 0.8, bw / 4)), dayFs = Math.max(floor, Math.min(FS * 0.68, bw / 4.5))
  const top = l.y + head.h + FS * 0.6 + valFs * 1.4
  const foot = l.y + l.h - src.h - FS * 0.5 - dayFs * (series && vd.sources.length > 1 ? 2.6 : 1.4)
  const barH = Math.max(FS, foot - top), max = Math.max(...vd.points.map((p) => p.value), 1)
  const out: DesignLayer[] = [head, s("baseline", "rect", x, foot, w, 1.5, "muted", { opacity: 0.5 })]
  vd.points.forEach((p, i) => {
    const bx = x + i * (bw + gap), h = Math.max(2, (p.value / max) * barH), by = foot - h
    out.push(
      s(`bar ${i + 1}`, "rect", bx, by, bw, h, i === n - 1 ? "brand:primary" : "brand:accent", { radius: Math.min(6, bw / 6) }),
      t(`value ${i + 1}`, oneLine(seriesValue(p.value, series.unit), valFs, bw), bx, by - valFs * 1.35, bw, valFs, { bold: true, align: "center" }),
      t(`as of ${i + 1}`, oneLine(dayLabel(p.asOf), dayFs, bw), bx, foot + dayFs * 0.4, bw, dayFs, { color: "muted", align: "center" }),
      ...(p.sourceLabel ? [t(`source label ${i + 1}`, oneLine(p.sourceLabel, dayFs, bw), bx, foot + dayFs * 1.6, bw, dayFs, { color: "muted", align: "center", bold: true })] : []),
    )
  })
  out.push({ ...src, y: l.y + l.h - src.h })
  return out
}
/** The sentence lane ZN's writer stored for a held module, else the studio's own held sentence for the section. */
const heldFor = (facts: DesignBoundFacts | null, module: string, fallback: string) => {
  const h = facts?.editorial?.held?.find((x) => x && x.module === module && typeof x.sentence === "string" && x.sentence.trim())
  return h ? h.sentence.trim() : fallback
}

/** THE RECENT SALES — a list exactly as long as the record (each row: its number, the address, the sale date and rooms, the
 *  recorded price), the strip that places each numbered sale by its recorded price (relative position only — no figure is printed
 *  twice and none is computed), and the source line. No sourced sale: one designed held panel, never blank rows. */
function cmaSalesLayers(l: FieldLayer, facts: DesignBoundFacts | null, floor: number): DesignLayer[] {
  const { t, s } = partsOf(l, floor)
  const C = FAMILY_COPY.market
  const comps = facts?.cma?.comps ?? []
  const FS = l.fontSize, x = l.x, w = l.w
  if (!comps.length) {
    // the panel fills the box and its words sit at its optical center (a held state is a designed page, not a gap)
    const PH = Math.max(FS * 10, l.h - FS), y0 = l.y, pad = FS * 1.6, tx = x + pad + 22, bw = Math.min(w * 0.56, w - 2 * pad)
    const label0 = t("held label", C.cmaHeldEyebrow, tx, 0, bw, FS * 0.68, { bold: true, caps: true, color: "brand:primary" })
    const title0 = t("held title", C.cmaHeldTitle, tx, 0, bw, FS * 1.8, { face: "display", color: "ink" })
    const body0 = t("held line", CMA_HELD_LINE, tx, 0, bw, FS * 0.95, { color: "muted", lineHeight: 1.4 })
    const top = y0 + Math.max(pad, (PH - (label0.h + title0.h + body0.h + FS * 1.1)) / 2 - FS * 0.4)
    const label = { ...label0, y: top }, title = { ...title0, y: top + label0.h + FS * 0.55 }, body = { ...body0, y: top + label0.h + title0.h + FS * 1.1 }
    // the strip the sales will fill, drawn in outline: where the record goes, said without a word of instruction
    const gx = x + w * 0.66, gw = w - (gx - x) - pad, gy = y0 + PH / 2, D = FS * 1.35
    return [s("held panel", "rect", x, y0, w, PH, "brand:primary", { opacity: 0.06, radius: 16 }), s("held bar", "rect", x + pad, top, 4, body.y + body.h - top, "brand:accent"),
      label, title, body, s("held track", "rect", gx, gy - 1, gw, 2, "muted", { opacity: 0.35 }),
      ...[0.1, 0.42, 0.58, 0.9].map((f, i) => s(`held dot ${i + 1}`, "ellipse", gx + f * (gw - D), gy - D / 2, D, D, "white", { stroke: "brand:primary", strokeWidth: 1.5, dash: "dashed" }))]
  }
  const n = comps.length
  const G = Math.round(FS * 1.9), CW = Math.round(Math.min(w * 0.36, FS * 23)), TW = w - CW - G
  const HH = Math.round(FS * 1.7), MK = FS * 1.5, ROW = Math.max(FS * 3.3, ((n === 1 ? FS * 8.6 : FS * 13.6) - HH) / n), CH = HH + n * ROW
  const src = cmaSourceLine(facts) ?? ""
  const srcFs = FS * 0.8
  // the list starts where the box starts (under the heading); a short record leaves its room at the foot, never above the list
  const y0 = l.y
  const PFS = FS * 1.42, PW = Math.max(...comps.map((c) => textWidth(c.price, PFS, "display"))) + 6
  const ax = x + MK + 16, aw = TW - (MK + 16) - PW - 18
  const out: DesignLayer[] = [
    t("head sale", C.cmaHeadSale, ax, y0, aw, FS * 0.68, { bold: true, caps: true, color: "muted" }),
    t("head price", C.cmaHeadPrice, x + TW - PW - 40, y0, PW + 40, FS * 0.68, { bold: true, caps: true, color: "muted", align: "right" }),
    s("head rule", "rect", x, y0 + HH - 2, TW, 2, "brand:primary"),
  ]
  comps.forEach((c, i) => {
    const ry = y0 + HH + i * ROW, cy = ry + ROW / 2, y1 = cy - (FS * 1.25 + FS * 0.74) / 2
    const rooms = c.rooms && c.rooms !== "—" ? ` · ${c.rooms}` : ""
    out.push(s(`mark ${i + 1}`, "ellipse", x, cy - MK / 2, MK, MK, "brand:primary"),
      t(`mark number ${i + 1}`, String(i + 1), x, cy - FS * 0.72 * 0.61, MK, FS * 0.72, { bold: true, color: "white", align: "center" }),
      t(`sale ${i + 1}`, oneLine(c.address, FS, aw * 0.96), ax, y1, aw, FS, { bold: true }),
      t(`sold ${i + 1}`, oneLine(`Sold ${c.sold}${rooms}`, FS * 0.74, aw), ax, y1 + FS * 1.25, aw, FS * 0.74, { color: "muted" }),
      t(`price ${i + 1}`, c.price, x + TW - PW, cy - PFS * 0.4, PW, PFS, { face: "display", color: "brand:primary", align: "right" }),
      s(`rule ${i + 1}`, "rect", ax, ry + ROW - 0.5, TW - (ax - x), 1, "muted", { opacity: 0.35 }))
  })
  // the strip: each sale's dot at its recorded price between the lowest and the highest (an equal price shares the center)
  const cx = x + TW + G, P = FS * 1.45, ix = cx + P, iw = CW - 2 * P
  const head = t("strip label", n === 1 ? C.cmaOneEyebrow : C.cmaStripEyebrow, ix, y0 + P, iw, FS * 0.68, { bold: true, caps: true, color: "white" })
  const count = t("strip count", `${countWord(n).charAt(0).toUpperCase()}${countWord(n).slice(1)} recorded sale${n === 1 ? "" : "s"}`, ix, head.y + head.h + FS * 0.4, iw, FS * 1.7, { face: "display", color: "white" })
  const cap = t("strip caption", n === 1 ? C.cmaOneCaption : C.cmaStripCaption, ix, count.y + count.h + FS * 0.3, iw, FS * 0.74, { color: "white", lineHeight: 1.35 })
  out.push(s("strip card", "rect", cx, y0, CW, CH, "brand:primary", { radius: 14 }), head, count, cap)
  const price = (c: { price: string }) => Number(c.price.replace(/[^0-9.]/g, "")) || 0
  const lo = Math.min(...comps.map(price)), hi = Math.max(...comps.map(price))
  const D = FS * 1.35, spread = n > 1 && hi > lo
  const px = (p: number) => (spread ? ix + D / 2 + ((p - lo) / (hi - lo)) * (iw - D) : ix + iw / 2)
  // two sales whose dots would touch stack upward, one level each (positions only — never a second printed figure)
  const placed: Array<{ i: number; x: number; lv: number }> = []
  comps.map((c, i) => ({ i, x: px(price(c)) })).sort((a, b) => a.x - b.x).forEach(({ i, x: dx }) => {
    let lv = 0
    while (placed.some((p) => p.lv === lv && Math.abs(p.x - dx) < D + 3)) lv++
    placed.push({ i, x: dx, lv })
  })
  const levels = Math.max(...placed.map((p) => p.lv)) + 1
  const endsH = spread ? FS * 0.5 + Math.max(floor, FS * 0.7) * 1.25 : 0, block = levels * D + (levels - 1) * 4 + endsH
  const free0 = cap.y + cap.h, free1 = y0 + CH - P
  const ty = free0 + Math.max(FS * 0.6, (free1 - free0 - block) / 2) + (levels - 1) * (D + 4) + D / 2
  out.push(s("strip track", "rect", ix, ty - 1, iw, 2, "white", { opacity: 0.35 }))
  if (spread) out.push(s("strip band", "rect", px(lo), ty - 4, px(hi) - px(lo), 8, "white", { opacity: 0.3, radius: 4 }))
  for (const { i, x: dx, lv } of placed) {
    const dy = ty - lv * (D + 4)
    out.push(s(`strip dot ${i + 1}`, "ellipse", dx - D / 2, dy - D / 2, D, D, "white"),
      t(`strip number ${i + 1}`, String(i + 1), dx - D / 2, dy - FS * 0.66 * 0.61, D, FS * 0.66, { bold: true, color: "brand:primary", align: "center" }))
  }
  if (spread) {
    const ey = ty + D / 2 + FS * 0.5
    out.push(t("strip low", C.cmaStripLow, ix, ey, iw / 2, FS * 0.7, { color: "white" }), t("strip high", C.cmaStripHigh, ix + iw / 2, ey, iw / 2, FS * 0.7, { color: "white", align: "right" }))
  }
  if (src) out.push(t("source", src, x, y0 + CH + FS * 0.9, w, srcFs, { color: "muted", lineHeight: 1.35 }))
  return out
}
/** THE ISSUE'S EVENT — the verified event lane ZN's writer planned (its exact day, place and public source), or its held sentence. */
function issueEventLayers(l: FieldLayer, facts: DesignBoundFacts | null, floor: number): DesignLayer[] {
  const e = facts?.editorial?.event
  if (!e || typeof e.title !== "string" || !e.title.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(String(e.date))) return heldNoteLayers(l, heldFor(facts, "local_event", NEWSLETTER_COPY.held.local_event), floor)
  const { t, s } = partsOf(l, floor)
  const FS = l.fontSize, IC = FS * 2.1, tx = l.x + IC + 10, tw = l.w - IC - 10
  const title = t("event", e.title.trim(), tx, 0, tw, FS * 1.15, { bold: true, color: "brand:primary" })
  const when = t("event day", eventWhen(e.date, e.endDate), tx, 0, tw, FS * 0.95)
  const place = t("event place", String(e.place ?? "").trim(), tx, 0, tw, FS * 0.95, { color: "muted" })
  const source = t("event source", `Source: ${String(e.sourceName ?? "").trim()}`, tx, 0, tw, Math.max(7, FS * 0.8), { color: "muted" })
  const parts = [title, when, place, source].filter((p) => p.text.replace(/^Source: $/, "").trim())
  const total = parts.reduce((a, p) => a + p.h + FS * 0.2, -FS * 0.2)
  let y = l.y + Math.max(0, (l.h - total) / 2)
  const out: DesignLayer[] = [s("event icon", "icon", l.x, y, IC, IC, null, { icon: "calendar", stroke: "brand:accent", strokeWidth: 1.6 })]
  for (const p of parts) { out.push({ ...p, y }); y += p.h + FS * 0.2 }
  return out
}
/** THE ISSUE'S LISTING — the spotlight lane ZN's writer verified (the author's own active listing, its current price and the
 *  brokerage's representation), or its held sentence; the same listing the design already features is never printed twice. */
function issueSpotlightLayers(l: FieldLayer, brand: DesignBrand, listing: DesignListingFacts | null, facts: DesignBoundFacts | null, floor: number): DesignLayer[] {
  const sp = facts?.editorial?.spotlight
  if (!sp || typeof sp.address !== "string" || !sp.address.trim() || typeof sp.price !== "string" || !sp.price.trim()) return heldNoteLayers(l, heldFor(facts, "active_listing", NEWSLETTER_COPY.held.new_listings), floor)
  if (listing && sp.listingId === listing.id) return heldNoteLayers(l, NEWSLETTER_COPY.held.spotlightShown, floor)
  const { t } = partsOf(l, floor)
  const FS = l.fontSize, lw = l.w * 0.58, rx = l.x + lw + 12, rw = l.w - lw - 12
  const addr = t("listing", sp.address.trim(), l.x, l.y, lw, FS * 1.2, { bold: true, color: "brand:primary" })
  const city = t("listing city", String(sp.cityLine ?? "").trim() || " ", l.x, addr.y + addr.h + 2, lw, FS * 0.95, { color: "muted" })
  const specs = t("listing facts", String(sp.specs ?? "").trim() || " ", l.x, city.y + city.h + 2, lw, FS * 0.95)
  const price = t("listing price", sp.price.trim(), rx, l.y, rw, FS * 1.9, { face: "display", color: "brand:primary", align: "right" })
  const rep = t("listing representation", String(sp.representation ?? `Listed by ${brand.brokerageName}`).trim(), rx, price.y + price.h + 2, rw, Math.max(7, FS * 0.8), { color: "muted", align: "right" })
  return [addr, city, specs, price, rep].filter((p) => p.text.trim())
}

/** PURE — the imprint's words: the brokerage of record (and the brand name it trades as), the License # lines, the fair-housing
 *  line, then the type's disclaimers. Derived from the brand kit every time; never stored, never typed. */
function imprintText(layer: Pick<ImprintLayer, "disclaimers">, brand: DesignBrand): string {
  const who = [brand.displayName && brand.displayName !== brand.brokerageName ? `${brand.displayName}, brokered by ${brand.brokerageName}` : brand.brokerageName, brand.agentName, brand.licenseLine, brand.brokerageLicenseLine && brand.brokerageLicenseLine !== brand.licenseLine ? brand.brokerageLicenseLine : null, brand.phone]
    .filter((x) => typeof x === "string" && x.trim()).join(" · ")
  const fh = brand.fairHousing && /equal housing/i.test(brand.fairHousing) ? brand.fairHousing : `Equal Housing Opportunity. ${brand.fairHousing ?? ""}`.trim()
  return imprintSentencesOnce([fh, ...layer.disclaimers.map((k) => DESIGN_DISCLAIMERS[k])], who)
}
/** PURE — the fine print says each sentence ONCE (wave 159 round QZ pass 2, lane FQ2: the brand kit's fair-housing line "Equal Housing
 *  Opportunity. All information deemed reliable but not guaranteed." and the listing disclaimer "Information deemed reliable but not
 *  guaranteed. Buyers should verify…" printed the same sentence twice on every listing piece). A sentence is dropped when an earlier
 *  one already said it — compared without case, punctuation, a leading "all" or "the", and "is" (so "All information is deemed…" and
 *  "Information deemed…" are one sentence). The brokerage line is kept whole; only the fair-housing line and disclaimers are split. */
function imprintSentencesOnce(parts: readonly string[], who: string): string {
  const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\b(is|are)\b/g, " ").replace(/\s+/g, " ").trim().replace(/^(all|the) /, "")
  const seen = new Set<string>()
  // each part keeps its own spelling between kept sentences (raw segments are concatenated, so "U.S." or "Inc." is never respaced)
  const kept = parts.map((part) => (part ?? "").match(/[^.!?]+[.!?]+["”’)]*|[^.!?]+$/g)?.filter((s) => {
    const k = key(s)
    if (!k) return true
    if (seen.has(k)) return false
    seen.add(k)
    return true
  }).join("").trim() ?? "")
  return [who, ...kept].filter(Boolean).join(" ")
}
/** The equal-housing mark is drawn at the imprint's left, this many font-sizes wide. */
const IMPRINT_MARK_EM = 2.2
export function imprintLines(layer: ImprintLayer, brand: DesignBrand): PlacedLine[] {
  const mark = layer.fontSize * IMPRINT_MARK_EM
  const lines = layoutText(imprintText(layer, brand), layer.fontSize, Math.max(10, layer.w - mark))
  return placeLines(lines, { x: layer.x + mark, y: layer.y, w: layer.w - mark }, layer.fontSize, layer.align ?? "left", 1.3)
}

// ─── Geometry: images, shapes, icons, QR ─────────────────────────────────────────────────────────────────────────────────────

/** PURE — where an image is drawn (it is clipped to the layer box): cover with zoom and focal point, or contain. */
export function imageRect(l: Pick<ImageLayer, "x" | "y" | "w" | "h" | "fit" | "zoom" | "focusX" | "focusY">, natW: number, natH: number): { x: number; y: number; w: number; h: number } {
  const ar = natW > 0 && natH > 0 ? natW / natH : 1
  if (l.fit === "contain") {
    const w = Math.min(l.w, l.h * ar), h = w / ar
    return { x: l.x + (l.w - w) / 2, y: l.y + (l.h - h) / 2, w, h }
  }
  const zoom = Math.min(4, Math.max(1, l.zoom ?? 1))
  let w = l.w, h = w / ar
  if (h < l.h) { h = l.h; w = h * ar }
  w *= zoom; h *= zoom
  const fx = Math.min(1, Math.max(0, l.focusX ?? 0.5)), fy = Math.min(1, Math.max(0, l.focusY ?? 0.5))
  return { x: l.x - (w - l.w) * fx, y: l.y - (h - l.h) * fy, w, h }
}
/** PURE — effective resolution of a placed image in pixels per inch of the PRINTED piece (points are 1/72 in). */
export function effectivePpi(l: Pick<ImageLayer, "x" | "y" | "w" | "h" | "fit" | "zoom" | "focusX" | "focusY">, natW: number, natH: number): number {
  const r = imageRect(l, natW, natH)
  return r.w > 0 ? natW / (r.w / 72) : 0
}
export const PRINT_PPI_REFUSE = 150
export const PRINT_PPI_WARN = 240

// ─── Transform geometry (round Z, lane ZS): rotation is degrees CLOCKWISE about the box center, y downward ────────────────────

type Box = { x: number; y: number; w: number; h: number }
/** PURE — an angle in degrees folded into (-180, 180]. */
export function normAngle(deg: number): number {
  let a = (((Number(deg) || 0) % 360) + 360) % 360
  if (a > 180) a -= 360
  return Math.abs(a) < 1e-9 ? 0 : Math.round(a * 1e6) / 1e6
}
/** PURE — the four corners of a (possibly rotated) layer in page coordinates: top-left, top-right, bottom-right, bottom-left. */
function layerCorners(l: Box & { rotation?: number }): Array<{ x: number; y: number }> {
  const cx = l.x + l.w / 2, cy = l.y + l.h / 2
  const t = (normAngle(l.rotation ?? 0) * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t)
  return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([u, v]) => { const dx = (u * l.w) / 2, dy = (v * l.h) / 2; return { x: cx + dx * c - dy * s, y: cy + dx * s + dy * c } })
}
/** PURE — the page box a layer actually covers (its rotated corners' bounds). An upright layer returns its own box exactly. */
export function layerBounds(l: Box & { rotation?: number }): Box {
  if (!normAngle(l.rotation ?? 0)) return { x: l.x, y: l.y, w: l.w, h: l.h }
  const pts = layerCorners(l)
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y)
  const x = Math.min(...xs), y = Math.min(...ys)
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
}
/** PURE — the bounds of many layers (a multi-selection or a group). */
export function boundsOf(ls: Array<Box & { rotation?: number }>): Box | null {
  if (!ls.length) return null
  const bs = ls.map(layerBounds)
  const x = Math.min(...bs.map((b) => b.x)), y = Math.min(...bs.map((b) => b.y))
  return { x, y, w: Math.max(...bs.map((b) => b.x + b.w)) - x, h: Math.max(...bs.map((b) => b.y + b.h)) - y }
}
export type ResizeHandle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w"
const HANDLE_SIGN: Record<ResizeHandle, [number, number]> = { nw: [-1, -1], n: [0, -1], ne: [1, -1], e: [1, 0], se: [1, 1], s: [0, 1], sw: [-1, 1], w: [-1, 0] }
/**
 * PURE — RESIZE a (possibly rotated) box by one of its eight handles to a pointer in page coordinates. The handle opposite the one
 * dragged stays where it is ON THE PAGE (worked in the box's own rotated frame), so a rotated box grows the way it is facing.
 * `lockAspect` keeps the width:height ratio (Shift, or always for a photo's frame); `fromCenter` grows both sides at once (Alt).
 * A box never collapses below `min`.
 */
export function resizeBox(box: Box, rotation: number, handle: ResizeHandle, pointer: { x: number; y: number }, opts: { lockAspect?: boolean; fromCenter?: boolean; min?: number } = {}): Box {
  const [hx, hy] = HANDLE_SIGN[handle]
  const min = opts.min ?? 4
  const t = (normAngle(rotation) * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t)
  const ux = { x: c, y: s }, vy = { x: -s, y: c }
  const cx = box.x + box.w / 2, cy = box.y + box.h / 2
  // the fixed point: the opposite handle (or the center)
  const ax = opts.fromCenter ? cx : cx + (-hx * box.w) / 2 * ux.x + (-hy * box.h) / 2 * vy.x
  const ay = opts.fromCenter ? cy : cy + (-hx * box.w) / 2 * ux.y + (-hy * box.h) / 2 * vy.y
  const dx = pointer.x - ax, dy = pointer.y - ay
  const du = dx * ux.x + dy * ux.y, dv = dx * vy.x + dy * vy.y
  const k2 = opts.fromCenter ? 2 : 1
  let w = hx ? Math.max(min, hx * du * k2) : box.w
  let h = hy ? Math.max(min, hy * dv * k2) : box.h
  if (opts.lockAspect && box.w > 0 && box.h > 0) {
    const ratio = box.w / box.h
    if (hx && hy) { const sc = Math.max(w / box.w, h / box.h); w = Math.max(min, box.w * sc); h = Math.max(min, box.h * sc) }
    else if (hx) h = Math.max(min, w / ratio)
    else w = Math.max(min, h * ratio)
  }
  let ncx = cx, ncy = cy
  if (!opts.fromCenter) {
    const ou = hx ? (hx * w) / 2 : 0, ov = hy ? (hy * h) / 2 : 0
    ncx = ax + ou * ux.x + ov * vy.x
    ncy = ay + ou * ux.y + ov * vy.y
    // an edge handle with the aspect locked keeps the box centered on the opposite edge's mid-line (ax/ay sit on it already)
  }
  return { x: ncx - w / 2, y: ncy - h / 2, w, h }
}
/** PURE — ROTATE by dragging the rotate handle: the angle swept about `center` from where the drag began, added to the starting
 *  rotation. Shift steps by 15°; otherwise the angle settles onto a multiple of 45° when within 2° of it. */
export function rotateByPointer(center: { x: number; y: number }, from: { x: number; y: number }, to: { x: number; y: number }, startRotation: number, opts: { step?: boolean } = {}): number {
  const a0 = Math.atan2(from.y - center.y, from.x - center.x), a1 = Math.atan2(to.y - center.y, to.x - center.x)
  let deg = startRotation + ((a1 - a0) * 180) / Math.PI
  if (opts.step) deg = Math.round(deg / 15) * 15
  else { const near = Math.round(deg / 45) * 45; if (Math.abs(deg - near) <= 2) deg = near }
  return normAngle(deg)
}

const k = 0.5523
/** A circle as four cubic curves (no arcs — the PDF path parser and the SVG renderer read the same string). */
function circlePath(cx: number, cy: number, r: number): string {
  const c = r * k
  return `M ${cx - r} ${cy} C ${cx - r} ${cy - c} ${cx - c} ${cy - r} ${cx} ${cy - r} C ${cx + c} ${cy - r} ${cx + r} ${cy - c} ${cx + r} ${cy} C ${cx + r} ${cy + c} ${cx + c} ${cy + r} ${cx} ${cy + r} C ${cx - c} ${cy + r} ${cx - r} ${cy + c} ${cx - r} ${cy} Z`
}
/** PURE — a shape's outline in LOCAL coordinates (0,0 = the layer's top-left), y downward. Round Z (lane ZS) adds the triangle,
 *  the regular polygon, the star, the arch, the line (an open stroke) and the double-rule frame — all M/L/C/Z only, so the PDF draws
 *  the same string. */
export function shapePath(l: Pick<ShapeLayer, "shape" | "w" | "h" | "radius" | "flip"> & Partial<Pick<ShapeLayer, "sides" | "points" | "inner" | "strokeWidth">>): string {
  const { w, h } = l
  const f = (y: number) => (l.flip ? h - y : y)
  const n2 = (v: number) => num(v)
  const ring = (count: number, rx: (i: number) => number, ry: (i: number) => number) => {
    let d = ""
    for (let i = 0; i < count; i++) {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / count
      d += `${i ? "L" : "M"} ${n2(w / 2 + rx(i) * Math.cos(a))} ${n2(f(h / 2 + ry(i) * Math.sin(a)))} `
    }
    return `${d}Z`
  }
  switch (l.shape) {
    case "triangle": return `M ${n2(w / 2)} ${n2(f(0))} L ${n2(w)} ${n2(f(h))} L 0 ${n2(f(h))} Z`
    case "polygon": { const n = Math.max(3, Math.min(12, Math.round(l.sides ?? 6))); return ring(n, () => w / 2, () => h / 2) }
    case "star": {
      const n = Math.max(4, Math.min(24, Math.round(l.points ?? 5))), inner = Math.max(0.1, Math.min(0.95, l.inner ?? 0.45))
      return ring(n * 2, (i) => (i % 2 ? (inner * w) / 2 : w / 2), (i) => (i % 2 ? (inner * h) / 2 : h / 2))
    }
    case "arch": {
      // a rectangle whose top is a half-ellipse (flip = the arch hangs from the top)
      const ry = Math.min(h, w / 2), rx = w / 2
      return `M 0 ${n2(f(h))} L 0 ${n2(f(ry))} C 0 ${n2(f(ry - ry * k))} ${n2(rx - rx * k)} ${n2(f(0))} ${n2(rx)} ${n2(f(0))} C ${n2(rx + rx * k)} ${n2(f(0))} ${n2(w)} ${n2(f(ry - ry * k))} ${n2(w)} ${n2(f(ry))} L ${n2(w)} ${n2(f(h))} Z`
    }
    case "line": return `M 0 ${n2(h / 2)} L ${n2(w)} ${n2(h / 2)}`
    case "frame": {
      const g = Math.max((l.strokeWidth ?? 1) * 3, Math.min(w, h) * 0.04)
      return `M 0 0 L ${n2(w)} 0 L ${n2(w)} ${n2(h)} L 0 ${n2(h)} Z M ${n2(g)} ${n2(g)} L ${n2(w - g)} ${n2(g)} L ${n2(w - g)} ${n2(h - g)} L ${n2(g)} ${n2(h - g)} Z`
    }
    case "ellipse": {
      const rx = w / 2, ry = h / 2, cx = rx, cy = ry
      return `M 0 ${cy} C 0 ${cy - ry * k} ${cx - rx * k} 0 ${cx} 0 C ${cx + rx * k} 0 ${w} ${cy - ry * k} ${w} ${cy} C ${w} ${cy + ry * k} ${cx + rx * k} ${h} ${cx} ${h} C ${cx - rx * k} ${h} 0 ${cy + ry * k} 0 ${cy} Z`
    }
    case "band":
      // the curved brand band: a sweeping top edge over a full-width base (flip = a band hanging from the top)
      return `M 0 ${f(h * 0.42)} C ${w * 0.28} ${f(-h * 0.05)} ${w * 0.62} ${f(h * 0.78)} ${w} ${f(h * 0.12)} L ${w} ${f(h)} L 0 ${f(h)} Z`
    case "rect": case "rule": default: {
      const r = Math.max(0, Math.min(l.radius ?? 0, w / 2, h / 2))
      if (!r) return `M 0 0 L ${w} 0 L ${w} ${h} L 0 ${h} Z`
      const c = r * (1 - k)
      return `M ${r} 0 L ${w - r} 0 C ${w - c} 0 ${w} ${c} ${w} ${r} L ${w} ${h - r} C ${w} ${h - c} ${w - c} ${h} ${w - r} ${h} L ${r} ${h} C ${c} ${h} 0 ${h - c} 0 ${h - r} L 0 ${r} C 0 ${c} ${c} 0 ${r} 0 Z`
    }
  }
}
/** PURE — a photo's FRAME (mask) as an absolute outline (M/L/C/Z): rectangle, rounded rectangle, circle, ellipse or arch. The SVG
 *  clip path and the PDF clip read this same string (round Z, lane ZS). */
export function maskOutline(l: Pick<ImageLayer, "x" | "y" | "w" | "h" | "mask" | "maskRadius">): string {
  const { x, y, w, h } = l
  const n2 = (v: number) => num(v)
  switch (l.mask ?? "rect") {
    case "circle": return circlePath(x + w / 2, y + h / 2, Math.min(w, h) / 2)
    case "ellipse": {
      const rx = w / 2, ry = h / 2, cx = x + rx, cy = y + ry
      return `M ${n2(x)} ${n2(cy)} C ${n2(x)} ${n2(cy - ry * k)} ${n2(cx - rx * k)} ${n2(y)} ${n2(cx)} ${n2(y)} C ${n2(cx + rx * k)} ${n2(y)} ${n2(x + w)} ${n2(cy - ry * k)} ${n2(x + w)} ${n2(cy)} C ${n2(x + w)} ${n2(cy + ry * k)} ${n2(cx + rx * k)} ${n2(y + h)} ${n2(cx)} ${n2(y + h)} C ${n2(cx - rx * k)} ${n2(y + h)} ${n2(x)} ${n2(cy + ry * k)} ${n2(x)} ${n2(cy)} Z`
    }
    case "arch": {
      const ry = Math.min(h, w / 2), rx = w / 2
      return `M ${n2(x)} ${n2(y + h)} L ${n2(x)} ${n2(y + ry)} C ${n2(x)} ${n2(y + ry - ry * k)} ${n2(x + rx - rx * k)} ${n2(y)} ${n2(x + rx)} ${n2(y)} C ${n2(x + rx + rx * k)} ${n2(y)} ${n2(x + w)} ${n2(y + ry - ry * k)} ${n2(x + w)} ${n2(y + ry)} L ${n2(x + w)} ${n2(y + h)} Z`
    }
    case "rounded": {
      const r = Math.max(0, Math.min(l.maskRadius ?? Math.min(w, h) * 0.12, w / 2, h / 2)), c = r * (1 - k)
      return `M ${n2(x + r)} ${n2(y)} L ${n2(x + w - r)} ${n2(y)} C ${n2(x + w - c)} ${n2(y)} ${n2(x + w)} ${n2(y + c)} ${n2(x + w)} ${n2(y + r)} L ${n2(x + w)} ${n2(y + h - r)} C ${n2(x + w)} ${n2(y + h - c)} ${n2(x + w - c)} ${n2(y + h)} ${n2(x + w - r)} ${n2(y + h)} L ${n2(x + r)} ${n2(y + h)} C ${n2(x + c)} ${n2(y + h)} ${n2(x)} ${n2(y + h - c)} ${n2(x)} ${n2(y + h - r)} L ${n2(x)} ${n2(y + r)} C ${n2(x)} ${n2(y + c)} ${n2(x + c)} ${n2(y)} ${n2(x + r)} ${n2(y)} Z`
    }
    case "rect": default: return `M ${n2(x)} ${n2(y)} L ${n2(x + w)} ${n2(y)} L ${n2(x + w)} ${n2(y + h)} L ${n2(x)} ${n2(y + h)} Z`
  }
}
/** PURE — a gradient's geometry in PAGE coordinates (y down) for a box: the axis of a linear gradient (through the center, long
 *  enough that the end stops reach the far corners, as CSS does) or the center and radius of a radial one, with the stops sorted,
 *  clamped and resolved to colors. The SVG gradient and the PDF shading are both built from this one answer. */
export function gradientGeometry(g: DesignGradient, box: { x: number; y: number; w: number; h: number }, brand: Pick<DesignBrand, "primary" | "secondary" | "accent">):
  { type: "linear"; x1: number; y1: number; x2: number; y2: number; stops: Array<{ at: number; color: string; opacity: number }> } | { type: "radial"; cx: number; cy: number; r: number; stops: Array<{ at: number; color: string; opacity: number }> } {
  const stops = [...(g.stops ?? [])].map((s) => ({ at: Math.max(0, Math.min(1, Number(s.at) || 0)), color: resolveColor(s.color, brand) ?? "#000000", opacity: Math.max(0, Math.min(1, s.opacity ?? 1)) })).sort((a, b) => a.at - b.at)
  if (g.type === "radial") {
    const r = Math.max(0.05, Math.min(4, g.r ?? 1)) * (Math.hypot(box.w, box.h) / 2)
    return { type: "radial", cx: box.x + Math.max(0, Math.min(1, g.cx ?? 0.5)) * box.w, cy: box.y + Math.max(0, Math.min(1, g.cy ?? 0.5)) * box.h, r, stops }
  }
  const a = ((g.angle ?? 90) * Math.PI) / 180, dx = Math.cos(a), dy = Math.sin(a)
  const half = (Math.abs(box.w * dx) + Math.abs(box.h * dy)) / 2
  const cx = box.x + box.w / 2, cy = box.y + box.h / 2
  return { type: "linear", x1: cx - dx * half, y1: cy - dy * half, x2: cx + dx * half, y2: cy + dy * half, stops }
}
/** First-party line icons on a 24-unit grid (stroked, no fill). Drawn for this product; no third-party icon set. */
export const ICON_PATHS: Record<DesignIcon, string> = {
  home: "M 3 11 L 12 3.5 L 21 11 M 5.5 9.5 L 5.5 20.5 L 18.5 20.5 L 18.5 9.5 M 10 20.5 L 10 14.5 L 14 14.5 L 14 20.5",
  check: "M 4 12.5 L 9.5 18 L 20 6.5",
  camera: "M 3 8 L 7.5 8 L 9 5.5 L 15 5.5 L 16.5 8 L 21 8 L 21 19 L 3 19 Z " + circlePath(12, 13.2, 3.6),
  phone: "M 7 3.5 L 10 3.5 L 11.5 8 L 9.5 9.5 C 10.5 11.8 12.2 13.5 14.5 14.5 L 16 12.5 L 20.5 14 L 20.5 17 C 20.5 19 19 20.5 17 20.5 C 9.5 20 4 14.5 3.5 7 C 3.5 5 5 3.5 7 3.5 Z",
  mail: "M 3 6 L 21 6 L 21 18 L 3 18 Z M 3 6.5 L 12 13 L 21 6.5",
  globe: circlePath(12, 12, 8.5) + " M 3.5 12 L 20.5 12 M 12 3.5 C 8.8 7 8.8 17 12 20.5 C 15.2 17 15.2 7 12 3.5",
  key: circlePath(8, 12, 4) + " M 12 12 L 21 12 M 18 12 L 18 15.5 M 15.5 12 L 15.5 14.5",
  calendar: "M 4 6 L 20 6 L 20 20 L 4 20 Z M 4 10 L 20 10 M 8 3.5 L 8 7.5 M 16 3.5 L 16 7.5",
  star: "M 12 3.5 L 14.6 9 L 20.5 9.6 L 16 13.6 L 17.3 19.5 L 12 16.5 L 6.7 19.5 L 8 13.6 L 3.5 9.6 L 9.4 9 Z",
  tag: "M 3.5 12.5 L 12 4 L 20 4 L 20 12 L 11.5 20.5 Z " + circlePath(16, 8, 1.4),
  sparkle: "M 12 3 C 12.6 8.4 15.6 11.4 21 12 C 15.6 12.6 12.6 15.6 12 21 C 11.4 15.6 8.4 12.6 3 12 C 8.4 11.4 11.4 8.4 12 3 Z",
  tools: "M 4 20 L 13 11 M 11 6 C 11 3.8 13 2.5 15 3 L 13 5.5 L 14 8 L 16.5 9 L 19 7 C 19.5 9 18.2 11 16 11 M 14 14 L 20 20",
  box: "M 3.5 7.5 L 12 3.5 L 20.5 7.5 L 20.5 16.5 L 12 20.5 L 3.5 16.5 Z M 3.5 7.5 L 12 11.5 L 20.5 7.5 M 12 11.5 L 12 20.5",
  pin: "M 12 21 C 7 15.5 5 12.5 5 9.5 C 5 5.6 8.1 3 12 3 C 15.9 3 19 5.6 19 9.5 C 19 12.5 17 15.5 12 21 Z " + circlePath(12, 9.5, 2.5),
}
/** PURE — the QR's module grid for the scan URL (error correction M, the contract's 4-module quiet zone, artifact-pdf drawQr). */
function qrModules(payload: string): { n: number; on: (r: number, c: number) => boolean } {
  const qr = QRCode.create(payload, { errorCorrectionLevel: "M" })
  const mods = qr.modules as unknown as { size: number; get(r: number, c: number): number | boolean }
  return { n: mods.size, on: (r, c) => !!mods.get(r, c) }
}
const QR_QUIET = 4

// ─── SVG (the editor canvas and the PNG export draw this) ───────────────────────────────────────────────────────────────────

export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
const num = (n: number) => (Math.round(n * 100) / 100).toString()
const SAFE_HREF = /^(https:\/\/[^\s"'<>]+|data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+)$/

interface SvgContext {
  brand: DesignBrand
  listing: DesignListingFacts | null
  /** The issue and market reading read for this render (absent in the editor until the server supplies them). */
  facts?: DesignBoundFacts | null
  /** image layer id → what to draw (a data URI on export; the media URL in the editor). Missing = the editor's placeholder. */
  images?: Record<string, { href: string; width: number; height: number } | undefined>
  /** "editor" draws placeholders for an unchosen photo, an unplaced QR and an unbound field; "export" never reaches them
   *  (the store refuses first). "preview" (the gallery's thumbnail, round QZ pass 2) draws what export draws, except that an
   *  unplaced QR code draws the SAME designed slot the editor shows (qrSlotSvg) — a preview never promises a scannable code the
   *  design does not carry, and never prints the editor's instructions. */
  mode: "editor" | "export" | "preview"
  /** THE DISPLAY FACE AS OUTLINES (ZT2): given, every display-face line is drawn as the font's own glyph outlines at the same
   *  advances the layout measured (an absolute path; null = draw it as text). The PNG export passes the embedded font's outliner
   *  (lib/documents/artifact-pdf.ts trueTypeOutliner), so the raster equals the PDF on any server; the editor draws text. */
  outline?: ((text: string, size: number, x: number, baseline: number, tracking?: number) => string | null) | null
}

/** `alpha` (round Z) is the layer's opacity, set on the fill and the outline separately — exactly how the PDF composites them. */
function textSvg(lines: PlacedLine[], color: string, alpha = 1, outline: SvgContext["outline"] = null): string {
  const a = alpha < 1 ? ` fill-opacity="${num(alpha)}"` : ""
  return lines.map((ln) => {
    if (!ln.text) return ""
    const bold = ln.bold ? ` stroke="${color}" stroke-width="${num(Math.max(0.25, ln.size * 0.035))}" stroke-linejoin="round"${alpha < 1 ? ` stroke-opacity="${num(alpha)}"` : ""}` : ""
    const d = ln.face === "display" && outline ? outline(ln.text, ln.size, ln.x, ln.baseline) : null
    if (d) return `<path data-face="display" d="${d}" fill="${color}"${a}${bold}/>`
    return `<text x="${num(ln.x)}" y="${num(ln.baseline)}" font-family="${faceFamily(ln.face)}" font-size="${num(ln.size)}" fill="${color}"${a}${bold} xml:space="preserve">${esc(ln.text)}</text>`
  }).join("")
}
/** Rich lines as SVG: one <text> per styled segment at its measured x — italic is the same slant about the baseline the PDF uses,
 *  letter-spacing is the run's tracking in page units (the PDF's character spacing). */
function richTextSvg(lines: RichLine[], resolve: (c: DesignColor) => string, alpha = 1, face: DesignFace | null = null, outline: SvgContext["outline"] = null): string {
  const skew = num(-ITALIC_SLANT_DEG)
  return lines.map((ln) => ln.segments.map((sg) => {
    if (!sg.text.trim()) return ""
    const color = resolve(sg.color)
    const tr = sg.tracking ? ` letter-spacing="${num((sg.tracking * sg.size) / 1000)}"` : ""
    const it = sg.italic ? ` transform="translate(${num(sg.x)} ${num(ln.baseline)}) skewX(${skew}) translate(${num(-sg.x)} ${num(-ln.baseline)})"` : ""
    const bold = sg.bold ? ` stroke="${color}" stroke-width="${num(Math.max(0.25, sg.size * 0.035))}" stroke-linejoin="round"${alpha < 1 ? ` stroke-opacity="${num(alpha)}"` : ""}` : ""
    const d = face === "display" && outline ? outline(sg.text, sg.size, sg.x, ln.baseline, sg.tracking) : null
    if (d) return `<path data-face="display" d="${d}" fill="${color}"${alpha < 1 ? ` fill-opacity="${num(alpha)}"` : ""}${bold}${it}/>`
    return `<text x="${num(sg.x)}" y="${num(ln.baseline)}" font-family="${faceFamily(face)}" font-size="${num(sg.size)}" fill="${color}"${alpha < 1 ? ` fill-opacity="${num(alpha)}"` : ""}${bold}${tr}${it} xml:space="preserve">${esc(sg.text)}</text>`
  }).join("")).join("")
}
/** SVG <defs> for a gradient fill (userSpaceOnUse, page coordinates — the PDF shading uses the same numbers). */
function gradientSvg(id: string, g: ReturnType<typeof gradientGeometry>): string {
  const stops = g.stops.map((s) => `<stop offset="${num(s.at)}" stop-color="${s.color}"${s.opacity < 1 ? ` stop-opacity="${num(s.opacity)}"` : ""}/>`).join("")
  return g.type === "linear"
    ? `<defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${num(g.x1)}" y1="${num(g.y1)}" x2="${num(g.x2)}" y2="${num(g.y2)}">${stops}</linearGradient></defs>`
    : `<defs><radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${num(g.cx)}" cy="${num(g.cy)}" r="${num(g.r)}" fx="${num(g.cx)}" fy="${num(g.cy)}">${stops}</radialGradient></defs>`
}
/** PURE — a layer's own opacity (0..1; a shape's `opacity` is the whole shape's — its fill and its outline). */
export const layerAlpha = (l: DesignLayer) => (l.kind === "qr" || l.kind === "imprint" ? 1 : Math.max(0, Math.min(1, typeof l.opacity === "number" && Number.isFinite(l.opacity) ? l.opacity : 1)))
/** The SVG dash pattern for a shape's outline (the PDF uses the same numbers). */
export function dashPattern(dash: ShapeLayer["dash"], sw: number): number[] | null {
  if (dash === "dashed") return [sw * 3, sw * 2]
  if (dash === "dotted") return [0, sw * 2]
  return null
}
/** The fair-housing mark: a house outline with an equals sign, drawn first-party (the shape the EHO logo describes). */
export function ehoMarkPath(x: number, y: number, s: number): string {
  // s = mark side; local 24-grid scaled
  const t = (a: number, b: number) => `${num(x + (a * s) / 24)} ${num(y + (b * s) / 24)}`
  return `M ${t(2, 11)} L ${t(12, 3)} L ${t(22, 11)} L ${t(19.5, 11)} L ${t(19.5, 21)} L ${t(4.5, 21)} L ${t(4.5, 11)} Z M ${t(8, 12.5)} L ${t(8, 14.5)} L ${t(16, 14.5)} L ${t(16, 12.5)} Z M ${t(8, 16.5)} L ${t(8, 18.5)} L ${t(16, 18.5)} L ${t(16, 16.5)} Z`
}

/** PURE — ONE layer as SVG markup (absolute page coordinates). Every string is escaped; an image href must be https or a data
 *  image; anything else draws the placeholder. Round Z (lane ZS): a rotated or blended layer is wrapped in one group that rotates
 *  it about its center and blends it; with neither, the markup is exactly what it always was. */
function layerSvg(l: DesignLayer, ctx: SvgContext): string {
  if (l.hidden && l.kind !== "imprint") return ""
  const body = layerBodySvg(l, ctx)
  if (!body) return ""
  const r = l.kind === "qr" || l.kind === "imprint" ? 0 : normAngle(l.rotation ?? 0)
  const blend = l.kind === "qr" || l.kind === "imprint" || !l.blend || l.blend === "normal" || !(DESIGN_BLEND_MODES as readonly string[]).includes(l.blend) ? null : l.blend
  if (!r && !blend) return body
  return `<g${r ? ` transform="rotate(${num(r)} ${num(l.x + l.w / 2)} ${num(l.y + l.h / 2)})"` : ""}${blend ? ` style="mix-blend-mode:${blend}"` : ""}>${body}</g>`
}
/** The words inside an unplaced QR code's slot (the editor's canvas and the gallery's preview draw the same slot). */
const QR_SLOT_WORDS = "Your QR code"
/** PURE — THE QR SLOT (wave 159 round QZ pass 2, lane FQ2). Reviewer S2: the gallery's Feature flyer and Tri-fold previews showed a
 *  FINISHED, scannable sample code, and the design opened from them carried an empty "QR: place it from the panel" box that the print
 *  check counted as a failure — the preview promised what the design did not contain. Both now draw this one slot: the code's square
 *  with its three position marks and the words "Your QR code". Placing the real code stays a deliberate act in the panel (it mints a
 *  tracked code), and the print check says so; neither surface invents one. */
function qrSlotSvg(l: Pick<QrLayer, "x" | "y" | "w" | "h">): string {
  const side = Math.min(l.w, l.h), inset = side * 0.08, f = side * 0.24, m = f / 7
  const ink = "#5b6474"
  const mark = (x: number, y: number) => `<rect x="${num(x)}" y="${num(y)}" width="${num(f)}" height="${num(f)}" fill="${ink}"/><rect x="${num(x + m)}" y="${num(y + m)}" width="${num(f - 2 * m)}" height="${num(f - 2 * m)}" fill="#ffffff"/><rect x="${num(x + 2 * m)}" y="${num(y + 2 * m)}" width="${num(f - 4 * m)}" height="${num(f - 4 * m)}" fill="${ink}"/>`
  const fs = Math.max(6, side / 10)
  const words = placeLines(layoutText(QR_SLOT_WORDS, fs, side - 2 * inset), { x: l.x + inset, y: l.y + side / 2 - fs * 0.6, w: side - 2 * inset }, fs, "center")
  return `<g data-qr-slot="unplaced"><rect x="${num(l.x)}" y="${num(l.y)}" width="${num(side)}" height="${num(side)}" fill="#ffffff" stroke="#9aa3b2" stroke-dasharray="4 3"/>${mark(l.x + inset, l.y + inset)}${mark(l.x + side - inset - f, l.y + inset)}${mark(l.x + inset, l.y + side - inset - f)}${textSvg(words, ink)}</g>`
}
/** The words inside an empty photo slot in the gallery's preview. */
const PHOTO_SLOT_WORDS = "Your photo"
/** PURE — AN EMPTY PHOTO SLOT AS THE GALLERY PREVIEWS IT (wave 159 round QZ pass 2, lane FQ2): the slot's own outline (its mask, when
 *  it has one), a photograph glyph — a frame, a hill and a sun — and "Your photo" under it. Never on an export (the store refuses an
 *  empty slot first) and never in the editor (which says "Choose a photo"). */
function photoSlotSvg(l: Pick<ImageLayer, "x" | "y" | "w" | "h" | "mask" | "maskRadius" | "role">): string {
  const ink = "#5b6474"
  const framed = l.mask && l.mask !== "rect" && (IMAGE_MASKS as readonly string[]).includes(l.mask)
  const outline = framed
    ? `<path d="${maskOutline(l as ImageLayer)}" fill="#eef1f5" stroke="#9aa3b2" stroke-dasharray="6 4"/>`
    : `<rect x="${num(l.x)}" y="${num(l.y)}" width="${num(l.w)}" height="${num(l.h)}" fill="#eef1f5" stroke="#9aa3b2" stroke-dasharray="6 4"/>`
  const s = Math.max(12, Math.min(l.w, l.h) * 0.24), fs = Math.max(8, Math.min(28, s * 0.4))
  const gx = l.x + l.w / 2 - s / 2, gy = l.y + l.h / 2 - (s * 0.75 + fs * 1.3) / 2, gh = s * 0.75, sw = Math.max(1, s / 18)
  const glyph = `<rect x="${num(gx)}" y="${num(gy)}" width="${num(s)}" height="${num(gh)}" rx="${num(s / 10)}" fill="none" stroke="${ink}" stroke-width="${num(sw)}"/>`
    + `<path d="M${num(gx + s * 0.12)} ${num(gy + gh * 0.82)}L${num(gx + s * 0.4)} ${num(gy + gh * 0.45)}L${num(gx + s * 0.6)} ${num(gy + gh * 0.66)}L${num(gx + s * 0.72)} ${num(gy + gh * 0.55)}L${num(gx + s * 0.88)} ${num(gy + gh * 0.82)}Z" fill="${ink}"/>`
    + `<circle cx="${num(gx + s * 0.72)}" cy="${num(gy + gh * 0.28)}" r="${num(s * 0.08)}" fill="${ink}"/>`
  const words = placeLines(layoutText(PHOTO_SLOT_WORDS, fs, Math.max(8, l.w - 8)), { x: l.x + 4, y: gy + gh + fs * 0.35, w: Math.max(8, l.w - 8) }, fs, "center")
  return `<g data-photo-slot="empty">${outline}${glyph}${textSvg(words, ink)}</g>`
}
function layerBodySvg(l: DesignLayer, ctx: SvgContext): string {
  const col = (c: DesignColor | null | undefined) => resolveColor(c ?? null, ctx.brand)
  const alpha = layerAlpha(l)
  switch (l.kind) {
    case "text": {
      if (isRichText(l)) return richTextSvg(layoutRichText(l), (c) => col(c) ?? "#12223a", alpha, l.face ?? null, ctx.outline)
      const t = l.caps ? l.text.toUpperCase() : l.text
      return textSvg(placeLines(layoutText(t, l.fontSize, l.w, l.face), l, l.fontSize, l.align, l.lineHeight ?? 1.25, !!l.bold, l.face), col(l.color) ?? "#12223a", alpha, ctx.outline)
    }
    case "field": {
      const f = fieldShown(l, ctx.brand, ctx.listing, ctx.facts ?? null)
      const shown = f ? f.text : ctx.mode === "editor" ? `[${DESIGN_FIELDS[l.field]}]` : ""
      const lh = l.lineHeight ?? 1.2
      if (isRichText(l)) return richTextSvg(layoutRichText({ ...l, text: shown, lineHeight: lh, color: f ? l.color : "#9aa3b2" }), (c) => col(c) ?? "#12223a", alpha, l.face ?? null, ctx.outline)
      return textSvg(placeLines(layoutText(shown, l.fontSize, l.w, l.face), l, l.fontSize, l.align, lh, !!l.bold, l.face), f ? col(l.color) ?? "#12223a" : "#9aa3b2", alpha, ctx.outline)
    }
    case "shape": {
      const fill = col(l.fill), stroke = col(l.stroke ?? null)
      const op = l.opacity != null && l.opacity < 1 ? ` fill-opacity="${num(Math.max(0, l.opacity))}"` : ""
      const sop = stroke && alpha < 1 ? ` stroke-opacity="${num(alpha)}"` : ""
      if (l.shape === "icon") {
        const p = ICON_PATHS[l.icon ?? "home"]
        const s = Math.min(l.w, l.h) / 24
        return `<g transform="translate(${num(l.x + (l.w - 24 * s) / 2)} ${num(l.y + (l.h - 24 * s) / 2)}) scale(${num(s)})"><path d="${p}" fill="none" stroke="${stroke ?? fill ?? "#12223a"}" stroke-width="${num(l.strokeWidth ?? 1.6)}" stroke-linecap="round" stroke-linejoin="round"${alpha < 1 ? ` stroke-opacity="${num(alpha)}"` : ""}/></g>`
      }
      const sw = l.strokeWidth ?? 1
      const dash = stroke ? dashPattern(l.dash, sw) : null
      const strokeAttrs = stroke ? ` stroke="${stroke}" stroke-width="${num(sw)}"${sop}${dash ? ` stroke-dasharray="${dash.map(num).join(" ")}"${l.dash === "dotted" ? ` stroke-linecap="round"` : ""}` : ""}` : ""
      if (l.shape === "line") return `<path transform="translate(${num(l.x)} ${num(l.y)})" d="${shapePath(l)}" fill="none" stroke="${stroke ?? fill ?? "#12223a"}" stroke-width="${num(sw)}"${alpha < 1 ? ` stroke-opacity="${num(alpha)}"` : ""}${dash ? ` stroke-dasharray="${dash.map(num).join(" ")}"` : ""} stroke-linecap="round"/>`
      if (l.gradient && Array.isArray(l.gradient.stops) && l.gradient.stops.length >= 2) {
        // userSpaceOnUse is the path's own (translated) space, so the gradient is built on the box at the origin; the PDF builds it
        // on the box at its page position from the same function — the same axis, the same stops.
        const gid = `g-${esc(l.id)}`
        const g = gradientGeometry(l.gradient, { x: 0, y: 0, w: l.w, h: l.h }, ctx.brand)
        return `${gradientSvg(gid, g)}<path transform="translate(${num(l.x)} ${num(l.y)})" d="${shapePath(l)}" fill="url(#${gid})"${alpha < 1 ? ` fill-opacity="${num(alpha)}"` : ""}${l.shape === "frame" ? ` fill-rule="evenodd"` : ""}${strokeAttrs}/>`
      }
      if ((alpha < 1 && stroke) || l.shape === "frame" || dash) {
        const fo = Math.max(0, Math.min(1, (l.opacity ?? 1)))
        return `<path transform="translate(${num(l.x)} ${num(l.y)})" d="${shapePath(l)}" fill="${fill ?? "none"}"${fill && fo < 1 ? ` fill-opacity="${num(fo)}"` : ""}${l.shape === "frame" ? ` fill-rule="evenodd"` : ""}${strokeAttrs}/>`
      }
      return `<path transform="translate(${num(l.x)} ${num(l.y)})" d="${shapePath(l)}" fill="${fill ?? "none"}"${op}${stroke ? ` stroke="${stroke}" stroke-width="${num(l.strokeWidth ?? 1)}"` : ""}/>`
    }
    case "image": {
      const img = ctx.images?.[l.id]
      const href = l.role === "logo" ? img?.href ?? null : img?.href ?? l.src
      if (!href || !SAFE_HREF.test(href)) {
        if (ctx.mode === "export") return ""
        // round QZ pass 2 (lane FQ2): an empty LOGO slot printed "No logo in your brand kit" on the brochure itself (reviewer S2,
        // studio-editor). The words now belong to the print check (printQaFindings "logo_missing": add a logo in Brand, or hide the
        // layer — the same refusal the export makes); on the page the slot is a quiet guide frame only, and the gallery's preview
        // draws nothing there. (A design made for a kit with no logo starts with the slot hidden — designWithoutMissingLogo; this
        // frame is for a design made before that, or a slot someone showed again.)
        if (l.role === "logo") return ctx.mode === "editor" ? `<rect data-logo-slot="empty" x="${num(l.x)}" y="${num(l.y)}" width="${num(l.w)}" height="${num(l.h)}" fill="none" stroke="#9aa3b2" stroke-dasharray="6 4"/>` : ""
        // round QZ pass 2 (lane FQ2): the gallery's preview drew NOTHING in a photo slot it had no sample for, so the cover read as a
        // bare white-to-brand gradient — a broken render (reviewer S2, studio-gallery). It now draws the slot itself: a framed
        // photograph glyph and the words "Your photo", the cue that a picture goes here.
        if (ctx.mode === "preview") return photoSlotSvg(l)
        const label = "Choose a photo"
        const framed = l.role === "photo" && l.mask && l.mask !== "rect" && (IMAGE_MASKS as readonly string[]).includes(l.mask)
        return `<g>${framed ? `<path d="${maskOutline(l)}" fill="#e7eaf0" stroke="#9aa3b2" stroke-dasharray="6 4"/>` : `<rect x="${num(l.x)}" y="${num(l.y)}" width="${num(l.w)}" height="${num(l.h)}" fill="#e7eaf0" stroke="#9aa3b2" stroke-dasharray="6 4"/>`}${textSvg(placeLines(layoutText(label, Math.max(10, Math.min(28, l.h / 6)), l.w - 8), { x: l.x + 4, y: l.y + l.h / 2 - Math.min(28, l.h / 6) / 2, w: l.w - 8 }, Math.max(10, Math.min(28, l.h / 6)), "center"), "#5b6474")}</g>`
      }
      const nw = img?.width ?? l.naturalWidth ?? l.w, nh = img?.height ?? l.naturalHeight ?? l.h
      const r = imageRect(l, nw, nh)
      const clip = l.mask === "circle" ? `<path d="${circlePath(l.x + l.w / 2, l.y + l.h / 2, Math.min(l.w, l.h) / 2)}"/>`
        : l.mask && l.mask !== "rect" && (IMAGE_MASKS as readonly string[]).includes(l.mask) ? `<path d="${maskOutline(l)}"/>`
        : `<rect x="${num(l.x)}" y="${num(l.y)}" width="${num(l.w)}" height="${num(l.h)}"/>`
      return `<g><clipPath id="c-${esc(l.id)}">${clip}</clipPath><image clip-path="url(#c-${esc(l.id)})" href="${esc(href)}" x="${num(r.x)}" y="${num(r.y)}" width="${num(r.w)}" height="${num(r.h)}" preserveAspectRatio="none"${alpha < 1 ? ` opacity="${num(alpha)}"` : ""}/></g>`
    }
    case "qr": {
      const side = Math.min(l.w, l.h)
      if (!l.scanUrl) {
        if (ctx.mode === "export") return ""
        return qrSlotSvg(l)
      }
      const q = qrModules(l.scanUrl)
      const m = side / (q.n + QR_QUIET * 2)
      let d = ""
      for (let r = 0; r < q.n; r++) for (let c = 0; c < q.n; c++) if (q.on(r, c)) d += `M${num(l.x + (QR_QUIET + c) * m)} ${num(l.y + (QR_QUIET + r) * m)}h${num(m)}v${num(m)}h-${num(m)}z`
      return `<g><rect x="${num(l.x)}" y="${num(l.y)}" width="${num(side)}" height="${num(side)}" fill="#ffffff"/><path d="${d}" fill="#000000"/></g>`
    }
    case "imprint": {
      const color = col(l.color) ?? "#12223a"
      const mark = l.fontSize * 1.8
      return `<g data-imprint="locked"><path d="${ehoMarkPath(l.x, l.y, mark)}" fill="${color}" fill-rule="evenodd"/>${textSvg(imprintLines(l, ctx.brand), color)}</g>`
    }
  }
}

/** PURE — one page as a standalone SVG. `bleed` adds the print bleed around the trim (background and edge-touching layers
 *  extend into it). `pixelWidth` sets the raster size the PNG export asks for (the viewBox stays in document units). */
export function pageSvg(doc: DesignDocument, pageIndex: number, ctx: SvgContext, opts: { bleed?: boolean; pixelWidth?: number } = {}): string {
  const size = DESIGN_SIZES[doc.size]
  const page = doc.pages[pageIndex]
  const b = opts.bleed && size.print ? size.bleed : 0
  const W = size.width + 2 * b, H = size.height + 2 * b
  const pw = opts.pixelWidth ?? W
  const ph = Math.round((pw * H) / W)
  const bg = resolveColor(page?.background ?? "white", ctx.brand) ?? "#ffffff"
  // ROUND 2 (ZT2): a record-shaped field draws its record (expandDesignLayers — the same expansion the PDF and the print check read)
  const body = expandDesignLayers(page?.layers ?? [], ctx.brand, ctx.listing, ctx.facts ?? null, size.print).map((l) => layerSvg(bleedExtend(l, size, b), ctx)).join("")
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${pw}" height="${ph}" viewBox="${num(-b)} ${num(-b)} ${num(W)} ${num(H)}"><rect x="${num(-b)}" y="${num(-b)}" width="${num(W)}" height="${num(H)}" fill="${bg}"/>${body}</svg>`
}
/** A shape or photo that touches the trim edge runs on into the bleed (so a trim never leaves a white sliver). */
export function bleedExtend<T extends DesignLayer>(l: T, size: DesignSize, b: number): T {
  if (!b || (l.kind !== "shape" && l.kind !== "image") || (l.kind === "shape" && (l.shape === "icon" || l.shape === "rule"))) return l
  const e = 0.5
  let { x, y, w, h } = l
  if (x <= e) { w += x + b; x = -b }
  if (y <= e) { h += y + b; y = -b }
  if (x + w >= size.width - e) w = size.width + b - x
  if (y + h >= size.height - e) h = size.height + b - y
  return { ...l, x, y, w, h }
}

// ─── Validation ──────────────────────────────────────────────────────────────────────────────────────────────────────────────

const overlaps = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
/** PURE — a layer drawn over another that paints NOTHING there: a shape with no outline whose fill is absent, fully clear, or a
 *  gradient whose every stop is clear. Everything else covers (a gradient scrim over the fine print covers it). */
const paintsNothing = (o: DesignLayer) => o.kind === "shape" && !o.stroke && ((o.opacity ?? 1) === 0 || (o.gradient && Array.isArray(o.gradient.stops) && o.gradient.stops.length >= 2 ? o.gradient.stops.every((s) => (s.opacity ?? 1) === 0) : o.fill == null))
/** PURE — the imprint's needed height for its words at its width. */
function imprintNeededHeight(l: ImprintLayer, brand: DesignBrand): number {
  const lines = imprintLines(l, brand)
  return lines.length ? lines.length * lineAdvance(l.fontSize, 1.3) : 0
}
const MIN_IMPRINT_PT = 6
const MIN_IMPRINT_PX = 14
/** Round Z: a text or field layer's slant and letter spacing. */
function textStyleErrors(l: TextLayer | FieldLayer, name: string, errors: string[]): void {
  // ZT2: one of the two embedded faces — the display serif or (absent) the text face; nothing the PDF does not carry
  if (l.face != null && l.face !== "display") errors.push(`${name}: the typeface is the text face or the display serif — the studio prints no other.`)
  if (l.kind === "field" && l.lineHeight != null && !(typeof l.lineHeight === "number" && l.lineHeight >= 0.8 && l.lineHeight <= 3)) errors.push(`${name}: the line spacing is out of range.`)
  if (l.italic != null && typeof l.italic !== "boolean") errors.push(`${name}: italic is on or off.`)
  if (l.tracking != null && !(typeof l.tracking === "number" && l.tracking >= -200 && l.tracking <= 1000)) errors.push(`${name}: letter spacing is out of range.`)
}
/** Round Z: a gradient fill — linear or radial, 2 to 6 stops of brand colors (or #rrggbb), each placed 0–100% with its opacity. */
function gradientErrors(g: DesignGradient, name: string, errors: string[]): void {
  if (!g || typeof g !== "object" || (g.type !== "linear" && g.type !== "radial")) { errors.push(`${name}: a gradient is linear or radial.`); return }
  if (!Array.isArray(g.stops) || g.stops.length < 2 || g.stops.length > DESIGN_LIMITS.gradientStops) { errors.push(`${name}: a gradient has 2 to ${DESIGN_LIMITS.gradientStops} color stops.`); return }
  for (const s of g.stops) {
    if (!s || !isDesignColor(s.color)) { errors.push(`${name}: a gradient stop's color is not a brand color or #rrggbb.`); return }
    if (!(typeof s.at === "number" && s.at >= 0 && s.at <= 1)) { errors.push(`${name}: a gradient stop sits outside the shape.`); return }
    if (s.opacity != null && !(typeof s.opacity === "number" && s.opacity >= 0 && s.opacity <= 1)) { errors.push(`${name}: a gradient stop's opacity runs from 0 to 100%.`); return }
  }
  if (g.angle != null && !(typeof g.angle === "number" && Number.isFinite(g.angle))) errors.push(`${name}: the gradient's angle is not an angle.`)
  for (const kk of ["cx", "cy"] as const) if (g[kk] != null && !(typeof g[kk] === "number" && (g[kk] as number) >= 0 && (g[kk] as number) <= 1)) errors.push(`${name}: the gradient's center must sit inside the shape.`)
  if (g.r != null && !(typeof g.r === "number" && g.r > 0 && g.r <= 4)) errors.push(`${name}: the gradient's reach is out of range.`)
}

/**
 * PURE — THE STRUCTURE RULES every save holds (the store adds the facts it must read: media rights, tenant QR codes, the
 * listing scope). Returns refusals (`errors`) and advisories (`warnings`). The client is never trusted to have run it.
 */
export function validateDesignStructure(doc: unknown, brand: DesignBrand | null): { ok: boolean; errors: string[]; warnings: string[]; doc: DesignDocument | null } {
  const errors: string[] = [], warnings: string[] = []
  const d = withCurrentArtifactType(doc) as DesignDocument
  if (!d || typeof d !== "object" || d.schema !== DESIGN_SCHEMA) return { ok: false, errors: ["This is not a Design Studio document."], warnings, doc: null }
  if (!isDesignArtifactType(d.artifactType)) errors.push("The design's type is not one the studio makes.")
  if (!isDesignSizeKey(d.size)) errors.push("The page size is not one the studio prints.")
  if (!Array.isArray(d.pages) || d.pages.length === 0) errors.push("A design needs at least one page.")
  if (errors.length) return { ok: false, errors, warnings, doc: null }
  if (d.pages.length > DESIGN_LIMITS.pages) errors.push(`A design can have at most ${DESIGN_LIMITS.pages} pages.`)
  if (typeof d.title !== "string" || !d.title.trim() || d.title.length > DESIGN_LIMITS.title) errors.push("Give the design a title (up to 120 characters).")
  const issueId = (d.bindings as { issueId?: unknown } | null | undefined)?.issueId
  if (issueId != null && (typeof issueId !== "string" || !/^[0-9a-f-]{36}$/i.test(issueId))) errors.push("The newsletter issue this design names is not a record the studio can read.")
  const size = DESIGN_SIZES[d.size]
  const required = requiredDisclaimers(d.artifactType)
  const ids = new Set<string>()
  d.pages.forEach((p, pi) => {
    const where = `Page ${pi + 1}`
    if (!p || !Array.isArray(p.layers)) { errors.push(`${where} has no layers.`); return }
    if (p.layers.length > DESIGN_LIMITS.layersPerPage) errors.push(`${where} has more than ${DESIGN_LIMITS.layersPerPage} layers.`)
    if (!isDesignColor(p.background)) errors.push(`${where}'s background color is not a brand color or a #rrggbb color.`)
    const imprints = p.layers.filter((l) => l?.kind === "imprint") as ImprintLayer[]
    if (imprints.length !== 1) errors.push(imprints.length === 0 ? `${where} has no compliance imprint — it was removed, and a page cannot be saved without it.` : `${where} has more than one compliance imprint.`)
    // GROUPS (round Z): a page names its groups; a layer may belong to one of them.
    const groupIds = new Set<string>()
    if (p.groups != null) {
      if (!Array.isArray(p.groups) || p.groups.length > DESIGN_LIMITS.groupsPerPage) errors.push(`${where} has too many groups (at most ${DESIGN_LIMITS.groupsPerPage}).`)
      else for (const g of p.groups) {
        if (!g || typeof g.id !== "string" || !/^[A-Za-z0-9_-]{1,40}$/.test(g.id) || groupIds.has(g.id) || typeof g.name !== "string" || g.name.length > 60) errors.push(`${where} has a group with a missing or repeated name.`)
        else groupIds.add(g.id)
      }
    }
    p.layers.forEach((l, li) => {
      if (!l || typeof l !== "object" || !["text", "field", "image", "shape", "qr", "imprint"].includes(l.kind)) { errors.push(`${where} has a layer the studio does not know.`); return }
      const name = `${where}, "${String(l.name ?? l.kind).slice(0, 40)}"`
      if (typeof l.id !== "string" || !/^[A-Za-z0-9_-]{1,40}$/.test(l.id) || ids.has(l.id)) errors.push(`${name} has a missing or repeated id.`)
      ids.add(String(l.id))
      for (const kk of ["x", "y", "w", "h"] as const) if (typeof l[kk] !== "number" || !Number.isFinite(l[kk])) errors.push(`${name} has no ${kk}.`)
      if (!(l.w > 0) || !(l.h > 0)) errors.push(`${name} has no size.`)
      // TRANSFORM (round Z): an angle, an opacity, a blend the renderers print, a group the page names. A QR code and the imprint
      // stay upright, full strength and unblended — a phone must read the one, and nobody may fade or tilt the fine print.
      if (l.rotation != null && !(typeof l.rotation === "number" && Number.isFinite(l.rotation) && Math.abs(l.rotation) <= 360)) errors.push(`${name}: the rotation is not an angle.`)
      if (l.opacity != null && !(typeof l.opacity === "number" && l.opacity >= 0 && l.opacity <= 1)) errors.push(`${name}: opacity runs from 0 to 100%.`)
      if (l.blend != null && !(DESIGN_BLEND_MODES as readonly string[]).includes(l.blend)) errors.push(`${name}: that blend mode is not one the studio prints.`)
      if (l.groupId != null && (typeof l.groupId !== "string" || !groupIds.has(l.groupId))) errors.push(`${name} belongs to a group that is not on the page.`)
      if (l.kind === "qr" || l.kind === "imprint") {
        const what = l.kind === "qr" ? "a QR code" : "the compliance imprint"
        if (typeof l.rotation === "number" && normAngle(l.rotation) !== 0) errors.push(`${name}: ${what} stays upright — it cannot be rotated.`)
        if (typeof l.opacity === "number" && l.opacity !== 1) errors.push(`${name}: ${what} prints at full strength — it cannot be faded.`)
        if (l.blend != null && l.blend !== "normal") errors.push(`${name}: ${what} cannot be blended into the art.`)
        if (l.kind === "imprint" && l.groupId != null) errors.push(`${name}: the compliance imprint stays on its own — it cannot join a group.`)
      }
      const bb = layerBounds(l)
      if (bb.x + bb.w < 0 || bb.y + bb.h < 0 || bb.x > size.width || bb.y > size.height) warnings.push(`${name} sits entirely off the page.`)
      // FOLDS (owner, 2026-12-11) and the rest of the PRINT BLOCKERS (round Z, lane ZT) are judged once, below, by the print QA
      // (`printQa`) — a word, a code, the fine print, the logo or a portrait across a crease or the trim, a code whose quiet zone is
      // covered, printed words under 6 pt — so the editor's panel, the save, the approval and the export read the same findings.
      switch (l.kind) {
        case "text":
          if (typeof l.text !== "string" || l.text.length > DESIGN_LIMITS.textChars) errors.push(`${name}: text up to ${DESIGN_LIMITS.textChars} characters.`)
          if (!(l.fontSize >= 4 && l.fontSize <= 400)) errors.push(`${name}: font size out of range.`)
          if (!isDesignColor(l.color)) errors.push(`${name}: color is not a brand color or #rrggbb.`)
          textStyleErrors(l, name, errors)
          // RUNS (round Z): the styled words ARE the box's words — every reader of `text` (the fair-housing gate, the approval's
          // content gate, the preview) reads exactly what prints.
          if (l.runs != null) {
            if (!Array.isArray(l.runs) || l.runs.length > DESIGN_LIMITS.runs) errors.push(`${name}: too many text styles in one box (at most ${DESIGN_LIMITS.runs}).`)
            else if (l.runs.some((r) => !r || typeof r.text !== "string")) errors.push(`${name}: a styled stretch of words has no words.`)
            else {
              if (l.runs.map((r) => r.text).join("") !== l.text) errors.push(`${name}: the styled words do not match the box's words — undo the last change and try again.`)
              for (const r of l.runs) {
                if (r.size != null && !(typeof r.size === "number" && r.size >= 4 && r.size <= 400)) { errors.push(`${name}: a styled word's size is out of range.`); break }
                if (r.color != null && !isDesignColor(r.color)) { errors.push(`${name}: a styled word's color is not a brand color or #rrggbb.`); break }
                if (r.tracking != null && !(typeof r.tracking === "number" && r.tracking >= -200 && r.tracking <= 1000)) { errors.push(`${name}: a styled word's letter spacing is out of range.`); break }
                if ((r.bold != null && typeof r.bold !== "boolean") || (r.italic != null && typeof r.italic !== "boolean")) { errors.push(`${name}: a styled word's bold or italic is not on or off.`); break }
              }
            }
          }
          // TEXT FIT (round Z) — advisory: the words still print, but past the bottom of the box a person drew.
          if (!l.hidden && typeof l.text === "string" && l.text.trim() && l.fontSize >= 4 && l.fontSize <= 400 && l.w > 0 && l.h > 0 && (!l.runs || (Array.isArray(l.runs) && l.runs.every((r) => r && typeof r.text === "string")))) {
            const fit = textFit(l)
            if (!fit.fits) warnings.push(`${name}: the words run ${fit.over >= 10 ? Math.round(fit.over) : fit.over.toFixed(1)} ${size.unit} past the bottom of the box — make the box taller, shorten the words, or choose Fit text.`)
          }
          break
        case "field":
          if (!isDesignFieldKey(l.field)) errors.push(`${name}: binds to a field the studio does not know.`)
          if (!(l.fontSize >= 4 && l.fontSize <= 400)) errors.push(`${name}: font size out of range.`)
          if (!isDesignColor(l.color)) errors.push(`${name}: color is not a brand color or #rrggbb.`)
          textStyleErrors(l, name, errors)
          break
        case "shape":
          if (!(SHAPE_KINDS as readonly string[]).includes(l.shape)) errors.push(`${name}: unknown shape.`)
          if (l.fill != null && !isDesignColor(l.fill)) errors.push(`${name}: fill is not a brand color or #rrggbb.`)
          if (l.stroke != null && !isDesignColor(l.stroke)) errors.push(`${name}: outline is not a brand color or #rrggbb.`)
          if (l.shape === "icon" && !(DESIGN_ICONS as readonly string[]).includes(String(l.icon))) errors.push(`${name}: unknown icon.`)
          if (l.gradient != null) gradientErrors(l.gradient, name, errors)
          if (l.sides != null && !(Number.isInteger(l.sides) && l.sides >= 3 && l.sides <= 12)) errors.push(`${name}: a polygon has 3 to 12 sides.`)
          if (l.points != null && !(Number.isInteger(l.points) && l.points >= 4 && l.points <= 24)) errors.push(`${name}: a star has 4 to 24 points.`)
          if (l.inner != null && !(typeof l.inner === "number" && l.inner >= 0.1 && l.inner <= 0.95)) errors.push(`${name}: a star's inner depth runs from 10% to 95%.`)
          if (l.dash != null && !["solid", "dashed", "dotted"].includes(l.dash)) errors.push(`${name}: the outline is solid, dashed or dotted.`)
          if (l.strokeWidth != null && !(typeof l.strokeWidth === "number" && l.strokeWidth >= 0 && l.strokeWidth <= 200)) errors.push(`${name}: the outline width is out of range.`)
          break
        case "image":
          if (l.role === "logo") {
            // THE LOGO IS THE BRAND KIT'S: an image layer that claims the logo role carries no media record and no URL of its own.
            if (l.assetRef || (l.src && l.src !== "brand:logo")) errors.push(`${name}: a logo layer can only show your brand kit's approved logo — another image cannot be placed as the logo.`)
          } else if (l.role === "photo") {
            if (l.assetRef && (!["marketing_assets", "listing_media"].includes(l.assetRef.table) || typeof l.assetRef.id !== "string")) errors.push(`${name}: the photo does not name one of your media records.`)
            if (!l.assetRef && l.src) errors.push(`${name}: a photo must come from your own media library (with its rights recorded) — a pasted link cannot be saved.`)
          } else errors.push(`${name}: an image is a photo or the logo.`)
          if (!["cover", "contain"].includes(l.fit)) errors.push(`${name}: fit is cover or contain.`)
          if (l.mask != null && !(IMAGE_MASKS as readonly string[]).includes(l.mask)) errors.push(`${name}: the frame is a rectangle, rounded rectangle, circle, ellipse or arch.`)
          if (l.maskRadius != null && !(typeof l.maskRadius === "number" && l.maskRadius >= 0 && Number.isFinite(l.maskRadius))) errors.push(`${name}: the frame's corner is out of range.`)
          break
        case "qr":
          if (l.destinationUrl != null && !/^https:\/\/[^\s]+$/.test(l.destinationUrl)) errors.push(`${name}: the QR destination must be an https link.`)
          if (l.scanUrl && !l.qrCodeId) errors.push(`${name}: a QR image must come from the QR minter.`)
          break
        case "imprint": {
          if (l.hidden) errors.push(`${name}: the compliance imprint cannot be hidden.`)
          if (l.locked !== true) errors.push(`${name}: the compliance imprint stays locked.`)
          const got = [...(Array.isArray(l.disclaimers) ? l.disclaimers : [])].sort().join(",")
          if (got !== [...required].sort().join(",")) errors.push(`${name}: the disclaimers do not match what a ${DESIGN_ARTIFACT_TYPES[d.artifactType].label.toLowerCase()} needs (${required.length ? required.map((x) => x.replace(/_/g, " ")).join(", ") : "none beyond fair housing"}).`)
          const min = size.print ? MIN_IMPRINT_PT : MIN_IMPRINT_PX
          if (!(l.fontSize >= min)) errors.push(`${name}: the imprint is smaller than the ${min}${size.unit} minimum.`)
          const s = size.safe * (size.print ? 0.5 : 0.25)
          if (l.x < s - 0.5 || l.y < s - 0.5 || l.x + l.w > size.width - s + 0.5 || l.y + l.h > size.height - s + 0.5) errors.push(`${name}: the imprint must stay inside the page's safe area.`)
          if (brand && imprintNeededHeight(l, brand) > l.h + 0.5) errors.push(`${name}: the imprint's words do not fit — make it wider or taller (it is never cut).`)
          // UNDER (owner, 2026-12-11): the fine print is never set on top of other words, a code or the logo — it would cover them
          // or blur into them. Art behind it (a band, a tint, a photo) is how a footer is drawn; words are not.
          for (const earlier of p.layers.slice(0, li)) {
            if (earlier && !earlier.hidden && (earlier.kind === "text" || earlier.kind === "field" || earlier.kind === "qr" || (earlier.kind === "image" && earlier.role === "logo")) && overlaps(layerBounds(earlier), l)) errors.push(`${name}: the fine print sits on top of "${String(earlier.name ?? earlier.kind).slice(0, 40)}" — move one so neither covers the other.`)
          }
          // COVERED: any layer drawn AFTER the imprint that overlaps it would hide it.
          for (const later of p.layers.slice(li + 1)) {
            if (later && !later.hidden && overlaps(layerBounds(later), l) && !paintsNothing(later)) errors.push(`${name}: "${String(later.name ?? later.kind).slice(0, 40)}" is drawn over the compliance imprint — move it, or send it behind.`)
          }
          break
        }
      }
    })
  })
  // THE PRINT BLOCKERS (layout): every one refuses the save, the approval and the export — the print QA's own words.
  for (const f of printQaFindings(d, brand, { blockersOnly: true })) if (f.level === "blocker" && f.area === "layout") errors.push(f.message)
  // Fair housing: a hard flag escalates to a person (CLAUDE.md §5) — never saved silently as ready.
  const words = designWords(d)
  if (hasFairHousingViolation(words)) warnings.push("FAIR_HOUSING: a phrase in this design may steer buyers by a protected class. It cannot be exported or approved until it is reworded.")
  return { ok: errors.length === 0, errors, warnings, doc: d }
}

/** The seller piece types whose gallery template carries a QR slot — DERIVED from the first-party gallery (built once, lazily), so a
 *  seller template that gains or loses its slot changes this set with it. Never a hand list. */
let sellerQrTypes: ReadonlySet<DesignArtifactType> | null = null
/** The box's three inserts, which travel in the seller's box though their audience is general.
 *  @proofSeam scripts/wave159-y2-guard.ts holds this equal to lib/listing-presentation/box-kit-pieces.ts SELLER_BOX_INSERTS (kept as
 *  its own literal because this module is pure and client-reached). */
const BOX_INSERT_DESIGN_TYPES: readonly DesignArtifactType[] = ["welcome_note", "agent_team_brochure", "property_showcase"]
function sellerQrDesignTypes(): ReadonlySet<DesignArtifactType> {
  const seller = (t: DesignArtifactType) => DESIGN_ARTIFACT_TYPES[t].audience === "seller" || (BOX_KIT_DESIGN_TYPES as readonly string[]).includes(t) || BOX_INSERT_DESIGN_TYPES.includes(t)
  if (!sellerQrTypes) sellerQrTypes = new Set(DESIGN_TEMPLATES.filter((t) => seller(t.artifactType) && t.build().pages.some((p) => p.layers.some((l) => l.kind === "qr"))).map((t) => t.artifactType))
  return sellerQrTypes
}
/**
 * PURE — G159-N01 at the studio's export door: a SELLER piece made from a gallery template that carries a QR slot must print a
 * code a phone can scan. Refused, each in plain words: the code removed, hidden, smaller than the placement minimum
 * (lib/marketing/qr-contract.ts QR_PLACEMENT_MINIMUMS — 0.8 in printed; on screen, two pixels a module of the smallest code),
 * not wholly inside the page's safe edge, or with any later layer drawn over it. Empty for every other piece.
 */
export function sellerQrProblems(doc: DesignDocument): string[] {
  if (!sellerQrDesignTypes().has(doc.artifactType)) return []
  const size = DESIGN_SIZES[doc.size]
  const what = DESIGN_ARTIFACT_TYPES[doc.artifactType].label.toLowerCase()
  const out: string[] = []
  const qrs = doc.pages.flatMap((p, pi) => p.layers.map((l, li) => ({ l, li, pi, page: p })).filter((x) => x.l.kind === "qr"))
  if (!qrs.length) return [`This ${what} has no QR code — the seller reaches you by scanning it. Add a QR code and place it from the panel.`]
  // The smallest code: version 1 (21 modules) plus the 4-module quiet zone each side.
  const minSide = size.print ? QR_PLACEMENT_MINIMUMS.printMinSideIn * 72 : QR_PLACEMENT_MINIMUMS.screenModulePx * (21 + 2 * QR_QUIET)
  const inset = size.safe * (size.print ? 0.5 : 0.25)
  for (const { l, li, pi, page: p } of qrs) {
    const where = `Page ${pi + 1}, "${String(l.name ?? "QR code").slice(0, 40)}"`
    const side = Math.min(l.w, l.h)
    if (l.hidden) { out.push(`${where}: the QR code is hidden — show it; a printed seller piece without its code gives the seller no way to reach you.`); continue }
    if (!(side >= minSide)) { out.push(`${where}: the QR code is ${size.print ? `${(Math.max(0, side) / 72).toFixed(2)} in` : `${Math.round(Math.max(0, side))} px`} across — under the ${size.print ? `${QR_PLACEMENT_MINIMUMS.printMinSideIn} in` : `${Math.round(minSide)} px`} a phone can read. Make it larger.`); continue }
    const box = { x: l.x, y: l.y, w: side, h: side }
    if (box.x < inset - 0.5 || box.y < inset - 0.5 || box.x + box.w > size.width - inset + 0.5 || box.y + box.h > size.height - inset + 0.5) { out.push(`${where}: the QR code runs off the page — move it fully inside the page's safe edge.`); continue }
    const over = p.layers.slice(li + 1).find((o) => o && !o.hidden && overlaps(layerBounds(o), box) && !paintsNothing(o))
    if (over) out.push(`${where}: "${String(over.name ?? over.kind).slice(0, 40)}" is drawn over the QR code — move it, or send it behind, so the code can be scanned.`)
  }
  return out
}

// ─── PRINT QA (round Z, lane ZT; owner directive 2026-12-12 §2B, gate Z05) ─────────────────────────────────────────────────────
//
// ONE judge of what the printer would do to a design, read by the editor's panel (`printQaPanelHtml`), the structure rule (the
// LAYOUT blockers refuse the save, the approval and the export — validateDesignStructure above) and the guard. Two levels:
//   BLOCKER — the piece would print wrong. LAYOUT blockers (a word, a code with its quiet zone, the logo or a portrait across a
//     crease or the trim; a code whose quiet zone a later layer covers; printed words under 6 pt) are refused by the structure rule.
//     CONTENT blockers (no photo chosen, no code placed, a field with no value, no License # on file, a photo under 150 ppi) are
//     what the export door (design-store prepareExport) already refuses; the panel names them early so nobody meets them there.
//   WARNING — a near miss a person should look at: within the printer's 0.1875 in design safe zone of a crease or the trim, words
//     that run past their box, a word broken across lines, a tint that stops just short of the trim, low contrast, a photo's subject
//     on a crease, an empty panel. Nothing here is silent: a check that cannot run (no brand, a photo whose size is unknown) says so
//     in `notChecked`.

/** The printer's minimum and design safe zones inside every trim and on each side of every crease (template-copy, one spec). */
const PRINT_MIN_SAFE_PT = TRIFOLD_LETTER_SHEET.minSafeIn * 72
const PRINT_DESIGN_SAFE_PT = TRIFOLD_LETTER_SHEET.designSafeIn * 72
/** Printed words under this many points are refused; under the second, flagged. Screen pieces: under 14 px refused. */
const PRINT_TEXT_MIN_PT = 6
const PRINT_TEXT_WARN_PT = 7
const SCREEN_TEXT_MIN_PX = MIN_IMPRINT_PX

export type PrintQaCode =
  | "fold_cross" | "trim_cross" | "canvas_clip" | "mark_fold" | "face_fold" | "qr_quiet" | "fine_print"
  | "qr_unplaced" | "qr_small" | "photo_missing" | "logo_missing" | "field_empty" | "license_missing" | "low_ppi"
  | "fold_near" | "trim_near" | "text_overflow" | "word_broken" | "art_sliver" | "contrast" | "focus_fold" | "panel_empty" | "imprint_panel"
  | "text_covered" | "text_collide" | "photo_text"
export interface PrintQaFinding { level: "blocker" | "warning"; area: "layout" | "content"; code: PrintQaCode; page: number; layerId: string | null; layer: string | null; message: string }
interface PrintQaReport {
  ok: boolean
  blockers: PrintQaFinding[]
  warnings: PrintQaFinding[]
  /** What was looked at (the denominator) and what could not be judged here (a blind spot is said, never assumed clean). */
  checked: { pages: number; layers: number; folds: number; texts: number; photos: number; codes: number }
  notChecked: string[]
}
interface QaOpts {
  listing?: DesignListingFacts | null
  facts?: DesignBoundFacts | null
  /** image layer id → the photo's pixel size (the editor knows it once a photo is chosen; the export re-reads it). */
  imageSizes?: Record<string, { width: number; height: number } | undefined>
  /** The structure rule asks only for blockers (the near-miss and contrast checks are skipped). */
  blockersOnly?: boolean
}

const finite = (l: { x: unknown; y: unknown; w: unknown; h: unknown }) => [l.x, l.y, l.w, l.h].every((v) => typeof v === "number" && Number.isFinite(v))
const rgbOf = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
function luminance(hex: string): number {
  const [r, g, b] = rgbOf(hex).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
/** WCAG 2 contrast ratio of two #rrggbb colors (1 to 21). */
function contrastRatio(a: string, b: string): number {
  const la = luminance(a), lb = luminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}
const blend = (top: string, under: string, a: number) => `#${rgbOf(top).map((c, i) => Math.round((c * a + rgbOf(under)[i] * (1 - a)) * 255).toString(16).padStart(2, "0")).join("")}`
/** PURE — a gradient's color and opacity at a page point (linear: projected on the axis; radial: the distance over the reach;
 *  padded flat past the ends, as both renderers extend it). */
function gradientAt(g: ReturnType<typeof gradientGeometry>, px: number, py: number): { color: string; opacity: number } {
  let t: number
  if (g.type === "linear") { const vx = g.x2 - g.x1, vy = g.y2 - g.y1, L2 = vx * vx + vy * vy; t = L2 > 0 ? ((px - g.x1) * vx + (py - g.y1) * vy) / L2 : 0 }
  else t = g.r > 0 ? Math.hypot(px - g.cx, py - g.cy) / g.r : 0
  t = Math.max(0, Math.min(1, t))
  const st = g.stops
  if (!st.length) return { color: "#000000", opacity: 0 }
  if (t <= st[0].at) return { color: st[0].color, opacity: st[0].opacity }
  if (t >= st[st.length - 1].at) return { color: st[st.length - 1].color, opacity: st[st.length - 1].opacity }
  const i = st.findIndex((x) => x.at >= t)
  const a = st[i - 1], b = st[i], f = b.at > a.at ? (t - a.at) / (b.at - a.at) : 0
  return { color: blend(b.color, a.color, f), opacity: a.opacity + (b.opacity - a.opacity) * f }
}
/** The curved band's filled top edge at local x (the same cubic shapePath draws), for the "what is under this word" read. */
function bandTopAt(w: number, h: number, lx: number): number {
  const bx = (t: number) => 3 * (1 - t) ** 2 * t * 0.28 * w + 3 * (1 - t) * t ** 2 * 0.62 * w + t ** 3 * w
  let lo = 0, hi = 1
  for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (bx(m) < lx) lo = m; else hi = m }
  const t = (lo + hi) / 2
  return (1 - t) ** 3 * 0.42 * h + 3 * (1 - t) ** 2 * t * -0.05 * h + 3 * (1 - t) * t ** 2 * 0.78 * h + t ** 3 * 0.12 * h
}
/** Does a filled shape cover the point (page coordinates)? */
function shapeCovers(s: ShapeLayer, px: number, py: number): boolean {
  if (px < s.x || px > s.x + s.w || py < s.y || py > s.y + s.h) return false
  if (s.shape === "ellipse") { const rx = s.w / 2, ry = s.h / 2; return ((px - s.x - rx) / rx) ** 2 + ((py - s.y - ry) / ry) ** 2 <= 1 }
  if (s.shape === "band") { const top = bandTopAt(s.w, s.h, px - s.x), ly = py - s.y; return s.flip ? ly <= s.h - top : ly >= top }
  return s.shape === "rect" || (s.shape === "rule" && s.h >= 4)
}
/** The color printed under a point of layer `li` on a page: the topmost earlier filled shape (translucent ones blended), else the
 *  page. null = a photo is under it (its colors are not known here). */
function colourUnder(page: DesignPage, li: number, px: number, py: number, brand: DesignBrand): string | null {
  const bg = resolveColor(page.background, brand) ?? "#ffffff"
  const at = (i: number): string | null => {
    for (let j = i - 1; j >= 0; j--) {
      const o = page.layers[j]
      if (!o || o.hidden || !finite(o)) continue
      if (o.kind === "image" && o.role === "photo" && px >= o.x && px <= o.x + o.w && py >= o.y && py <= o.y + o.h) return null
      // ZT2: a GRADIENT (a photo scrim) is read at the point — its color and opacity there, on the same axis and stops the
      // renderers draw — so words on the solid end of a scrim are judged against that color, and words where it is still clear
      // enough to show the photo read as "on a photo".
      const grad = o.kind === "shape" && o.gradient && Array.isArray(o.gradient.stops) && o.gradient.stops.length >= 2 ? gradientAt(gradientGeometry(o.gradient, o, brand), px, py) : null
      if (o.kind !== "shape" || o.shape === "icon" || (!o.fill && !grad) || !shapeCovers(o, px, py)) continue
      const c = grad ? grad.color : resolveColor(o.fill, brand)
      if (!c) continue
      const a = Math.max(0, Math.min(1, (o.opacity ?? 1) * (grad ? grad.opacity : 1)))
      if (a >= 0.999) return c
      if (a <= 0.001) continue
      const below = at(j)
      return below ? blend(c, below, a) : a >= 0.85 ? c : null
    }
    return bg
  }
  return at(li)
}

/** Where a fold sits, in words ("a fold (3.625 in from the left edge, between Inside flap and Back)"). */
function foldWords(side: DesignSide | null, f: number): string {
  const i = side ? side.folds.findIndex((x) => Math.abs(x - f) < 0.01) : -1
  const a = side && i >= 0 ? side.panels[i]?.label : null, b = side && i >= 0 ? side.panels[i + 1]?.label : null
  return `a fold (${(f / 72).toFixed(4).replace(/0+$/, "").replace(/\.$/, "")} in from the left edge${a && b ? `, between ${a} and ${b}` : ""})`
}

/** PURE — every print finding for a design (see the header above). The brand may be null (the color, field and License # checks
 *  then report themselves as not run). */
function printQaFindings(doc: DesignDocument, brand: DesignBrand | null, opts: QaOpts = {}): PrintQaFinding[] {
  const out: PrintQaFinding[] = []
  if (!doc || !isDesignSizeKey(doc.size) || !Array.isArray(doc.pages)) return out
  // ROUND 2 (ZT2): the check judges what PRINTS — each record-shaped field as the rows, strip or held panel it draws (a finding on a
  // part names the layer the agent placed: `add` below reads the id before its dot)
  if (brand) doc = { ...doc, pages: doc.pages.map((p) => (p && Array.isArray(p.layers) ? { ...p, layers: expandDesignLayers(p.layers, brand, opts.listing ?? null, opts.facts ?? null, DESIGN_SIZES[doc.size].print) } : p)) }
  const size = DESIGN_SIZES[doc.size] as DesignSize
  const W = size.width, H = size.height
  const sellerQr = isDesignArtifactType(doc.artifactType) && sellerQrDesignTypes().has(doc.artifactType)
  const add = (level: PrintQaFinding["level"], area: PrintQaFinding["area"], code: PrintQaCode, page: number, l: DesignLayer | null, message: string) =>
    out.push({ level, area, code, page, layerId: l ? String(l.id).replace(/\..*$/, "") : null, layer: l ? String(l.name ?? l.kind).slice(0, 40) : null, message })
  const inches = (pt: number) => `${(Math.max(0, pt) / 72).toFixed(2)} in`
  doc.pages.forEach((p, pi) => {
    if (!p || !Array.isArray(p.layers)) return
    const folds = designFolds(doc.size, pi)
    const side = designSide(doc.size, pi)
    const where = side ? `Page ${pi + 1} (${side.name})` : `Page ${pi + 1}`
    // the box the printed words actually occupy (their widest line, their lines' height) — what covering and collision are judged on
    const inks: Array<{ li: number; l: DesignLayer; box: { x: number; y: number; w: number; h: number } }> = []
    p.layers.forEach((l, li) => {
      if (!l || typeof l !== "object" || l.hidden || !finite(l)) return
      const name = `${where}, "${String(l.name ?? l.kind).slice(0, 40)}"`
      const words = l.kind === "text" || l.kind === "field" || l.kind === "imprint"
      const mark = l.kind === "image" && l.role === "logo"
      const portrait = l.kind === "image" && l.role === "photo" && l.mask === "circle"
      // the code's square, quiet zone included (the renderer draws the 4-module margin inside the layer's square)
      // a rotated layer is judged by the box it actually covers (round Z: ZS rotation meets ZT's print QA; a QR never rotates)
      const box = l.kind === "qr" ? { x: l.x, y: l.y, w: Math.min(l.w, l.h), h: Math.min(l.w, l.h) } : layerBounds(l)
      // ── creases ──
      if (words || l.kind === "qr" || mark || portrait) {
        const cross = folds.find((f) => box.x < f - 0.5 && box.x + box.w > f + 0.5)
        if (cross != null) {
          if (words) add("blocker", "layout", "fold_cross", pi, l, `${name} runs across ${foldWords(side, cross)} — the crease would split it across two panels. Keep it inside one panel.`)
          else if (l.kind === "qr") add("blocker", "layout", "fold_cross", pi, l, `${name}: the QR code runs across ${foldWords(side, cross)} — a creased code (or its quiet zone) does not scan. Keep it inside one panel.`)
          else if (mark) add("blocker", "layout", "mark_fold", pi, l, `${name}: the logo runs across ${foldWords(side, cross)} — the crease would break the mark. Keep it inside one panel.`)
          else add("blocker", "layout", "face_fold", pi, l, `${name}: the portrait runs across ${foldWords(side, cross)} — the crease would run through a face. Keep it inside one panel.`)
        } else if (!opts.blockersOnly && (words || l.kind === "qr" || mark)) {
          const near = folds.map((f) => ({ f, d: box.x + box.w <= f ? f - (box.x + box.w) : box.x - f })).sort((a, b) => a.d - b.d)[0]
          if (near && near.d < PRINT_DESIGN_SAFE_PT - 0.01) add("warning", "layout", "fold_near", pi, l, `${name} sits ${inches(near.d)} from ${foldWords(side, near.f)} — keep at least ${TRIFOLD_LETTER_SHEET.designSafeIn} in clear of a crease${near.d < PRINT_MIN_SAFE_PT ? ` (it is inside the ${TRIFOLD_LETTER_SHEET.minSafeIn} in minimum)` : ""}.`)
        }
      }
      if (!opts.blockersOnly && l.kind === "image" && l.role === "photo" && !portrait && folds.length) {
        const nw = opts.imageSizes?.[l.id]?.width ?? l.naturalWidth ?? 0, nh = opts.imageSizes?.[l.id]?.height ?? l.naturalHeight ?? 0
        const r = imageRect(l, nw > 0 ? nw : l.w, nh > 0 ? nh : l.h)
        const fx = r.x + Math.min(1, Math.max(0, l.focusX ?? 0.5)) * r.w
        const f = folds.find((x) => Math.abs(x - fx) < 18 && box.x < x && box.x + box.w > x)
        if (f != null) add("warning", "layout", "focus_fold", pi, l, `${name}: the photo's focal point is on ${foldWords(side, f)} — move the focal point (or the photo) so the subject is not creased.`)
      }
      // ── the trim (print) or the canvas edge (screen) ──
      if (words && l.kind !== "imprint" || l.kind === "qr" || mark) {
        const d = Math.min(box.x, box.y, W - (box.x + box.w), H - (box.y + box.h))
        if (d < -0.5) {
          const what = l.kind === "qr" ? "the QR code runs off the page" : mark ? "the logo runs off the page" : "the words run off the page"
          add("blocker", "layout", size.print ? "trim_cross" : "canvas_clip", pi, l, `${name}: ${what} — ${size.print ? "the trim would cut it" : "it would be clipped"}. Move it inside the ${size.print ? "trim" : "canvas"}.`)
        } else if (!opts.blockersOnly && size.print && d < PRINT_DESIGN_SAFE_PT - 0.01) {
          add("warning", "layout", "trim_near", pi, l, `${name} sits ${inches(d)} from the trim — keep at least ${TRIFOLD_LETTER_SHEET.designSafeIn} in inside it${d < PRINT_MIN_SAFE_PT ? ` (it is inside the ${TRIFOLD_LETTER_SHEET.minSafeIn} in minimum, where the cut can wander)` : ""}.`)
        }
      }
      if (portrait && size.print) {
        const d = Math.min(box.x, box.y, W - (box.x + box.w), H - (box.y + box.h))
        if (d < -0.5) add("blocker", "layout", "trim_cross", pi, l, `${name}: the portrait runs off the page — the trim would cut through it. Move it inside the trim.`)
      }
      // ── a code's quiet zone: nothing drawn after it may overlap its square ──
      if (l.kind === "qr") {
        const over = p.layers.slice(li + 1).find((o) => o && !o.hidden && finite(o) && overlaps(o, box) && !(o.kind === "shape" && (o.fill == null || (o.opacity ?? 1) === 0) && !o.stroke))
        if (over) add("blocker", "layout", "qr_quiet", pi, l, `${name}: "${String(over.name ?? over.kind).slice(0, 40)}" is drawn over the QR code — it eats the code's 4-module quiet zone, so a phone may not read it. Move it, or send it behind.`)
        if (!l.scanUrl || !l.qrCodeId) add("blocker", "content", "qr_unplaced", pi, l, `${name}: place the QR code from the panel (or remove the layer) — an unplaced code prints nothing.`)
        if (!opts.blockersOnly) {
          const side2 = box.w
          const n = l.scanUrl ? qrModules(l.scanUrl).n : 21
          const moduleMm = size.print ? (side2 / (n + 2 * QR_QUIET)) / 72 * 25.4 : 0
          const small = size.print ? side2 < QR_PLACEMENT_MINIMUMS.printMinSideIn * 72 - 0.01 || moduleMm < QR_PLACEMENT_MINIMUMS.printModuleMm : side2 / (n + 2 * QR_QUIET) < QR_PLACEMENT_MINIMUMS.screenModulePx
          if (small) add(sellerQr ? "blocker" : "warning", "content", "qr_small", pi, l, `${name}: the QR code is ${size.print ? `${inches(side2)} across (${moduleMm.toFixed(2)} mm a module)` : `${Math.round(side2)} px across`} — under what a phone reads reliably (${size.print ? `${QR_PLACEMENT_MINIMUMS.printMinSideIn} in and ${QR_PLACEMENT_MINIMUMS.printModuleMm} mm a module` : `${QR_PLACEMENT_MINIMUMS.screenModulePx} px a module`}). Make it larger.`)
        }
      }
      // ── fine print ──
      if (l.kind === "text" || l.kind === "field") {
        const fs = Number(l.fontSize)
        if (size.print && fs < PRINT_TEXT_MIN_PT) add("blocker", "layout", "fine_print", pi, l, `${name}: ${fs} pt type is too small to print legibly (at least ${PRINT_TEXT_MIN_PT} pt). Make it larger.`)
        else if (!size.print && fs < SCREEN_TEXT_MIN_PX) add("blocker", "layout", "fine_print", pi, l, `${name}: ${fs} px type is too small to read on a phone (at least ${SCREEN_TEXT_MIN_PX} px). Make it larger.`)
        else if (!opts.blockersOnly && size.print && fs < PRINT_TEXT_WARN_PT) add("warning", "layout", "fine_print", pi, l, `${name}: ${fs} pt type is at the edge of legible in print — ${PRINT_TEXT_WARN_PT} pt or more reads comfortably.`)
      }
      if (opts.blockersOnly) return
      // ── content the export will refuse ──
      if (l.kind === "image" && l.role === "photo" && (!l.assetRef || !l.src)) add("blocker", "content", "photo_missing", pi, l, `${name}: choose a photo from your media library (or remove the layer) — an empty slot prints as a hole.`)
      // round QZ pass 2 (lane FQ2): a SHOWN logo slot when the brand kit has no logo. The export refuses it (design-store.ts
      // prepareExport: "your brand kit has no logo"), but the check did not name it — so "N to fix" was one short of what the export
      // refuses, and the canvas printed the reason on the piece instead (reviewer S2, studio-editor). The check says it now.
      if (mark && brand && !(typeof brand.logoUrl === "string" && brand.logoUrl.trim())) add("blocker", "content", "logo_missing", pi, l, `${name}: your brand kit has no logo — add one in Brand, or hide this layer. An empty logo slot prints nothing.`)
      if (l.kind === "image" && l.role === "photo" && size.print) {
        const s = opts.imageSizes?.[l.id] ?? (l.naturalWidth && l.naturalHeight ? { width: l.naturalWidth, height: l.naturalHeight } : undefined)
        if (s && s.width > 0 && s.height > 0) {
          const ppi = effectivePpi(l, s.width, s.height)
          if (ppi < PRINT_PPI_REFUSE) add("blocker", "content", "low_ppi", pi, l, `${name}: the photo prints at ${Math.round(ppi)} pixels per inch — under ${PRINT_PPI_REFUSE}, too soft to print. Use a larger file or make the photo smaller.`)
          else if (ppi < PRINT_PPI_WARN) add("warning", "content", "low_ppi", pi, l, `${name}: the photo prints at ${Math.round(ppi)} ppi — acceptable, but ${PRINT_PPI_WARN}+ looks sharper.`)
        }
      }
      if (l.kind === "field" && brand && isDesignFieldKey(l.field) && !DESIGN_SOURCED_FIELDS.has(l.field) && !fieldShown(l, brand, opts.listing ?? null, opts.facts ?? null) && !(l.field.startsWith("listing.") && !opts.listing) && l.field !== "issue.label" && l.field !== "brokerage.postal_address") {
        add("blocker", "content", "field_empty", pi, l, `${name}: your ${l.field.startsWith("listing.") ? "listing" : "brand kit"} has no ${DESIGN_FIELDS[l.field].toLowerCase()} — add it (or remove the layer); nothing is printed in its place.`)
      }
      // ── words that run past their box (they are never clipped — they would print over what is below) ──
      if ((l.kind === "text" || l.kind === "field") && Number(l.fontSize) > 0) {
        const value = l.kind === "text" ? (l.caps ? l.text.toUpperCase() : l.text) : brand ? fieldShown(l, brand, opts.listing ?? null, opts.facts ?? null)?.text ?? null : null
        // ZT2: every measurement below is on the layer's OWN face (the display serif is narrower than the text face)
        const face = l.face ?? null
        if (!(typeof value === "string" && value.trim()) && l.kind === "field" && isDesignFieldKey(l.field)) {
          // an unbound field still takes room: judge its collisions on its label set at its size (the editor's placeholder)
          const lh0 = l.lineHeight ?? 1.2
          const lines0 = layoutText(DESIGN_FIELDS[l.field], l.fontSize, l.w, face), placed0 = placeLines(lines0, l, l.fontSize, l.align ?? "left", lh0, false, face)
          const ix = Math.min(...placed0.map((x) => x.x)), iw = Math.max(1, ...placed0.map((x) => x.x + textWidth(x.text, l.fontSize, face))) - ix
          inks.push({ li, l, box: { x: ix, y: l.y, w: iw, h: lines0.length * lineAdvance(l.fontSize, lh0) - 0.2 * l.fontSize } })
        }
        if (typeof value === "string" && value.trim()) {
          const lh = l.kind === "text" ? l.lineHeight ?? 1.25 : l.lineHeight ?? 1.2
          const lines = layoutText(value, l.fontSize, l.w, face)
          const need = lines.length * lineAdvance(l.fontSize, lh) - (lh - 1) * l.fontSize
          {
            const placed0 = placeLines(lines, l, l.fontSize, l.align ?? "left", lh, false, face)
            const ix = Math.min(...placed0.map((x) => x.x)), iw = Math.max(1, ...placed0.map((x) => x.x + textWidth(x.text, l.fontSize, face))) - ix
            inks.push({ li, l, box: { x: ix, y: l.y, w: iw, h: need } })
          }
          if (need > l.h + 0.5) add("warning", "layout", "text_overflow", pi, l, `${name}: the words need ${Math.ceil(need)}${size.unit} of height and the box is ${Math.round(l.h)}${size.unit} — they run past it (nothing is cut; they would print over what is below). Shorten them or make the box taller.`)
          const broken = value.split(/\s+/).find((w) => w && textWidth(w, l.fontSize, face) > l.w + 0.5)
          if (broken) add("warning", "layout", "word_broken", pi, l, `${name}: "${broken.slice(0, 24)}" is wider than its box and breaks mid-word. Widen the box or shorten the word.`)
          // ── contrast against what is printed under the words ──
          if (brand) {
            const color = resolveColor(l.color, brand) ?? "#12223a"
            const placed = placeLines(lines, l, l.fontSize, l.align ?? "left", lh, false, face)
            const inkW = Math.max(1, ...placed.map((x) => textWidth(x.text, l.fontSize, face)))
            const x0 = Math.min(...placed.map((x) => x.x)), top = l.y, bottom = l.y + Math.min(l.h, need)
            const pts: Array<[number, number]> = [[x0 + 2, top + l.fontSize * 0.5], [x0 + inkW / 2, (top + bottom) / 2], [Math.min(x0 + inkW, l.x + l.w) - 2, bottom - l.fontSize * 0.4]]
            const under = pts.map(([x, y]) => colourUnder(p, li, x, y, brand))
            const known = under.filter((c): c is string => !!c)
            if (known.length < under.length) add("warning", "layout", "photo_text", pi, l, `${name}: the words sit on a photo — how well they read depends on the picture. Put a panel or a band of color behind them.`)
            if (known.length) {
              const worst = Math.min(...known.map((c) => contrastRatio(color, c)))
              const ptEq = size.print ? l.fontSize : (l.fontSize * 480) / W
              const need2 = ptEq >= 18 || (l.bold && ptEq >= 14) ? 3 : 4.5
              if (worst < need2 - 0.005) add("warning", "layout", "contrast", pi, l, `${name}: the words are ${worst.toFixed(1)}:1 against what is behind them — ${need2}:1 reads for everyone. Pick a darker or lighter color, or a panel behind them.`)
            }
          }
        }
      }
      // ── the fine print against what is printed under it ──
      if (l.kind === "imprint" && brand) {
        const need = Math.min(l.h, imprintNeededHeight(l, brand)), color = resolveColor(l.color, brand) ?? "#12223a"
        const under = ([[l.x + 2, l.y + 4], [l.x + l.w / 2, l.y + need / 2], [l.x + l.w - 2, l.y + need - 4]] as Array<[number, number]>).map(([x, y]) => colourUnder(p, li, x, y, brand))
        const known = under.filter((c): c is string => !!c)
        if (known.length < under.length) add("warning", "layout", "photo_text", pi, l, `${name}: the fine print sits on a photo — it must read on any picture. Keep it on a plain panel or the page.`)
        else if (Math.min(...known.map((c) => contrastRatio(color, c))) < 4.5 - 0.005) add("warning", "layout", "contrast", pi, l, `${name}: the fine print is ${Math.min(...known.map((c) => contrastRatio(color, c))).toFixed(1)}:1 against what is behind it — 4.5:1 reads for everyone.`)
      }
      // ── art that stops just short of the trim leaves a hairline of paper after the cut ──
      if (size.print && ((l.kind === "shape" && (l.shape === "rect" || l.shape === "band") && l.fill) || (l.kind === "image" && l.role === "photo" && !portrait))) {
        const gaps = [box.x, box.y, W - (box.x + box.w), H - (box.y + box.h)]
        const g = gaps.find((x) => x > 0.5 && x < 6)
        if (g != null) add("warning", "layout", "art_sliver", pi, l, `${name} stops ${g.toFixed(1)} pt short of the trim — run it to the edge (it bleeds) or pull it well inside, or the cut can leave a hairline of paper.`)
      }
    })
    if (!opts.blockersOnly) {
      // ── words a later layer hides, and words printed on top of other words (the imprint's own rules are the validator's) ──
      const hit = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 1 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 1
      const solid = (o: DesignLayer) => o.kind === "image" || o.kind === "qr" || (o.kind === "shape" && o.shape !== "icon" && !!o.fill && (o.opacity ?? 1) >= 0.5 && (o.shape !== "rule" || o.h >= 4))
      const nm = (l: DesignLayer) => `${where}, "${String(l.name ?? l.kind).slice(0, 40)}"`
      for (const k of inks) {
        const over = p.layers.slice(k.li + 1).find((o) => o && !o.hidden && finite(o) && solid(o) && hit(o.kind === "qr" ? { x: o.x, y: o.y, w: Math.min(o.w, o.h), h: Math.min(o.w, o.h) } : o, k.box))
        if (over) add("warning", "layout", "text_covered", pi, k.l, `${nm(k.l)}: "${String(over.name ?? over.kind).slice(0, 40)}" is drawn over these words — they would be hidden. Move one, or send it behind.`)
        const clash = inks.find((m) => m.li > k.li && hit(m.box, k.box))
        if (clash) add("warning", "layout", "text_collide", pi, clash.l, `${nm(clash.l)}: these words print on top of "${String(k.l.name ?? k.l.kind).slice(0, 40)}" — move one of them.`)
      }
    }
    if (opts.blockersOnly || !side) return
    // ── each panel of a folded side carries something, and the outside's fine print sits on the folded back or the flap ──
    side.panels.forEach((pn) => {
      const inPanel = p.layers.filter((l) => l && !l.hidden && finite(l) && l.kind !== "shape" && l.x >= pn.x - 0.5 && l.x + l.w <= pn.x + pn.w + 0.5)
      if (!inPanel.some((l) => l.kind === "text" || l.kind === "field" || l.kind === "qr" || l.kind === "imprint")) add("warning", "content", "panel_empty", pi, null, `${where}: the ${pn.label} panel carries no words — ${pn.purpose.charAt(0).toLowerCase()}${pn.purpose.slice(1)}`)
    })
    const imp = p.layers.find((l) => l && l.kind === "imprint" && finite(l))
    const cover = side.panels.find((x) => x.role === "cover")
    if (imp && cover && imp.x >= cover.x - 0.5 && imp.x + imp.w <= cover.x + cover.w + 0.5) add("warning", "layout", "imprint_panel", pi, imp, `${where}: the fine print sits on the front cover — the folded back or the flap is where a reader (and a regulator) expects it.`)
  })
  if (brand && size.print && !brand.licenseLine && !brand.brokerageLicenseLine && !opts.blockersOnly) add("blocker", "content", "license_missing", 0, null, "No License # is on file in your brand settings — a printed piece is not produced without it.")
  return out
}

/** PURE — the print QA report: findings split by level, the denominator, and what could not be judged here (read by the panel
 *  below; the save rule reads the same findings through validateDesignStructure). */
function printQa(doc: DesignDocument, brand: DesignBrand | null, opts: Omit<QaOpts, "blockersOnly"> = {}): PrintQaReport {
  const f = printQaFindings(doc, brand, opts)
  const pages = Array.isArray(doc?.pages) ? doc.pages : []
  const all = pages.flatMap((p) => (Array.isArray(p?.layers) ? p.layers : []))
  const notChecked = [
    ...(brand ? [] : ["color contrast, empty brand fields and the License # (no brand kit was read)"]),
    ...(all.some((l) => l?.kind === "image" && l.role === "photo" && !(opts.imageSizes?.[l.id] || (l.naturalWidth && l.naturalHeight))) ? ["the print resolution of photos whose pixel size is not known yet (the export reads every file and refuses under 150 ppi)"] : []),
    ...(isDesignSizeKey(doc?.size) && DESIGN_SIZES[doc.size].print ? ["ink, paper, color on press and the physical fold — a proof print is the only check of those"] : []),
    "what is inside a photo (a face or a subject is judged from the focal point and the portrait mask only)",
  ]
  return {
    ok: !f.some((x) => x.level === "blocker"),
    blockers: f.filter((x) => x.level === "blocker"),
    warnings: f.filter((x) => x.level === "warning"),
    checked: {
      pages: pages.length, layers: all.length, folds: pages.reduce((a, _p, i) => a + designFolds(doc.size, i).length, 0),
      texts: all.filter((l) => l?.kind === "text" || l?.kind === "field").length, photos: all.filter((l) => l?.kind === "image" && l.role === "photo").length, codes: all.filter((l) => l?.kind === "qr").length,
    },
    notChecked,
  }
}

/** PURE — the fold map of a folded design: each printed side's panels (role, label, x, width in points and inches, the design safe
 *  span inside it) and its creases. Empty for a flat size. */
function foldMap(doc: Pick<DesignDocument, "size" | "pages">): Array<{ page: number; side: "outside" | "inside"; folds: readonly number[]; panels: Array<{ role: TrifoldPanelRole; label: string; purpose: string; x: number; w: number; widthIn: number; safeFrom: number; safeTo: number }> }> {
  if (!isDesignSizeKey(doc.size)) return []
  return (doc.pages ?? []).flatMap((_p, pi) => {
    const s = designSide(doc.size, pi)
    if (!s) return []
    return [{ page: pi, side: s.name, folds: s.folds, panels: s.panels.map((pn) => ({ role: pn.role, label: pn.label, purpose: pn.purpose, x: pn.x, w: pn.w, widthIn: pn.w / 72, safeFrom: pn.x + PRINT_DESIGN_SAFE_PT, safeTo: pn.x + pn.w - PRINT_DESIGN_SAFE_PT })) }]
  })
}

/** The editor's image map for every page (the canvas builds one for the page it shows; the previews need all of them). */
function editorImages(doc: DesignDocument, brand: DesignBrand): Record<string, { href: string; width: number; height: number }> {
  const m: Record<string, { href: string; width: number; height: number }> = {}
  for (const p of doc.pages) for (const l of p.layers) {
    if (l.kind !== "image") continue
    if (l.role === "logo" && brand.logoUrl) m[l.id] = { href: brand.logoUrl, width: l.naturalWidth || l.w, height: l.naturalHeight || l.h }
    if (l.role === "photo" && l.src && /^https:\/\//.test(l.src)) m[l.id] = { href: l.src, width: l.naturalWidth || l.w, height: l.naturalHeight || l.h }
  }
  return m
}

/** PURE — a FOLDED view of a tri-fold (template-copy TRIFOLD_LETTER_SHEET.foldedViews: the front cover, the back, the cover opened
 *  onto the flap, the inside opened flat), composed from the same page renders the editor and the PNG draw — each panel is the
 *  page cropped to that panel, so what the preview shows is what prints there. null for a flat size or a missing side. */
function trifoldPreviewSvg(doc: DesignDocument, view: number, ctx: SvgContext, opts: { pixelHeight?: number } = {}): string | null {
  const v = TRIFOLD_LETTER_SHEET.foldedViews[view]
  if (!v || !designSide(doc.size, 0) || doc.pages.length < 2) return null
  const H = DESIGN_SIZES[doc.size].height
  const pageOf = (s: "outside" | "inside") => (s === "outside" ? 0 : 1)
  const parts = v.panels.map(([s, i]) => ({ pi: pageOf(s), pn: designSide(doc.size, pageOf(s))!.panels[i] }))
  const W = parts.reduce((a, x) => a + x.pn.w, 0)
  const ph = opts.pixelHeight ?? H
  const pw = Math.round((ph * W) / H)
  let x = 0
  const body = parts.map(({ pi, pn }, j) => {
    const inner = pageSvg(doc, pi, ctx)
    const at = x
    x += pn.w
    // a soft crease shadow where two panels meet in an opened view
    const crease = j > 0 ? `<rect x="${num(at - 6)}" y="0" width="12" height="${num(H)}" fill="url(#crease)"/>` : ""
    return `<svg x="${num(at)}" y="0" width="${num(pn.w)}" height="${num(H)}" viewBox="${num(pn.x)} 0 ${num(pn.w)} ${num(H)}" overflow="hidden">${inner}</svg>${crease}`
  }).join("")
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${pw}" height="${ph}" viewBox="0 0 ${num(W)} ${num(H)}" role="img" aria-label="${esc(v.label)}"><defs><linearGradient id="crease" x1="0" x2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="0.5" stop-color="#000" stop-opacity="0.14"/><stop offset="1" stop-color="#000" stop-opacity="0"/></linearGradient></defs>${body}<rect x="0.25" y="0.25" width="${num(W - 0.5)}" height="${num(H - 0.5)}" fill="none" stroke="#000" stroke-opacity="0.18" stroke-width="0.5"/></svg>`
}

/** PURE — one printed side UNFOLDED as the printer sees it: the page with its bleed, the trim line, the design safe zone of every
 *  panel (shaded outside it), each crease dashed and labelled, and each panel named with its width. Flat sizes get the trim, the
 *  bleed and the safe zone. */
function printSpreadSvg(doc: DesignDocument, pageIndex: number, ctx: SvgContext, opts: { pixelWidth?: number } = {}): string {
  const size = DESIGN_SIZES[doc.size] as DesignSize
  const b = size.print ? size.bleed : 0
  const W = size.width, H = size.height
  const pad = size.print ? 22 : 0
  const TW = W + 2 * b + 2 * pad, TH = H + 2 * b + 2 * pad + (size.print ? 16 : 0)
  const px = opts.pixelWidth ?? Math.round(TW)
  const inner = pageSvg(doc, pageIndex, ctx, { bleed: true })
  const side = designSide(doc.size, pageIndex)
  const panels = side?.panels ?? [{ role: "cover" as TrifoldPanelRole, label: "", x: 0, w: W, purpose: "" }]
  const safe = size.print ? PRINT_DESIGN_SAFE_PT : size.safe * 0.25
  const shade = panels.map((pn) => `<path d="M ${num(pn.x)} 0 h ${num(pn.w)} v ${num(H)} h ${num(-pn.w)} Z M ${num(pn.x + safe)} ${num(safe)} v ${num(H - 2 * safe)} h ${num(pn.w - 2 * safe)} v ${num(-(H - 2 * safe))} Z" fill="#d81b60" fill-opacity="0.08" fill-rule="evenodd"/><rect x="${num(pn.x + safe)}" y="${num(safe)}" width="${num(pn.w - 2 * safe)}" height="${num(H - 2 * safe)}" fill="none" stroke="#d81b60" stroke-opacity="0.55" stroke-width="0.6" stroke-dasharray="2 2"/>`).join("")
  const folds = (side?.folds ?? []).map((f) => `<line x1="${num(f)}" y1="${num(-b - 14)}" x2="${num(f)}" y2="${num(H + b + 14)}" stroke="#0a7ea4" stroke-width="0.8" stroke-dasharray="5 3"/>`).join("")
  const labels = size.print ? panels.map((pn) => `<text x="${num(pn.x + pn.w / 2)}" y="${num(H + b + 26)}" font-family="Inter, sans-serif" font-size="8" fill="#334155" text-anchor="middle">${esc(pn.label ? `${pn.label} · ${(pn.w / 72).toFixed(4).replace(/0+$/, "")} in` : `${(W / 72).toFixed(3).replace(/\.?0+$/, "")} × ${(H / 72).toFixed(3).replace(/\.?0+$/, "")} in`)}</text>`).join("") : ""
  const bleedLine = b ? `<rect x="${num(-b)}" y="${num(-b)}" width="${num(W + 2 * b)}" height="${num(H + 2 * b)}" fill="none" stroke="#94a3b8" stroke-width="0.5"/>` : ""
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${Math.round((px * TH) / TW)}" viewBox="${num(-b - pad)} ${num(-b - pad)} ${num(TW)} ${num(TH)}"><rect x="${num(-b - pad)}" y="${num(-b - pad)}" width="${num(TW)}" height="${num(TH)}" fill="#eef1f5"/><svg x="${num(-b)}" y="${num(-b)}" width="${num(W + 2 * b)}" height="${num(H + 2 * b)}">${inner}</svg>${bleedLine}${shade}<rect x="0" y="0" width="${num(W)}" height="${num(H)}" fill="none" stroke="#0f172a" stroke-width="0.7"/>${folds}${labels}</svg>`
}

/** PURE — the editor's PRINT CHECK panel as escaped markup (the editor mounts it with one line). Each finding is a button carrying
 *  its page and layer, so a click selects the layer it names. Colors are the app's theme tokens (light and dark). */
/** PURE — how many print blockers this design carries: the number on the print-check pill below ("N to fix before export") and
 *  the editor's export verdict read this ONE count. Measured by lane ZP on the running app (wave 159 round Z): the trifold editor
 *  said "Ready to export · Every check the export runs passes" directly above "Print check · 6 to fix before export" — the verdict
 *  read only the structure rule's errors (layout blockers), while the export also refuses on the content blockers (a missing
 *  photo, an empty brand field, an unplaced QR code, no License #). One of the two sentences was false on every such design. */
export function printQaBlockerCount(doc: DesignDocument, brand: DesignBrand, opts: { listing?: DesignListingFacts | null; facts?: DesignBoundFacts | null } = {}): number {
  return printQaBlockerList(doc, brand, opts).length
}
/** PURE — the print blockers themselves (wave 159 round QZ, lane FD): what the review view below 1024 px LISTS, so a phone reader is
 *  told what stands between the piece and its export instead of a bare count. The count above is this list's length — one source. */
export function printQaBlockerList(doc: DesignDocument, brand: DesignBrand, opts: { listing?: DesignListingFacts | null; facts?: DesignBoundFacts | null } = {}): Array<{ page: number; layerId: string | null; message: string }> {
  return printQa(doc, brand, { listing: opts.listing ?? null, facts: opts.facts ?? null }).blockers.map((f) => ({ page: f.page, layerId: f.layerId ?? null, message: f.message }))
}
export function printQaPanelHtml(doc: DesignDocument, brand: DesignBrand, opts: { pageIndex?: number; listing?: DesignListingFacts | null; facts?: DesignBoundFacts | null } = {}): string {
  const r = printQa(doc, brand, { listing: opts.listing ?? null, facts: opts.facts ?? null })
  const fm = foldMap(doc)
  const tone = (t: string) => `hsl(var(--${t}))`
  // Round QZ pass 2 (lane FQ2): the quiet lines (the heading, the fold measurements, the captions, "Checked …") were the THEME's
  // muted gray, and the editor's panel is navy in either theme — gray on navy (reviewer S2, studio-editor). They now take the
  // panel's own text color, softened, so they read on whatever surface mounts the panel.
  const quiet = "opacity:.8"
  const pill = r.blockers.length ? [tone("destructive"), `${r.blockers.length} to fix before export`] : r.warnings.length ? [tone("warning"), `Ready — ${r.warnings.length} to look at`] : [tone("success"), "Ready to print"]
  const row = (f: PrintQaFinding) => `<li style="margin:0"><button type="button" data-qa-page="${f.page}" data-qa-layer="${esc(f.layerId ?? "")}" data-qa-code="${f.code}" data-qa-level="${f.level}" data-qa-area="${f.area}" style="display:flex;gap:6px;width:100%;text-align:left;padding:4px 6px;border:0;border-radius:6px;background:transparent;color:inherit;font:inherit;cursor:pointer"><span aria-hidden="true" style="flex:none;margin-top:5px;width:7px;height:7px;border-radius:9999px;background:${f.level === "blocker" ? tone("destructive") : tone("warning")}"></span><span><span style="font-weight:600">${f.level === "blocker" ? "Fix" : "Check"}:</span> ${esc(f.message)}</span></button></li>`
  const list = [...r.blockers, ...r.warnings]
  const shown = list.slice(0, 14)
  const folded = fm.length >= 2 ? `<p style="margin:6px 0 0;${quiet}">${fm.slice(0, 2).map((s) => `${s.side === "outside" ? "Outside" : "Inside"}: ${s.panels.map((pn) => `${esc(pn.label)} ${pn.widthIn.toFixed(4).replace(/0+$/, "")} in`).join(" · ")}`).join("<br/>")}<br/>Folds: outside at ${fm[0].folds.map((f) => `${(f / 72).toFixed(4).replace(/0+$/, "")} in`).join(" and ")}; inside at ${fm[1].folds.map((f) => `${(f / 72).toFixed(4).replace(/0+$/, "")} in`).join(" and ")} — mirrored, so the narrower flap tucks in.</p>` : ""
  let previews = ""
  if (fm.length >= 2) {
    const ctx: SvgContext = { brand, listing: opts.listing ?? null, facts: opts.facts ?? null, images: editorImages(doc, brand), mode: "editor" }
    // (round QZ pass 2, lane FQ2: the four folded views WRAP to the column — the row scrolled sideways with no cue, and "Cover
    // opened" sat cut off at the card's right edge; reviewer S2)
    previews = `<div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:8px" aria-label="Folded previews">${TRIFOLD_LETTER_SHEET.foldedViews.map((v, i) => `<figure style="margin:0;flex:none"><div style="width:fit-content;line-height:0;border-radius:4px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,.25)">${trifoldPreviewSvg(doc, i, ctx, { pixelHeight: 120 }) ?? ""}</div><figcaption style="margin-top:3px;font-size:11px;${quiet}">${esc(v.label)}</figcaption></figure>`).join("")}</div>`
    // the page being edited, UNFOLDED as the printer sees it: bleed, trim, each panel's safe zone and this side's own creases
    const pi = Math.max(0, Math.min(doc.pages.length - 1, Math.trunc(Number(opts.pageIndex ?? 0)) || 0))
    const sideName = fm.find((s) => s.page === pi)?.side === "inside" ? "Inside" : "Outside"
    // Wave 159 round QZ (lane FD): the spread is drawn at 300 px but the panel's column is narrower (261 px at 1440 — reviewer B saw
    // its right 39 px, the cover panel, cut off). The SVG carries a viewBox, so it SCALES to its column: width 100%, height auto.
    previews += `<figure style="margin:8px 0 0" aria-label="Unfolded preview"><div style="border-radius:4px;overflow:hidden">${printSpreadSvg(doc, pi, ctx, { pixelWidth: 300 }).replace(/^<svg /, '<svg style="display:block;width:100%;max-width:100%;height:auto" ')}</div><figcaption style="margin-top:3px;font-size:11px;${quiet}">Unfolded — ${sideName}, with the bleed, the trim, each panel's safe zone and its creases</figcaption></figure>`
  }
  return `<section aria-label="Print check" style="border:1px solid ${tone("border")};border-radius:12px;padding:12px;font-size:12px;line-height:1.4">`
    + `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px"><h4 style="margin:0;font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:.04em;${quiet}">Print check</h4><span style="border-radius:9999px;padding:1px 8px;font-weight:600;color:${pill[0]};border:1px solid ${pill[0]}">${esc(pill[1])}</span></div>`
    // round QZ (lane SB, reviewer S1: at 1440 the issues behind "Fix N issues" sat below a paragraph of panel and fold
    // measurements, off the first screen): the findings FIRST, the previews next, the measurements behind "Panel sizes"
    + (shown.length ? `<ul style="list-style:none;margin:8px 0 0;padding:0;display:grid;gap:2px">${shown.map(row).join("")}</ul>` : `<p style="margin:8px 0 0">Nothing crosses a fold or the trim, every code has its quiet zone and the fine print is legible.</p>`)
    + (list.length > shown.length ? `<p style="margin:4px 0 0;${quiet}">and ${list.length - shown.length} more</p>` : "")
    + previews
    + (folded ? `<details style="margin-top:8px"><summary style="cursor:pointer;font-weight:600">Panel sizes</summary>${folded}</details>` : "")
    + `<p style="margin:8px 0 0;${quiet}">Checked ${r.checked.layers} layers on ${r.checked.pages} page${r.checked.pages === 1 ? "" : "s"}${r.checked.folds ? ` and ${r.checked.folds} folds` : ""}. Not checked here: ${esc(r.notChecked.join("; "))}.</p>`
    + `</section>`
}

/** PURE — every word a person typed into the design (what the fair-housing gate and the approval's content gate read). */
export function designWords(doc: DesignDocument): string {
  return [doc.title, ...doc.pages.flatMap((p) => p.layers.filter((l): l is TextLayer => l.kind === "text").map((l) => l.text))].join("\n")
}

/** PURE — a stable digest of the document (FNV-1a over canonical JSON) — the version fingerprint saved on the row. */
export function designDigest(doc: DesignDocument): string {
  const s = JSON.stringify(doc)
  let h1 = 0x811c9dc5, h2 = 0x01000193
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619) >>> 0; h2 = Math.imul(h2 ^ c, 2246822519) >>> 0 }
  return `${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`
}

// ─── Editing operations (PURE; the editor's undo stack holds whole documents) ───────────────────────────────────────────────

export function mapLayer(doc: DesignDocument, pageIndex: number, id: string, f: (l: DesignLayer) => DesignLayer): DesignDocument {
  return { ...doc, pages: doc.pages.map((p, i) => (i !== pageIndex ? p : { ...p, layers: p.layers.map((l) => (l.id === id ? f(l) : l)) })) }
}
/** z-order: "up" / "down" one step, "front" / "back". The imprint never moves BELOW a layer that would cover it — the save
 *  rule refuses that — but the operation itself is plain so undo stays exact. */
export function reorderLayer(doc: DesignDocument, pageIndex: number, id: string, how: "up" | "down" | "front" | "back"): DesignDocument {
  return {
    ...doc, pages: doc.pages.map((p, i) => {
      if (i !== pageIndex) return p
      const ls = [...p.layers]
      const at = ls.findIndex((l) => l.id === id)
      if (at < 0) return p
      const [l] = ls.splice(at, 1)
      const to = how === "front" ? ls.length : how === "back" ? 0 : how === "up" ? Math.min(ls.length, at + 1) : Math.max(0, at - 1)
      ls.splice(to, 0, l)
      return { ...p, layers: ls }
    }),
  }
}
/** Remove a layer — never the imprint (the button is not offered for it, and this refuses it too). Round Z (lane ZS): it takes the
 *  whole multi-selection as well as one id, and keeps the page's groups whole — a group left with fewer than two members
 *  dissolves. It is the ONE delete op: the round's multi-layer delete was folded onto it rather than written beside it. */
export function removeLayer(doc: DesignDocument, pageIndex: number, id: string | readonly string[]): DesignDocument {
  const set = new Set<string>(typeof id === "string" ? [id] : id)
  return withPage(doc, pageIndex, (p) => normalizeGroups({ ...p, layers: p.layers.filter((l) => !set.has(l.id) || l.kind === "imprint") }))
}
/** A guide the editor draws while snapping: the line (`axis` x = vertical at x=`at`), how far it runs (`from`..`to` on the other
 *  axis — page-long for the page, its margins and center; layer-to-layer otherwise) and what it snapped to. */
export interface SnapGuide { axis: "x" | "y"; at: number; from?: number; to?: number; kind?: "page" | "margin" | "center" | "layer" }
/** An EQUAL-SPACING hint: a gap of `size` from `from` to `to` along `axis`, drawn at `at` on the other axis. */
export interface SpacingHint { axis: "x" | "y"; from: number; to: number; at: number; size: number }
/** Snap a moving box to the page edges and center, the safe area, and the other layers' edges/centers (within `tol`). Round Z
 *  (lane ZS): each guide also says how far to draw it and what it met, and the box snaps to EQUAL SPACING — centered between its
 *  neighbours on a row or column, or repeating a gap already on the page — reported as `gaps` the editor labels. The snap to edges
 *  and centers is exactly what it was (same targets, same order, same tie rule). */
export function snapBox(box: { x: number; y: number; w: number; h: number }, others: Array<{ x: number; y: number; w: number; h: number }>, size: DesignSize, tol = 6): { x: number; y: number; guides: SnapGuide[]; gaps: SpacingHint[] } {
  type T = { v: number; kind: NonNullable<SnapGuide["kind"]>; span?: [number, number] }
  const xs: T[] = [{ v: 0, kind: "page" }, { v: size.safe, kind: "margin" }, { v: size.width / 2, kind: "center" }, { v: size.width - size.safe, kind: "margin" }, { v: size.width, kind: "page" }, ...others.flatMap((o) => [o.x, o.x + o.w / 2, o.x + o.w].map((v): T => ({ v, kind: "layer", span: [o.y, o.y + o.h] })))]
  const ys: T[] = [{ v: 0, kind: "page" }, { v: size.safe, kind: "margin" }, { v: size.height / 2, kind: "center" }, { v: size.height - size.safe, kind: "margin" }, { v: size.height, kind: "page" }, ...others.flatMap((o) => [o.y, o.y + o.h / 2, o.y + o.h].map((v): T => ({ v, kind: "layer", span: [o.x, o.x + o.w] })))]
  const pick = (pos: number, len: number, targets: T[]) => {
    let best: { d: number; v: number; at: number; t: T } | null = null
    for (const t of targets) for (const [off] of [[0], [len / 2], [len]] as Array<[number]>) {
      const dd = Math.abs(pos + off - t.v)
      if (dd <= tol && (!best || dd < best.d)) best = { d: dd, v: t.v - off, at: t.v, t }
    }
    return best
  }
  // EQUAL SPACING on one axis: the neighbours that share the box's row (x) or column (y)
  const spacing = (axis: "x" | "y") => {
    const P = axis === "x" ? "x" : "y", L = axis === "x" ? "w" : "h", Q = axis === "x" ? "y" : "x", M = axis === "x" ? "h" : "w"
    const row = others.filter((o) => o[Q] < box[Q] + box[M] && box[Q] < o[Q] + o[M])
    const before = row.filter((o) => o[P] + o[L] <= box[P] + tol).sort((a, b) => b[P] + b[L] - (a[P] + a[L]))[0]
    const after = row.filter((o) => o[P] >= box[P] + box[L] - tol).sort((a, b) => a[P] - b[P])[0]
    const cands: Array<{ v: number; d: number; gaps: SpacingHint[] }> = []
    const band = (a: typeof box, b: typeof box) => (Math.max(a[Q], b[Q]) + Math.min(a[Q] + a[M], b[Q] + b[M])) / 2
    if (before && after) {
      const v = (before[P] + before[L] + after[P] - box[L]) / 2
      const g = v - (before[P] + before[L])
      if (g > 0) cands.push({ v, d: Math.abs(v - box[P]), gaps: [{ axis, from: before[P] + before[L], to: v, at: band(before, box), size: g }, { axis, from: v + box[L], to: after[P], at: band(after, box), size: g }] })
    }
    // a gap already on the page between two neighbours in this row, repeated beside the box
    const sorted = [...row].sort((a, b) => a[P] - b[P])
    for (let i = 0; i + 1 < sorted.length; i++) {
      const a = sorted[i], b = sorted[i + 1], g = b[P] - (a[P] + a[L])
      if (!(g > 0)) continue
      if (before && before !== a && before !== b) { const v = before[P] + before[L] + g; cands.push({ v, d: Math.abs(v - box[P]), gaps: [{ axis, from: a[P] + a[L], to: b[P], at: band(a, b), size: g }, { axis, from: before[P] + before[L], to: v, at: band(before, box), size: g }] }) }
      if (after && after !== a && after !== b) { const v = after[P] - g - box[L]; cands.push({ v, d: Math.abs(v - box[P]), gaps: [{ axis, from: a[P] + a[L], to: b[P], at: band(a, b), size: g }, { axis, from: v + box[L], to: after[P], at: band(after, box), size: g }] }) }
    }
    return cands.filter((c) => c.d <= tol).sort((a, b) => a.d - b.d)[0] ?? null
  }
  const bx = pick(box.x, box.w, xs), by = pick(box.y, box.h, ys)
  const sx = spacing("x"), sy = spacing("y")
  const useSx = !!sx && (!bx || sx.d < bx.d), useSy = !!sy && (!by || sy.d < by.d)
  const x = useSx ? sx!.v : bx ? bx.v : box.x
  const y = useSy ? sy!.v : by ? by.v : box.y
  const guides: SnapGuide[] = []
  if (bx && !useSx) guides.push({ axis: "x", at: bx.at, kind: bx.t.kind, from: bx.t.span ? Math.min(bx.t.span[0], y) : 0, to: bx.t.span ? Math.max(bx.t.span[1], y + box.h) : size.height })
  if (by && !useSy) guides.push({ axis: "y", at: by.at, kind: by.t.kind, from: by.t.span ? Math.min(by.t.span[0], x) : 0, to: by.t.span ? Math.max(by.t.span[1], x + box.w) : size.width })
  return { x, y, guides, gaps: [...(useSx ? sx!.gaps : []), ...(useSy ? sy!.gaps : [])] }
}
/** Align a layer to the page (left/center/right/top/middle/bottom), inside the safe area for the edges. Round Z (lane ZS): it
 *  aligns the box the layer actually COVERS, so a turned layer's corners land on the safe line rather than its unturned frame (an
 *  upright layer moves exactly as before — its covering box is its own box, and the offset added is 0). It is the ONE page-align
 *  rule: `alignLayers` below calls it for a lone group, the editor for a lone layer. */
export function alignToPage<L extends Box & { rotation?: number }>(l: L, size: DesignSize, how: AlignHow): L {
  const b = layerBounds(l)
  switch (how) {
    case "left": return { ...l, x: size.safe + (l.x - b.x) }
    case "center": return { ...l, x: (size.width - b.w) / 2 + (l.x - b.x) }
    case "right": return { ...l, x: size.width - size.safe - b.w + (l.x - b.x) }
    case "top": return { ...l, y: size.safe + (l.y - b.y) }
    case "middle": return { ...l, y: (size.height - b.h) / 2 + (l.y - b.y) }
    case "bottom": return { ...l, y: size.height - size.safe - b.h + (l.y - b.y) }
  }
}
/** "Apply my brand kit": every literal color becomes its brand token by role (fills → primary, accents → accent, text → ink
 *  on light and white on dark), so the tenant's colors govern the whole piece again. */
export function applyBrandKit(doc: DesignDocument): DesignDocument {
  const tok = (c: DesignColor | null | undefined, fallback: DesignColor): DesignColor | null => (c == null ? null : (BRAND_COLOR_TOKENS as readonly string[]).includes(c) ? c : fallback)
  return {
    ...doc, pages: doc.pages.map((p) => ({
      ...p, background: tok(p.background, "white") ?? "white",
      layers: p.layers.map((l): DesignLayer => {
        if (l.kind === "shape") {
          const s: ShapeLayer = { ...l, fill: tok(l.fill, l.shape === "rule" || l.shape === "icon" || l.shape === "line" ? "brand:accent" : "brand:primary"), stroke: tok(l.stroke ?? null, "brand:accent") }
          // round Z: a gradient's stops become the brand's — primary into secondary, the last stop accent
          if (l.gradient && Array.isArray(l.gradient.stops)) {
            const n = l.gradient.stops.length
            s.gradient = { ...l.gradient, stops: l.gradient.stops.map((st, i) => ({ ...st, color: tok(st.color, i === 0 ? "brand:primary" : i === n - 1 ? "brand:accent" : "brand:secondary") ?? "brand:primary" })) }
          }
          return s
        }
        if (l.kind === "text") return { ...l, color: tok(l.color, "ink") ?? "ink", ...(l.runs ? { runs: l.runs.map((r) => (r.color != null ? { ...r, color: tok(r.color, "brand:primary") ?? "brand:primary" } : r)) } : {}) }
        if (l.kind === "field") return { ...l, color: tok(l.color, "ink") ?? "ink" }
        if (l.kind === "imprint") return { ...l, color: tok(l.color, "ink") ?? "ink" }
        return l
      }),
    })),
  }
}

// ─── Round Z (lane ZS): the professional editor's operations — PURE, client-safe, each one a whole new document ──────────────
//
// The editor never edits a document in place: every gesture is one of these, its result is one undo step (drags coalesce), and the
// SAME functions are what scripts/wave159-zs-guard.ts drives — the guard proves the editor's arithmetic, not a copy of it.

type Page = DesignPage
const pageAt = (doc: DesignDocument, pi: number): Page | null => doc.pages[pi] ?? null
const withPage = (doc: DesignDocument, pi: number, f: (p: Page) => Page): DesignDocument => ({ ...doc, pages: doc.pages.map((p, i) => (i === pi ? f(p) : p)) })
/** PURE — the ids of a layer's group (every member, in z-order), or just the layer when it is in none. */
function groupMembers(page: Page, id: string): string[] {
  const l = page.layers.find((x) => x.id === id)
  if (!l?.groupId) return l ? [id] : []
  return page.layers.filter((x) => x.groupId === l.groupId).map((x) => x.id)
}
/** PURE — expand a selection so a grouped layer brings its whole group (a group selects, moves, resizes and rotates as one). */
export function expandToGroups(page: Page, ids: string[]): string[] {
  const out = new Set<string>()
  for (const id of ids) for (const m of groupMembers(page, id)) out.add(m)
  return page.layers.filter((l) => out.has(l.id)).map((l) => l.id)
}
/** PURE — tidy a page's groups: a group is its members' contiguous run in z-order; a member cut off from its run leaves the group,
 *  a group left with fewer than two members dissolves, and every listed group has members. */
function normalizeGroups(page: Page): Page {
  let layers = page.layers
  const groups = page.groups ?? []
  for (const g of groups) {
    const at = layers.map((l, i) => (l.groupId === g.id ? i : -1)).filter((i) => i >= 0)
    if (!at.length) continue
    // the largest contiguous run keeps the group
    let best: number[] = [], cur: number[] = []
    for (const i of at) { if (cur.length && i !== cur[cur.length - 1] + 1) { if (cur.length > best.length) best = cur; cur = [] } cur.push(i) }
    if (cur.length > best.length) best = cur
    const keep = new Set(best.length >= 2 ? best : [])
    layers = layers.map((l, i) => (l.groupId === g.id && !keep.has(i) ? stripGroup(l) : l))
  }
  const live = new Set(layers.map((l) => l.groupId).filter(Boolean) as string[])
  layers = layers.map((l) => (l.groupId && !groups.some((g) => g.id === l.groupId) ? stripGroup(l) : l))
  const nextGroups = groups.filter((g) => live.has(g.id))
  const out: Page = { ...page, layers }
  if (nextGroups.length) out.groups = nextGroups
  else delete out.groups
  return out
}
function stripGroup<T extends DesignLayer>(l: T): T { const { groupId: _g, ...rest } = l; void _g; return rest as T }
/** PURE — GROUP layers (two or more; never the compliance imprint). The members become one contiguous run at the topmost member's
 *  place, keeping their order, and leave any group they were in. Returns the new group's id, or a refusal in plain words. */
export function groupLayers(doc: DesignDocument, pi: number, ids: string[], name?: string): { ok: true; doc: DesignDocument; groupId: string } | { ok: false; error: string } {
  const p = pageAt(doc, pi)
  if (!p) return { ok: false, error: "That page is not in the design." }
  const set = new Set(ids)
  const members = p.layers.filter((l) => set.has(l.id))
  if (members.some((l) => l.kind === "imprint")) return { ok: false, error: "The compliance imprint stays on its own — it cannot join a group." }
  if (members.length < 2) return { ok: false, error: "Select two or more layers to group." }
  const used = new Set([...(p.groups ?? []).map((g) => g.id), ...p.layers.map((l) => l.id)])
  let n = (p.groups ?? []).length + 1, gid = `grp${n}`
  while (used.has(gid)) gid = `grp${++n}`
  const top = Math.max(...p.layers.map((l, i) => (set.has(l.id) ? i : -1)))
  const rest = p.layers.filter((l) => !set.has(l.id))
  const insertAt = rest.findIndex((l) => p.layers.indexOf(l) > top)
  const grouped = members.map((l) => ({ ...l, groupId: gid }))
  const layers = insertAt < 0 ? [...rest, ...grouped] : [...rest.slice(0, insertAt), ...grouped, ...rest.slice(insertAt)]
  const label = String(name ?? "").trim().slice(0, 60) || `Group ${n}`
  const next = normalizeGroups({ ...p, layers, groups: [...(p.groups ?? []), { id: gid, name: label }] })
  return { ok: true, doc: withPage(doc, pi, () => next), groupId: gid }
}
/** PURE — UNGROUP: the members stay exactly where they are and become separate layers again. */
export function ungroupLayers(doc: DesignDocument, pi: number, groupId: string): DesignDocument {
  return withPage(doc, pi, (p) => normalizeGroups({ ...p, layers: p.layers.map((l) => (l.groupId === groupId ? stripGroup(l) : l)), groups: (p.groups ?? []).filter((g) => g.id !== groupId) }))
}
/** PURE — rename a layer or a group (the layer tree's double-click). */
export function renameLayer(doc: DesignDocument, pi: number, id: string, name: string): DesignDocument {
  const nm = String(name ?? "").trim().slice(0, 60)
  if (!nm) return doc
  return withPage(doc, pi, (p) => (p.groups?.some((g) => g.id === id) ? { ...p, groups: p.groups.map((g) => (g.id === id ? { ...g, name: nm } : g)) } : { ...p, layers: p.layers.map((l) => (l.id === id ? { ...l, name: nm } : l)) }))
}
/** PURE — DRAG-REORDER in the layer tree: move layers (a group moves as its block) so the block's bottom lands at `toIndex` of the
 *  page's remaining layers (0 = the very back). A member dragged out of its group's run leaves the group. */
export function moveLayersTo(doc: DesignDocument, pi: number, ids: string[], toIndex: number): DesignDocument {
  return withPage(doc, pi, (p) => {
    const set = new Set(ids)
    const moving = p.layers.filter((l) => set.has(l.id))
    if (!moving.length) return p
    const rest = p.layers.filter((l) => !set.has(l.id))
    const at = Math.max(0, Math.min(rest.length, Math.round(toIndex)))
    return normalizeGroups({ ...p, layers: [...rest.slice(0, at), ...moving, ...rest.slice(at)] })
  })
}
/** PURE — MOVE layers by (dx, dy). */
export function moveLayers(doc: DesignDocument, pi: number, ids: string[], dx: number, dy: number): DesignDocument {
  if (!dx && !dy) return doc
  const set = new Set(ids)
  return withPage(doc, pi, (p) => ({ ...p, layers: p.layers.map((l) => (set.has(l.id) ? { ...l, x: l.x + dx, y: l.y + dy } : l)) }))
}
/** PURE — NUDGE: the arrow keys move the selection 1 unit (Shift: 10). */
export function nudgeLayers(doc: DesignDocument, pi: number, ids: string[], key: "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown", shift: boolean): DesignDocument {
  const d = shift ? 10 : 1
  return moveLayers(doc, pi, ids, key === "ArrowLeft" ? -d : key === "ArrowRight" ? d : 0, key === "ArrowUp" ? -d : key === "ArrowDown" ? d : 0)
}
/**
 * PURE — RESIZE A SELECTION OR A GROUP AS ONE: every member is mapped from the selection's old box to its new one (its center and
 * its size scale with the box). `scaleText` scales type and outlines with it (a group, and a single box resized from a corner with
 * Shift); otherwise a text box reflows. A member turned a quarter turn scales with the axes swapped; one at another angle scales
 * uniformly (the box it covers grows exactly as the selection does).
 */
export function transformLayers(doc: DesignDocument, pi: number, ids: string[], from: Box, to: Box, opts: { scaleText?: boolean } = {}): DesignDocument {
  if (!(from.w > 0) || !(from.h > 0)) return doc
  const sx = to.w / from.w, sy = to.h / from.h, su = Math.sqrt(Math.abs(sx * sy))
  const set = new Set(ids)
  return withPage(doc, pi, (p) => ({
    ...p, layers: p.layers.map((l): DesignLayer => {
      if (!set.has(l.id)) return l
      const r = Math.abs(normAngle(l.rotation ?? 0))
      const [kx, ky] = r < 0.01 || Math.abs(r - 180) < 0.01 ? [sx, sy] : Math.abs(r - 90) < 0.01 ? [sy, sx] : [su, su]
      const cx = to.x + (l.x + l.w / 2 - from.x) * sx, cy = to.y + (l.y + l.h / 2 - from.y) * sy
      const w = Math.max(1, l.w * kx), h = Math.max(1, l.h * ky)
      let next: DesignLayer = { ...l, x: cx - w / 2, y: cy - h / 2, w, h }
      if (l.kind === "qr") { const s = Math.min(w, h); next = { ...next, w: s, h: s, x: cx - s / 2, y: cy - s / 2 } }
      if (opts.scaleText) {
        const f = Math.min(kx, ky) > 0 ? Math.sqrt(kx * ky) : 1
        if (next.kind === "text") next = { ...next, fontSize: Math.max(4, Math.min(400, Math.round(next.fontSize * f * 10) / 10)), runs: next.runs?.map((rn) => (typeof rn.size === "number" ? { ...rn, size: Math.max(4, Math.min(400, Math.round(rn.size * f * 10) / 10)) } : rn)) }
        else if (next.kind === "field") next = { ...next, fontSize: Math.max(4, Math.min(400, Math.round(next.fontSize * f * 10) / 10)) }
        else if (next.kind === "shape" && next.strokeWidth != null) next = { ...next, strokeWidth: Math.round(next.strokeWidth * f * 100) / 100 }
      }
      return next
    }),
  }))
}
/** PURE — ROTATE layers by `delta` degrees about `pivot` (a group turns about its own center). A QR code and the imprint travel with
 *  the turn but stay upright. */
export function rotateLayers(doc: DesignDocument, pi: number, ids: string[], delta: number, pivot: { x: number; y: number }): DesignDocument {
  if (!delta) return doc
  const set = new Set(ids)
  const t = (delta * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t)
  return withPage(doc, pi, (p) => ({
    ...p, layers: p.layers.map((l): DesignLayer => {
      if (!set.has(l.id)) return l
      const cx = l.x + l.w / 2 - pivot.x, cy = l.y + l.h / 2 - pivot.y
      const nx = pivot.x + cx * c - cy * s, ny = pivot.y + cx * s + cy * c
      const moved = { ...l, x: nx - l.w / 2, y: ny - l.h / 2 }
      if (l.kind === "qr" || l.kind === "imprint") return moved
      const r = normAngle((l.rotation ?? 0) + delta)
      if (r) return { ...moved, rotation: r }
      const { rotation: _r, ...rest } = moved
      void _r
      return rest as DesignLayer
    }),
  }))
}
/** PURE — set one layer's rotation outright (the inspector's angle field), never a QR code's or the imprint's. */
export function setRotation(doc: DesignDocument, pi: number, id: string, deg: number): DesignDocument {
  return mapLayer(doc, pi, id, (l) => {
    if (l.kind === "qr" || l.kind === "imprint") return l
    const r = normAngle(deg)
    if (r) return { ...l, rotation: r }
    const { rotation: _r, ...rest } = l
    void _r
    return rest as DesignLayer
  })
}
export type AlignHow = "left" | "center" | "right" | "top" | "middle" | "bottom"
/** PURE — ALIGN: two or more layers align to the selection's own edges or center (each by the box it actually covers); a single
 *  layer aligns to the page's safe area. A group aligns as one block. */
export function alignLayers(doc: DesignDocument, pi: number, ids: string[], how: AlignHow): DesignDocument {
  const p = pageAt(doc, pi)
  if (!p) return doc
  const size = DESIGN_SIZES[doc.size] as DesignSize
  const units = selectionUnits(p, ids)
  if (!units.length) return doc
  if (units.length === 1) {
    // a lone layer or group goes to the page by the ONE page-align rule, moved as a block by the box it covers
    const b = boundsOf(units[0].layers)!
    const to = alignToPage(b, size, how)
    return moveLayers(doc, pi, units[0].layers.map((l) => l.id), to.x - b.x, to.y - b.y)
  }
  const target: Box = boundsOf(units.flatMap((u) => u.layers))!
  let out = doc
  for (const u of units) {
    const b = boundsOf(u.layers)!
    const dx = how === "left" ? target.x - b.x : how === "center" ? target.x + target.w / 2 - (b.x + b.w / 2) : how === "right" ? target.x + target.w - (b.x + b.w) : 0
    const dy = how === "top" ? target.y - b.y : how === "middle" ? target.y + target.h / 2 - (b.y + b.h / 2) : how === "bottom" ? target.y + target.h - (b.y + b.h) : 0
    out = moveLayers(out, pi, u.layers.map((l) => l.id), dx, dy)
  }
  return out
}
/** PURE — DISTRIBUTE three or more layers (or groups) so the gaps between them are equal, the first and last staying put. */
export function distributeLayers(doc: DesignDocument, pi: number, ids: string[], axis: "x" | "y"): DesignDocument {
  const p = pageAt(doc, pi)
  if (!p) return doc
  const units = selectionUnits(p, ids).map((u) => ({ ...u, b: boundsOf(u.layers)! }))
  if (units.length < 3) return doc
  const P = axis === "x" ? "x" : "y", L = axis === "x" ? "w" : "h"
  units.sort((a, b) => a.b[P] - b.b[P])
  const first = units[0].b, last = units[units.length - 1].b
  const total = units.reduce((s, u) => s + u.b[L], 0)
  const gap = (last[P] + last[L] - first[P] - total) / (units.length - 1)
  let at = first[P] + first[L] + gap
  let out = doc
  for (const u of units.slice(1, -1)) {
    const d = at - u.b[P]
    out = moveLayers(out, pi, u.layers.map((l) => l.id), axis === "x" ? d : 0, axis === "y" ? d : 0)
    at += u.b[L] + gap
  }
  return out
}
/** The selection as units: each group once (all its members), each loose layer on its own. */
function selectionUnits(p: Page, ids: string[]): Array<{ key: string; layers: DesignLayer[] }> {
  const set = new Set(expandToGroups(p, ids))
  const units = new Map<string, DesignLayer[]>()
  for (const l of p.layers) if (set.has(l.id)) { const key = l.groupId ? `g:${l.groupId}` : `l:${l.id}`; units.set(key, [...(units.get(key) ?? []), l]) }
  return [...units.entries()].map(([key, layers]) => ({ key, layers }))
}
/** PURE — DUPLICATE layers (never the imprint), offset so the copy is visible; a duplicated QR code is a new slot to place again
 *  (each code is minted for its own layer). A wholly duplicated group comes back as a new group. Returns the copies' ids. */
export function duplicateLayers(doc: DesignDocument, pi: number, ids: string[], offset = 12): { doc: DesignDocument; ids: string[] } {
  const p = pageAt(doc, pi)
  if (!p) return { doc, ids: [] }
  const set = new Set(ids)
  const taken = new Set(doc.pages.flatMap((pg) => pg.layers.map((l) => l.id)))
  const fresh = (base: string) => { let n = 2, id = `${base.slice(0, 34)}c`; while (taken.has(id)) id = `${base.slice(0, 34)}c${n++}`; taken.add(id); return id }
  const groupsCopied = new Map<string, string>()
  const newGroups: Array<{ id: string; name: string }> = []
  for (const g of p.groups ?? []) {
    const members = p.layers.filter((l) => l.groupId === g.id)
    if (members.length && members.every((l) => set.has(l.id))) {
      let gid = `${g.id.slice(0, 34)}c`, n = 2
      while ((p.groups ?? []).some((x) => x.id === gid) || newGroups.some((x) => x.id === gid) || taken.has(gid)) gid = `${g.id.slice(0, 34)}c${n++}`
      groupsCopied.set(g.id, gid)
      newGroups.push({ id: gid, name: `${g.name} copy`.slice(0, 60) })
    }
  }
  const copies: DesignLayer[] = []
  for (const l of p.layers) {
    if (!set.has(l.id) || l.kind === "imprint") continue
    let c: DesignLayer = { ...l, id: fresh(l.id), name: `${l.name} copy`.slice(0, 60), x: l.x + offset, y: l.y + offset }
    if (c.kind === "qr") c = { ...c, destinationUrl: null, scanUrl: null, qrCodeId: null, slug: null }
    c = c.groupId && groupsCopied.has(c.groupId) ? { ...c, groupId: groupsCopied.get(c.groupId)! } : stripGroup(c)
    copies.push(c)
  }
  if (!copies.length) return { doc, ids: [] }
  const top = Math.max(...p.layers.map((l, i) => (set.has(l.id) ? i : -1)))
  const layers = [...p.layers.slice(0, top + 1), ...copies, ...p.layers.slice(top + 1)]
  const next = normalizeGroups({ ...p, layers, groups: [...(p.groups ?? []), ...newGroups] })
  return { doc: withPage(doc, pi, () => next), ids: copies.map((c) => c.id) }
}
/** PURE — show / hide and lock / unlock (the layer tree's eye and padlock). The imprint can be neither hidden nor unlocked. */
export function toggleLayerFlag(doc: DesignDocument, pi: number, id: string, flag: "hidden" | "locked"): DesignDocument {
  return mapLayer(doc, pi, id, (l) => {
    if (l.kind === "imprint") return l
    const on = !l[flag]
    if (on) return { ...l, [flag]: true }
    const { [flag]: _f, ...rest } = l
    void _f
    return rest as DesignLayer
  })
}

// ─── History: undo / redo with coalesced gestures ────────────────────────────────────────────────────────────────────────────

/** The editor's history: whole documents (every op above returns a new one), newest last. A gesture (one drag, one burst of typing
 *  in one box) is ONE undo step: pushes that carry the same key inside the window coalesce into the first. */
export interface DesignHistory<T = DesignDocument> { past: T[]; future: T[]; key: string | null; at: number }
export const HISTORY_MAX = 100
export const HISTORY_COALESCE_MS = 900
export function historyInit<T = DesignDocument>(): DesignHistory<T> { return { past: [], future: [], key: null, at: 0 } }
/** PURE — record `before` (the document as it was before a change) as an undo step, unless the change continues the same gesture
 *  (same non-null key within `windowMs` of the last push — pass Infinity for a pointer gesture, which is one step however long). */
export function historyPush<T>(h: DesignHistory<T>, before: T, key: string | null, now: number, windowMs = HISTORY_COALESCE_MS): DesignHistory<T> {
  if (key !== null && key === h.key && now - h.at <= windowMs) return { ...h, at: now }
  return { past: [...h.past, before].slice(-HISTORY_MAX), future: [], key, at: now }
}
export function historyUndo<T>(h: DesignHistory<T>, current: T): { h: DesignHistory<T>; doc: T } | null {
  if (!h.past.length) return null
  const doc = h.past[h.past.length - 1]
  return { h: { past: h.past.slice(0, -1), future: [...h.future, current], key: null, at: 0 }, doc }
}
export function historyRedo<T>(h: DesignHistory<T>, current: T): { h: DesignHistory<T>; doc: T } | null {
  if (!h.future.length) return null
  const doc = h.future[h.future.length - 1]
  return { h: { past: [...h.past, current].slice(-HISTORY_MAX), future: h.future.slice(0, -1), key: null, at: 0 }, doc }
}

// ─── Merge and compare: two tabs, one design ─────────────────────────────────────────────────────────────────────────────────

/** Canonical JSON (keys sorted) — two documents are equal when their canonical text is. */
function canon(v: unknown): string {
  if (v === undefined) return "undefined"
  if (v === null || typeof v !== "object") return JSON.stringify(v)
  if (Array.isArray(v)) return `[${v.map(canon).join(",")}]`
  return `{${Object.keys(v as Record<string, unknown>).filter((kk) => (v as Record<string, unknown>)[kk] !== undefined).sort().map((kk) => `${JSON.stringify(kk)}:${canon((v as Record<string, unknown>)[kk])}`).join(",")}}`
}
const same = (a: unknown, b: unknown) => canon(a) === canon(b)
/** One thing both tabs changed differently. `key` names it for a choice; `label` says it in plain words. */
export interface MergeConflict { key: string; label: string; mine: unknown; theirs: unknown }
type Choose = (c: MergeConflict) => "mine" | "theirs"
/** Three-way pick of one value. */
function pick3<T>(base: T, mine: T, theirs: T, conflict: () => MergeConflict, out: MergeConflict[], choose: Choose): T {
  if (same(mine, base)) return theirs
  if (same(theirs, base) || same(mine, theirs)) return mine
  const c = conflict()
  out.push(c)
  return choose(c) === "mine" ? mine : theirs
}
/** Three-way merge of an id-keyed list (pages, layers, groups): changes on each side survive; a thing deleted on one side and
 *  changed on the other is a conflict; the order is theirs unless only mine re-ordered. `mergeItem` merges one thing kept by both. */
function mergeList<T extends { id: string }>(base: T[], mine: T[], theirs: T[], what: (id: string, side: T) => string, mergeItem: (b: T, m: T, t: T) => T, out: MergeConflict[], choose: Choose, keyPrefix: string): T[] {
  const byId = (xs: T[]) => new Map(xs.map((x) => [x.id, x]))
  const B = byId(base), M = byId(mine), Tm = byId(theirs)
  const kept = new Map<string, T>()
  for (const [id, b] of B) {
    const m = M.get(id), t = Tm.get(id)
    if (m && t) { kept.set(id, mergeItem(b, m, t)); continue }
    if (!m && !t) continue
    const survivor = (m ?? t)!
    const changed = !same(survivor, b)
    if (!changed) continue // deleted on one side, untouched on the other: deleted
    const c: MergeConflict = { key: `${keyPrefix}${id}:exists`, label: `${what(id, survivor)}: ${m ? "you changed it; the other tab deleted it" : "you deleted it; the other tab changed it"}`, mine: m ? "kept" : "deleted", theirs: t ? "kept" : "deleted" }
    out.push(c)
    const keep = choose(c) === "mine" ? !!m : !!t
    if (keep) kept.set(id, survivor)
  }
  for (const [id, m] of M) if (!B.has(id)) kept.set(id, m)
  for (const [id, t] of Tm) if (!B.has(id) && !kept.has(id)) kept.set(id, t)
  // order: theirs, unless only mine re-ordered the things all three share
  const shared = (xs: T[]) => xs.filter((x) => B.has(x.id) && M.has(x.id) && Tm.has(x.id)).map((x) => x.id).join("|")
  const mineReordered = shared(mine) !== shared(base), theirsReordered = shared(theirs) !== shared(base)
  const primary = mineReordered && !theirsReordered ? mine : theirs, secondary = primary === mine ? theirs : mine
  const order: string[] = primary.map((x) => x.id).filter((id) => kept.has(id))
  for (const x of secondary) {
    if (!kept.has(x.id) || order.includes(x.id)) continue
    const i = secondary.indexOf(x)
    const prev = secondary.slice(0, i).reverse().find((y) => order.includes(y.id))
    order.splice(prev ? order.indexOf(prev.id) + 1 : 0, 0, x.id)
  }
  for (const id of kept.keys()) if (!order.includes(id)) order.push(id)
  return order.map((id) => kept.get(id)!)
}
/**
 * PURE — MERGE what two tabs saved from the same revision: `base` (what both started from), `mine` (this tab's edit, refused as a
 * conflict) and `theirs` (what the other tab saved). Every change only one side made survives; a property both sides set
 * differently is a CONFLICT the person chooses (default theirs — what is already saved is never silently reverted). A text box's
 * words and their styles merge as one value. The result still has to pass the save like any other edit.
 */
export function mergeDesignDocuments(base: DesignDocument, mine: DesignDocument, theirs: DesignDocument, choose: Choose = () => "theirs"): { doc: DesignDocument; conflicts: MergeConflict[]; clean: boolean } {
  const out: MergeConflict[] = []
  const top = <K extends keyof DesignDocument>(key: K, label: string) => pick3(base[key], mine[key], theirs[key], () => ({ key: `doc:${String(key)}`, label, mine: mine[key], theirs: theirs[key] }), out, choose)
  // round QZ (lane FR-B): ONE name for a page across the conflict dialog — "Outside (page 1)", as the diff above it and the review
  // blockers say it. The choice row said "Page "Outside"" under a diff that said "Page 1" (reviewer S2).
  const pageNo = new Map<string, number>()
  for (const side of [theirs.pages, mine.pages, base.pages]) side.forEach((p, i) => { if (!pageNo.has(p.id)) pageNo.set(p.id, i + 1) })
  const pageName = (id: string, p: Page) => pageLabel(p.name, pageNo.get(id) ?? 0)
  const pages = mergeList(base.pages, mine.pages, theirs.pages, pageName, (b, m, t) => {
    const where = pageName(b.id, t)
    const name = pick3(b.name, m.name, t.name, () => ({ key: `page:${b.id}:name`, label: `${where}: its name`, mine: m.name, theirs: t.name }), out, choose)
    const background = pick3(b.background, m.background, t.background, () => ({ key: `page:${b.id}:background`, label: `${where}: its background`, mine: m.background, theirs: t.background }), out, choose)
    const groups = mergeList(b.groups ?? [], m.groups ?? [], t.groups ?? [], (id, g) => `${where}, group "${g.name ?? id}"`, (gb, gm, gt) => ({ ...gt, name: pick3(gb.name, gm.name, gt.name, () => ({ key: `group:${b.id}:${gb.id}:name`, label: `${where}, group "${gt.name}": its name`, mine: gm.name, theirs: gt.name }), out, choose) }), out, choose, `group:${b.id}:`)
    const layers = mergeList(b.layers, m.layers, t.layers, (id, l) => `${where}, "${String(l.name ?? id).slice(0, 40)}"`, (lb, lm, lt) => mergeLayer(lb, lm, lt, `${where}, "${String(lt.name ?? lt.id).slice(0, 40)}"`, `layer:${b.id}:${lb.id}`, out, choose), out, choose, `layer:${b.id}:`)
    const merged: Page = { ...t, name, background, layers }
    if (groups.length) merged.groups = groups
    else delete merged.groups
    return normalizeGroups(merged)
  }, out, choose, "page:")
  const doc: DesignDocument = { ...theirs, title: top("title", "The design's title"), size: top("size", "The page size"), bindings: top("bindings", "The listing or issue it is bound to"), template: theirs.template, artifactType: theirs.artifactType, pages }
  return { doc, conflicts: out, clean: out.length === 0 }
}
const LAYER_PROP_LABEL: Record<string, string> = { text: "its words and styles", x: "its position", y: "its position", w: "its size", h: "its size", rotation: "its rotation", fontSize: "its type size", color: "its color", fill: "its fill", stroke: "its outline", gradient: "its gradient", opacity: "its opacity", blend: "its blend", hidden: "shown or hidden", locked: "locked or unlocked", name: "its name", groupId: "its group", align: "its alignment", field: "the data it shows", mask: "its frame", assetRef: "its photo", zoom: "its crop", focusX: "its focal point", focusY: "its focal point", fit: "fit or fill", disclaimers: "its disclaimers" }
function mergeLayer(b: DesignLayer, m: DesignLayer, t: DesignLayer, where: string, keyBase: string, out: MergeConflict[], choose: Choose): DesignLayer {
  if (b.kind !== m.kind || b.kind !== t.kind) return pick3(b, m, t, () => ({ key: `${keyBase}:kind`, label: `${where}: what kind of layer it is`, mine: m.kind, theirs: t.kind }), out, choose)
  const unit = (l: DesignLayer) => { const r: Record<string, unknown> = { ...l }; if (l.kind === "text") { r.text = { text: l.text, runs: l.runs ?? null }; delete r.runs } if (l.kind === "image") { r.assetRef = { assetRef: l.assetRef, src: l.src, rights: l.rights ?? null, naturalWidth: l.naturalWidth ?? null, naturalHeight: l.naturalHeight ?? null }; delete r.src; delete r.rights; delete r.naturalWidth; delete r.naturalHeight } if (l.kind === "qr") { r.destinationUrl = { destinationUrl: l.destinationUrl, scanUrl: l.scanUrl, qrCodeId: l.qrCodeId, slug: l.slug }; delete r.scanUrl; delete r.qrCodeId; delete r.slug } return r }
  const B = unit(b), M = unit(m), T = unit(t)
  const keys = [...new Set([...Object.keys(B), ...Object.keys(M), ...Object.keys(T)])]
  const res: Record<string, unknown> = {}
  for (const kk of keys) {
    const label = LAYER_PROP_LABEL[kk] ?? "a setting"
    const v = pick3(B[kk], M[kk], T[kk], () => ({ key: `${keyBase}:${kk}`, label: `${where}: ${label}`, mine: M[kk], theirs: T[kk] }), out, choose)
    if (v !== undefined) res[kk] = v
  }
  // unfold the merged units back into the layer's own fields
  if (b.kind === "text" && res.text && typeof res.text === "object") { const u = res.text as { text: string; runs: TextRun[] | null }; res.text = u.text; if (u.runs) res.runs = u.runs; else delete res.runs }
  if (b.kind === "image" && res.assetRef && typeof res.assetRef === "object" && "src" in (res.assetRef as object)) { const u = res.assetRef as Record<string, unknown>; res.assetRef = u.assetRef; res.src = u.src; if (u.rights != null) res.rights = u.rights; if (u.naturalWidth != null) res.naturalWidth = u.naturalWidth; if (u.naturalHeight != null) res.naturalHeight = u.naturalHeight }
  if (b.kind === "qr" && res.destinationUrl && typeof res.destinationUrl === "object") { const u = res.destinationUrl as Record<string, unknown>; res.destinationUrl = u.destinationUrl; res.scanUrl = u.scanUrl; res.qrCodeId = u.qrCodeId; res.slug = u.slug }
  return res as unknown as DesignLayer
}
/** PURE — a page as a person names it: its own name and its place ("Outside (page 1)"); its place alone when it has no name. */
function pageLabel(name: unknown, n: number): string {
  const nm = typeof name === "string" ? name.trim().slice(0, 40) : ""
  return nm ? (n ? `${nm} (page ${n})` : nm) : n ? `Page ${n}` : "A page"
}
/** PURE — a design color in words for a sentence: a brand token by its label ("Brand primary", "White"), a hex in capitals. */
function colorInWords(c: unknown): string {
  if (typeof c === "string" && Object.prototype.hasOwnProperty.call(COLOR_TOKEN_LABEL, c)) return COLOR_TOKEN_LABEL[c as keyof typeof COLOR_TOKEN_LABEL]
  if (typeof c === "string" && /^#[0-9a-f]{3,8}$/i.test(c)) return c.toUpperCase()
  return "another color"
}
/**
 * PURE — COMPARE two versions in plain words (the version compare and the conflict dialog): pages added, removed or renamed, layers
 * added, removed, moved, resized, rotated, re-worded, re-colored, re-styled, hidden or shown, and the order changed. At most `max`
 * lines, then a count of the rest.
 */
export function diffDesignDocuments(a: DesignDocument, b: DesignDocument, max = 40): string[] {
  const lines: string[] = []
  if (a.title !== b.title) lines.push(`The title changed from “${a.title}” to “${b.title}”.`)
  if (!same(a.bindings, b.bindings)) lines.push("It is bound to a different listing or issue.")
  if (a.size !== b.size) lines.push("The page size changed.")
  const A = new Map(a.pages.map((p, i) => [p.id, { p, i }])), Bm = new Map(b.pages.map((p, i) => [p.id, { p, i }]))
  for (const [id, { p, i }] of Bm) if (!A.has(id)) lines.push(`${pageLabel(p.name, i + 1)} was added.`)
  for (const [id, { p, i }] of A) if (!Bm.has(id)) lines.push(`${pageLabel(p.name, i + 1)} was removed.`)
  if (a.pages.filter((p) => Bm.has(p.id)).map((p) => p.id).join() !== b.pages.filter((p) => A.has(p.id)).map((p) => p.id).join()) lines.push("The pages were re-ordered.")
  for (const [id, { p: pb, i }] of Bm) {
    const hit = A.get(id)
    if (!hit) continue
    const pa = hit.p
    // round QZ (lane FR-B): the page by its name and place ("Outside (page 1)") — the merge's choice rows say it the same way
    const where = pageLabel(pb.name, i + 1)
    if (pa.name !== pb.name) lines.push(`${pageLabel(pa.name, i + 1)} was renamed “${pb.name}”.`)
    // Wave 159 round QZ (lane FD): reviewer B read "Page 1: the background color changed" in the conflict dialog with no from or
    // to, so the reader could not tell which save to keep. The line now names both colors in words (a token by its label).
    if (!same(pa.background, pb.background)) lines.push(`${where}: the background color changed from ${colorInWords(pa.background)} to ${colorInWords(pb.background)}.`)
    const LA = new Map(pa.layers.map((l) => [l.id, l])), LB = new Map(pb.layers.map((l) => [l.id, l]))
    for (const l of pb.layers) if (!LA.has(l.id)) lines.push(`${where}: “${l.name}” was added.`)
    for (const l of pa.layers) if (!LB.has(l.id)) lines.push(`${where}: “${l.name}” was removed.`)
    for (const lb of pb.layers) {
      const la = LA.get(lb.id)
      if (!la || same(la, lb)) continue
      const what: string[] = []
      if (la.x !== lb.x || la.y !== lb.y) what.push("moved")
      if (la.w !== lb.w || la.h !== lb.h) what.push("resized")
      if (normAngle(la.rotation ?? 0) !== normAngle(lb.rotation ?? 0)) what.push("rotated")
      if (la.kind === "text" && lb.kind === "text") { if (la.text !== lb.text) what.push("re-worded"); else if (!same(la.runs ?? null, lb.runs ?? null) || la.bold !== lb.bold || la.italic !== lb.italic || la.fontSize !== lb.fontSize || la.tracking !== lb.tracking) what.push("re-styled") }
      const colours = (l: DesignLayer) => canon([(l as { color?: unknown }).color, (l as { fill?: unknown }).fill, (l as { stroke?: unknown }).stroke, (l as { gradient?: unknown }).gradient])
      if (colours(la) !== colours(lb)) what.push("re-colored")
      if (!!la.hidden !== !!lb.hidden) what.push(lb.hidden ? "hidden" : "shown")
      if (!!la.locked !== !!lb.locked && la.kind !== "imprint") what.push(lb.locked ? "locked" : "unlocked")
      if ((la.opacity ?? 1) !== (lb.opacity ?? 1) || (la.blend ?? "normal") !== (lb.blend ?? "normal")) what.push("faded or blended differently")
      if (la.kind === "image" && lb.kind === "image" && !same(la.assetRef, lb.assetRef)) what.push("given a different photo")
      if (la.kind === "image" && lb.kind === "image" && ((la.mask ?? "rect") !== (lb.mask ?? "rect") || la.zoom !== lb.zoom || la.focusX !== lb.focusX || la.focusY !== lb.focusY)) what.push("re-cropped")
      if ((la.groupId ?? null) !== (lb.groupId ?? null)) what.push(lb.groupId ? "grouped" : "ungrouped")
      if (la.name !== lb.name) what.push(`renamed “${lb.name}”`)
      lines.push(`${where}: “${la.name}” ${what.length ? what.join(", ") : "changed"}.`)
    }
    const order = (pg: Page, other: Map<string, DesignLayer>) => pg.layers.filter((l) => other.has(l.id)).map((l) => l.id).join()
    if (order(pa, LB) !== order(pb, LA)) lines.push(`${where}: the layer order changed.`)
  }
  return lines.length > max ? [...lines.slice(0, max), `…and ${lines.length - max} more change${lines.length - max === 1 ? "" : "s"}.`] : lines
}

// ═══ THE TEMPLATE GALLERY (first-party originals) ═══════════════════════════════════════════════════════════════════════════

interface DesignTemplate { id: string; artifactType: DesignArtifactType; label: string; description: string; size: DesignSizeKey; origin: "first-party"; author: typeof DESIGN_TEMPLATE_AUTHOR | typeof DESIGN_TEMPLATE_AUTHOR_Y2 | typeof DESIGN_TEMPLATE_AUTHOR_ZT; build: () => DesignDocument }

type L = DesignLayer
let seq = 0
const nid = (p: string) => `${p}${(++seq).toString(36)}`
const txt = (name: string, text: string, x: number, y: number, w: number, h: number, fontSize: number, o: Partial<TextLayer> = {}): TextLayer => ({ kind: "text", id: nid("t"), name, text, x, y, w, h, fontSize, color: "ink", align: "left", ...o })
const fld = (name: string, field: DesignFieldKey, x: number, y: number, w: number, h: number, fontSize: number, o: Partial<FieldLayer> = {}): FieldLayer => ({ kind: "field", id: nid("f"), name, field, x, y, w, h, fontSize, color: "ink", align: "left", ...o })
const shp = (name: string, shape: ShapeLayer["shape"], x: number, y: number, w: number, h: number, fill: DesignColor | null, o: Partial<ShapeLayer> = {}): ShapeLayer => ({ kind: "shape", id: nid("s"), name, shape, x, y, w, h, fill, ...o })
const ico = (icon: DesignIcon, x: number, y: number, s: number, color: DesignColor = "brand:accent"): ShapeLayer => ({ kind: "shape", id: nid("i"), name: `Icon: ${icon}`, shape: "icon", icon, x, y, w: s, h: s, fill: null, stroke: color, strokeWidth: 1.6 })
const photo = (name: string, x: number, y: number, w: number, h: number, o: Partial<ImageLayer> = {}): ImageLayer => ({ kind: "image", id: nid("p"), name, role: "photo", assetRef: null, src: null, x, y, w, h, fit: "cover", zoom: 1, focusX: 0.5, focusY: 0.5, mask: "rect", alt: name, ...o })
const logo = (x: number, y: number, w: number, h: number): ImageLayer => ({ kind: "image", id: nid("l"), name: "Brand logo", role: "logo", assetRef: null, src: "brand:logo", x, y, w, h, fit: "contain", alt: "Brand logo" })
const qr = (x: number, y: number, s: number): QrLayer => ({ kind: "qr", id: nid("q"), name: "QR code", x, y, w: s, h: s, destinationUrl: null, scanUrl: null, qrCodeId: null, slug: null })
const imprint = (type: DesignArtifactType, x: number, y: number, w: number, h: number, fontSize: number, color: DesignColor = "ink"): ImprintLayer => ({ kind: "imprint", id: nid("m"), name: "Compliance imprint", locked: true, disclaimers: requiredDisclaimers(type), x, y, w, h, fontSize, color })
const page = (name: string, layers: L[], background: DesignColor = "white"): DesignPage => ({ id: nid("pg"), name, background, layers })
// ZT2: a section label is small words, so it takes the PRIMARY (the accent is the tenant's choice and often reads under 4.5:1 on paper)
const eyebrow = (text: string, x: number, y: number, w: number, size: number, color: DesignColor = "brand:primary") => txt("Section label", text, x, y, w, size * 1.4, size, { bold: true, caps: true, color })
/** Icon rows: an icon in a ring, a bold title and one line of plain explanation — the owner's references' clearest device. */
function iconRows(items: Array<[DesignIcon, string, string]>, x: number, y: number, w: number, rowH: number, s: number): L[] {
  return items.flatMap(([icon, title, body], i) => {
    const top = y + i * rowH
    return [
      shp(`Ring: ${title}`, "ellipse", x, top, s, s, null, { stroke: "brand:accent", strokeWidth: 1.5 }),
      ico(icon, x + s * 0.22, top + s * 0.22, s * 0.56, "brand:primary"),
      txt(`Title: ${title}`, title, x + s + s * 0.35, top + s * 0.02, w - s * 1.35, s * 0.5, s * 0.36, { bold: true, color: "brand:primary" }),
      txt(`Detail: ${title}`, body, x + s + s * 0.35, top + s * 0.5, w - s * 1.35, rowH - s * 0.55, s * 0.24, { color: "muted" }),
    ]
  })
}
function contactBlock(x: number, y: number, w: number, fs: number, onDark = false): L[] {
  const c: DesignColor = onDark ? "white" : "ink"
  return [
    fld("Agent name", "agent.name", x, y, w, fs * 1.6, fs * 1.35, { ...SERIF, color: onDark ? "white" : "brand:primary" }),
    fld("Brand name", "brand.display_name", x, y + fs * 1.9, w, fs * 1.3, fs * 0.8, { color: onDark ? "white" : "muted" }),
    ico("phone", x, y + fs * 3.4, fs * 1.2, onDark ? "white" : "brand:accent"), fld("Phone", "agent.phone", x + fs * 1.7, y + fs * 3.5, w - fs * 1.7, fs * 1.3, fs, { color: c }),
    ico("globe", x, y + fs * 5.0, fs * 1.2, onDark ? "white" : "brand:accent"), fld("Website", "brand.website", x + fs * 1.7, y + fs * 5.1, w - fs * 1.7, fs * 1.3, fs, { color: c }),
  ]
}
/** ZT2: the title takes the lines its words need at its width (a long title wrapped onto the words beneath it), the words follow it. */
const card = (title: string, body: string, x: number, y: number, w: number, h: number, fs: number): L[] => {
  const extra = (Math.max(1, layoutText(title, fs * 1.15, w - fs * 1.1).length) - 1) * fs * 1.15 * 1.25
  return [
    shp(`Card rule: ${title}`, "rect", x, y, Math.max(3, fs * 0.28), h, "brand:accent"),
    txt(`Card title: ${title}`, title, x + fs * 1.1, y, w - fs * 1.1, fs * 1.6 + extra, fs * 1.15, { bold: true, color: "brand:primary" }),
    txt(`Card text: ${title}`, body, x + fs * 1.1, y + fs * 1.75 + extra, w - fs * 1.1, h - fs * 1.75 - extra, fs * 0.9, { color: "ink", lineHeight: 1.35 }),
  ]
}
/** A card as tall as its own words (the title's lines and the body's) — the card above with no empty run under the text. */
const fittedCardH = (title: string, body: string, w: number, fs: number) =>
  fs * 1.75 + (Math.max(1, layoutText(title, fs * 1.15, w - fs * 1.1).length) - 1) * fs * 1.15 * 1.25 + layoutText(body, fs * 0.9, w - fs * 1.1).length * lineAdvance(fs * 0.9, 1.35) + 4
const fittedCard = (title: string, body: string, x: number, y: number, w: number, fs: number): L[] => card(title, body, x, y, w, fittedCardH(title, body, w, fs), fs)
const doc0 = (t: DesignTemplate, pages: DesignPage[]): DesignDocument => ({ schema: DESIGN_SCHEMA, artifactType: t.artifactType, size: t.size, title: t.label, pages, bindings: { listingId: null }, template: { id: t.id, origin: "first-party", author: t.author, label: t.label } })
/** Print imprint across the bottom inside the safe area. */
const pImprint = (type: DesignArtifactType, sz: DesignSize, fs = 6.5, color: DesignColor = "ink") => imprint(type, sz.safe, sz.height - sz.safe - fs * 1.3 * 4, sz.width - 2 * sz.safe, fs * 1.3 * 4, fs, color)

// ── Round Y (lane Y2) helpers. Every explanatory word below comes from lib/design-studio/template-copy.ts — the same words the
//    printed seller box reads — so the gallery and the box never say the same thing two ways. ────────────────────────────────
const copyOf = (k: string, from: readonly TemplateSection[] = SELLER_SECTIONS): TemplateSection => {
  const section = from.find((x) => x.key === k)
  if (!section) throw new Error(`template-copy has no section "${k}"`)
  return section
}
/** Teaching pages from the shared sections, TWO CHAPTERS TO A LETTER PAGE (wave 159 round QZ, lane QT — the guides and the prep
 *  booklet read thin at one chapter a page: a band, three rows and a third of a page of air, twenty pages of it). Each chapter
 *  opens on its own brand band — the chapter numeral in the serif, its label in the secondary, the heading in the serif — then
 *  its line, then its three cards side by side (a serif title over plain words), so two chapters fill the page the way a printed
 *  handbook does. An odd last chapter shares its page with a ruled notes panel, never with blank paper. Every heading of every
 *  section prints (the guides' chapter rule), and the words are still template-copy's — one vocabulary with the box. */
function teachPages(t: DesignTemplate, z: DesignSize, sections: ReadonlyArray<Pick<TemplateSection, "eyebrow" | "heading" | "sub" | "cards">>, firstNumber: number | null = 1): DesignPage[] {
  const out: DesignPage[] = []
  for (let i = 0; i < sections.length; i += 2) out.push(teachPair(t, z, sections.slice(i, i + 2), firstNumber == null ? null : firstNumber + i))
  return out
}
function teachPair(t: DesignTemplate, z: DesignSize, secs: ReadonlyArray<Pick<TemplateSection, "eyebrow" | "heading" | "sub" | "cards">>, n0: number | null): DesignPage {
  const M = 48, W = z.width - 2 * M, TOP = 30, FOOT = z.height - z.safe - 6.5 * 1.3 * 4 - 16, GAP = 24, CG = 18, CW = (W - 2 * CG) / 3
  const HALF = (FOOT - TOP - GAP) / 2
  const pad = (n: number) => String(n).padStart(2, "0")
  const layers: L[] = [shp("Top bar", "rect", 0, 0, z.width, 12, "brand:primary")]
  const block = (s: Pick<TemplateSection, "eyebrow" | "heading" | "sub" | "cards">, n: number | null, y0: number) => {
    const NUM = n != null ? 74 : 0, hx = M + (NUM ? NUM + 14 : 22), hw = W - (hx - M) - 22
    const hH = tHeight(s.heading, 23, hw, 1.1, "display"), bandH = Math.max(80, Math.ceil(18 + 8.5 * 1.2 + 7 + hH + 16))
    const sub = tHeight(s.sub, 13, W, 1.4)
    // the largest card type that fits the chapter's half of the page (a long card steps the words down, never over the next band)
    let TFS = 18, BFS = 13.5, th = 0, bh = 0
    for (;;) {
      th = Math.max(...s.cards.map((c) => tHeight(c.title, TFS, CW, 1.15, "display"))) + 3
      bh = Math.max(...s.cards.map((c) => tHeight(c.text, BFS, CW, 1.45))) + 3
      if (bandH + 3 + 12 + sub + 14 + 14 + th + 6 + bh <= HALF || BFS <= 10.5) break
      BFS -= 0.5; TFS -= 0.5
    }
    const cardsH = 14 + th + 6 + bh, room = HALF - (bandH + 3 + 12 + sub + 14), cTop = y0 + bandH + 3 + 12 + sub + 14 + Math.max(0, Math.min(24, (room - cardsH) / 2))
    layers.push(shp("Chapter field", "rect", M, y0, W, bandH, "brand:primary"), shp("Chapter rule", "rect", M, y0 + bandH, W, 3, "brand:accent"))
    if (n != null) layers.push(
      txt("Chapter number", pad(n), M + 12, y0 + (bandH - 48) / 2, NUM - 12, 50, 44, { ...SERIF, color: "brand:secondary", lineHeight: 1, align: "center" }),
      shp("Chapter number rule", "rect", M + NUM + 2, y0 + 16, 1, bandH - 32, "brand:secondary", { opacity: 0.7 }))
    const headH = 8.5 * 1.2 + 7 + hH
    layers.push(...column(hx, y0 + (bandH - headH) / 2, hw).label(s.eyebrow, 8.5, "brand:secondary").gap(7).serif("Heading", s.heading, 23, { color: "white", lineHeight: 1.1 }).layers)
    layers.push(txt("Subheading", s.sub, M, y0 + bandH + 3 + 12, W, sub + 2, 13, { color: "muted", lineHeight: 1.4 }))
    s.cards.forEach((c, i) => {
      const x = M + i * (CW + CG)
      layers.push(shp(`Card rule ${i + 1}`, "rect", x, cTop, 30, 2.5, "brand:accent"),
        txt(`Card title: ${c.title}`, c.title, x, cTop + 14, CW, th, TFS, { ...SERIF, color: "brand:primary", lineHeight: 1.15 }),
        txt(`Card text: ${c.title}`, c.text, x, cTop + 14 + th + 6, CW, bh, BFS, { color: "ink", lineHeight: 1.45 }))
    })
  }
  block(secs[0], n0, TOP)
  if (secs[1]) block(secs[1], n0 == null ? null : n0 + 1, TOP + HALF + GAP)
  else {
    // an odd last chapter: the lower half is the reader's own — a notes panel ruled to the foot, on the family's band grammar
    const y0 = TOP + HALF + GAP
    layers.push(shp("Notes field", "rect", M, y0, W, 40, "brand:primary"), shp("Notes rule", "rect", M, y0 + 40, W, 3, "brand:accent"),
      txt("Notes label", "Your notes", M + 22, y0 + 10, W - 44, 22, 17, { ...SERIF, color: "white", lineHeight: 1.1 }))
    const lines = Math.floor((HALF - 64) / 30)
    for (let k = 0; k < lines; k++) layers.push(shp(`Notes line ${k + 1}`, "rule", M, y0 + 64 + k * 30 + 22, W, 0.7, "muted"))
  }
  return page(n0 == null ? secs.map((s) => s.heading).join(" · ") : `Chapters ${pad(n0)}${secs[1] ? `–${pad(n0 + 1)}` : ""}`, [...layers, pImprint(t.artifactType, z)])
}
/** The prep checklist page (the seller guide's worksheet, and the prep booklet's — one page, two templates). */
function prepChecklistPage(t: DesignTemplate, z: DesignSize): DesignPage {
  return page("Prep checklist", [shp("Top bar", "rect", 0, 0, 612, 12, "brand:primary"), eyebrow("Worksheet", 36, 44, 300, 10), txt("Heading", "Your prep checklist", 36, 62, 540, 40, 28, { ...SERIF, color: "brand:primary" }),
    shp("Heading rule", "rect", 36, 108, 48, 3, "brand:accent"),
    txt("Column who", "Who", 404, 124, 80, 14, 9, { bold: true, caps: true, tracking: TRACK, color: "muted" }), txt("Column when", "By when", 500, 124, 76, 14, 9, { bold: true, caps: true, tracking: TRACK, color: "muted" }),
    // round QZ (lane QT): the six steps fill the page to the fine print, each with a line for who does it and by when
    ...PREP_STEPS.flatMap((x, i) => { const step = (z.height - z.safe - 6.5 * 1.3 * 4 - 24 - 146) / PREP_STEPS.length, y = 146 + i * step
      return [...(i ? [shp(`Divider ${i}`, "rule", 36, y - 14, 540, 0.6, "muted")] : []), shp(`Box ${i + 1}`, "rect", 36, y + 2, 20, 20, null, { stroke: "brand:primary", strokeWidth: 1.3 }),
        txt(`Step ${i + 1}`, x.title, 70, y, 320, 24, 17, { ...SERIF, color: "brand:primary" }), txt(`Detail ${i + 1}`, x.text, 70, y + 26, 320, 34, 12.5, { color: "ink", lineHeight: 1.4 }),
        shp(`Who line ${i + 1}`, "rule", 404, y + 26, 84, 0.8, "muted"), shp(`When line ${i + 1}`, "rule", 500, y + 26, 76, 0.8, "muted")] }),
    pImprint(t.artifactType, z)])
}
/** Write-in questions: a bold prompt and a line to write on, `step` apart. */
function writeIns(labels: readonly string[], x: number, y: number, w: number, step: number, fs = 12): L[] {
  return labels.flatMap((label, i) => [
    txt(`Question: ${label}`, label, x, y + i * step, w, fs * 1.6, fs, { bold: true, color: "brand:primary" }),
    shp(`Line: ${label}`, "rule", x, y + i * step + step - 14, w, 0.8, "muted"),
  ])
}
/** A 16:9 worksheet slide (the buyer consultation worksheet's grammar): heading, one line, three numbered cards, a chapter panel.
 *  Round Z (lane ZT2, round 2): the cards stopped two-thirds of the way down the slide; the block is now centered in the room under
 *  the heading, the numerals are the serif, and the chapter panel counts the chapters (03 of 16) — where the reader is in the story. */
function slidePage(t: DesignTemplate, s: TemplateSection, n: number, total: number): DesignPage {
  const TOP = 236, BOT = 616, CW = 300, GAP = 30
  const th = Math.max(...s.cards.map((c) => tHeight(c.title, 23, CW, 1.15))) + 4, bh = Math.max(...s.cards.map((c) => tHeight(c.text, 18, CW, 1.4))) + 4
  const blockH = 66 + 16 + th + 12 + bh, y0 = TOP + Math.max(0, (BOT - TOP - blockH) / 2)
  return page(s.heading, [
    shp("Chapter panel", "rect", 1080, 0, 200, 720, "brand:primary"),
    txt("Chapter number", String(n).padStart(2, "0"), 1100, 60, 160, 110, 96, { ...SERIF, color: "brand:secondary", align: "center", lineHeight: 1 }),
    shp("Chapter panel rule", "rect", 1150, 186, 60, 2, "brand:secondary"),
    txt("Chapter count", `of ${String(total).padStart(2, "0")}`, 1100, 200, 160, 26, 18, { color: "white", align: "center" }),
    eyebrow(s.eyebrow, 72, 56, 960, 18),
    txt("Heading", s.heading, 72, 84, 960, 60, 40, { ...SERIF, color: "brand:primary" }),
    txt("Subheading", s.sub, 72, 150, 960, 56, 20, { color: "muted", lineHeight: 1.3 }),
    ...s.cards.flatMap((c, i) => {
      const x = 72 + i * (CW + GAP)
      return [
        txt(`Number ${i + 1}`, `0${i + 1}`, x, y0, 120, 66, 58, { ...SERIF, color: "brand:accent", lineHeight: 1 }),
        shp(`Rule ${i + 1}`, "rule", x, y0 + 72, CW - 10, 2, "brand:primary"),
        txt(`Card title ${i + 1}`, c.title, x, y0 + 82, CW, th, 23, { bold: true, color: "brand:primary", lineHeight: 1.15 }),
        txt(`Card text ${i + 1}`, c.text, x, y0 + 82 + th + 12, CW, bh, 18, { lineHeight: 1.4 }),
      ]
    }),
    imprint(t.artifactType, 48, 640, 1000, 64, 14),
  ])
}
/** A guide's contents page: each chapter's number and heading, in order. Round Z (lane ZT2, round 2): the two columns of plain
 *  lines filled the top half of the page; each chapter is now a ruled row — its serif numeral and its heading — spaced to the foot. */
function contentsPage(t: DesignTemplate, z: DesignSize, sections: readonly TemplateSection[], extra: readonly string[]): DesignPage {
  const rows = [...sections.map((s) => s.heading), ...extra]
  const M = 48, W = z.width - 2 * M, top = 138, FOOT = z.height - z.safe - 6.5 * 1.3 * 4 - 24, step = Math.min(36, (FOOT - top) / rows.length)
  const fs = Math.min(12.5, step * 0.42)
  return page("Contents", [
    shp("Top bar", "rect", 0, 0, z.width, 12, "brand:primary"), eyebrow("Inside this guide", M, 44, 400, 10),
    txt("Heading", "Contents", M, 62, W, 44, 34, { ...SERIF, color: "brand:primary" }), shp("Heading rule", "rect", M, 114, 48, 2.5, "brand:accent"),
    ...rows.flatMap((h, i) => {
      const y = top + i * step
      return [txt(`Contents number ${i + 1}`, String(i + 1).padStart(2, "0"), M, y + (step - fs * 1.25) / 2 - 2, 40, fs * 1.3, fs * 1.08, { ...SERIF, color: "brand:primary" }),
        txt(`Contents row ${i + 1}`, h, M + 48, y + (step - fs * 1.25) / 2, W - 48, fs * 1.3, fs, { color: "ink" }),
        shp(`Contents rule ${i + 1}`, "rule", M + 48, y + step - 1, W - 48, 0.5, "muted")]
    }),
    pImprint(t.artifactType, z),
  ])
}
/** The agent-and-team pages (box insert, presentation insert, gallery brochure). Names and License # are bound fields. */
function agentTeamFront(t: DesignTemplate, z: DesignSize): DesignPage {
  return page("Meet your agent", [
    shp("Header", "rect", 0, 0, 612, 300, "brand:primary"), shp("Header curve", "band", 0, 250, 612, 90, "brand:primary"),
    photo("Agent photo", 400, 54, 176, 176, { mask: "circle" }),
    eyebrow("Meet your agent", 36, 60, 330, 11, "white"),
    fld("Agent", "agent.name", 36, 84, 340, 44, 30, { ...SERIF, color: "white" }),
    fld("License", "agent.license", 36, 136, 340, 18, 11, { color: "white" }),
    fld("Brokerage", "brokerage.name", 36, 158, 340, 18, 11, { color: "white" }),
    txt("Promise", AGENT_TEAM.meetSub, 36, 192, 340, 50, 12, { color: "white", lineHeight: 1.35 }),
    // Round QZ (lane QT): the two promises stood stacked in the top of the white half with a dead band above the sign-off (scored
    // 21). They are now a headed, numbered pair set side by side — serif numeral, rule, title, text — so the half reads as one
    // section and the page closes on the signed foot without a gap.
    ...agentTeamWork(),
    shp("Sign-off rule", "rule", 36, 616, 540, 0.8, "muted"),
    fld("Sign-off", "agent.name", 36, 630, 340, 30, 24, { ...SERIF, color: "brand:primary" }), fld("Sign-off brand", "brand.display_name", 36, 664, 340, 16, 10.5, { color: "muted" }),
    logo(426, 630, 150, 56),
    pImprint(t.artifactType, z),
  ])
}
/** The front's white half: a headed pair of numbered columns (how decisions are made, what the tools do). */
function agentTeamWork(): L[] {
  const M = 36, GAP = 36, CW = (540 - GAP) / 2
  const [head, y1] = fit("Work heading", AGENT_TEAM.workHeading, M, 384, 540, 22, { ...SERIF, color: "brand:primary", lineHeight: 1.15 })
  const top = y1 + 26
  return [
    eyebrow(AGENT_TEAM.workEyebrow, M, 364, 400, 10), head, shp("Work heading rule", "rect", M, y1 + 6, 44, 2.5, "brand:accent"),
    ...[AGENT_TEAM.decisions, AGENT_TEAM.tools].flatMap((c, i) => {
      const x = M + i * (CW + GAP)
      const [title, ty] = fit(`Card title: ${c.title}`, c.title, x, top + 50, CW, 15, { bold: true, color: "brand:primary", lineHeight: 1.2 })
      const [body] = fit(`Card text: ${c.title}`, c.text, x, ty + 6, CW, 12.5, { color: "ink", lineHeight: 1.45 })
      return [txt(`Number ${i + 1}`, `0${i + 1}`, x, top, 60, 36, 32, { ...SERIF, color: "brand:accent", lineHeight: 1 }), shp(`Rule ${i + 1}`, "rule", x, top + 40, CW, 0.8, "brand:primary"), title, body]
    }),
  ]
}
/** The back: who does what (four roles, each card as tall as the taller of its row), then what a client can expect — ruled rows
 *  spaced to the foot — beside the agent's contact block and a QR. Round QZ (lane QT): the role cards were a fixed 130 pt, so an
 *  accent bar ran down empty space under two-line roles, and the promise list stopped half way down the page (scored 21). */
function agentTeamBack(t: DesignTemplate, z: DesignSize): DesignPage {
  const M = 36, GAP = 28, CW = (540 - GAP) / 2, FS = 14, ROW_GAP = 30
  const roles = AGENT_TEAM.roles
  const rows = [0, 2].map((i) => Math.max(fittedCardH(roles[i].title, roles[i].text, CW, FS), fittedCardH(roles[i + 1].title, roles[i + 1].text, CW, FS)))
  const ys = [122, 122 + rows[0] + ROW_GAP]
  const expectTop = ys[1] + rows[1] + 44
  const FOOT = z.height - z.safe - 6.5 * 1.3 * 4 - 22
  const listTop = expectTop + 30, LW = 318, rowH = (FOOT - listTop) / AGENT_TEAM.promises.length
  return page("The team", [
    shp("Top bar", "rect", 0, 0, 612, 12, "brand:primary"), eyebrow("The team behind your sale", M, 44, 400, 10),
    txt("Heading", "Who does what", M, 62, 540, 40, 28, { ...SERIF, color: "brand:primary" }),
    ...roles.flatMap((r, i) => card(r.title, r.text, M + (i % 2) * (CW + GAP), ys[Math.floor(i / 2)], CW, rows[Math.floor(i / 2)], FS)),
    shp("Expect rule", "rule", M, expectTop - 18, 540, 0.8, "muted"),
    eyebrow("What you can expect", M, expectTop, 400, 10),
    ...AGENT_TEAM.promises.flatMap((x, i) => {
      const y = listTop + i * rowH, th = tHeight(x, 13.5, LW - 34, 1.3)
      return [ico("check", M, y + (rowH - 20) / 2, 20), txt(`Promise ${i + 1}`, x, M + 34, y + (rowH - th) / 2, LW - 34, th + 4, 13.5, { lineHeight: 1.3 }),
        ...(i < AGENT_TEAM.promises.length - 1 ? [shp(`Promise rule ${i + 1}`, "rule", M + 34, y + rowH - 0.5, LW - 34, 0.5, "muted")] : [])]
    }),
    shp("Contact divider", "rule", 390, listTop, 0.8, FOOT - listTop, "muted"),
    ...contactBlock(414, listTop + 4, 162, 11.5), qr(432, FOOT - 132, 118),
    txt("QR caption", "Scan to reach your agent", 414, FOOT - 10, 162, 16, 9.5, { align: "center", color: "muted" }),
    pImprint(t.artifactType, z),
  ])
}

// ── ROUND Z (lane ZT; owner directive 2026-12-12 §2B–§2C) — THE PREMIUM FAMILIES' GRAMMAR, re-cut by lane ZT2 (owner, 2026-12-13:
//    "the template design … is very plain especially the trifold … the design studio cant be basic"). ONE system: an editorial
//    SERIF carries the voice (the display face, regular weight — never bold, never all caps), Inter carries the facts and the small
//    tracked-caps labels. The brand PRIMARY is the architecture (fields, scrims, headings), the SECONDARY lights labels and short
//    rules on a dark field, the ACCENT draws rules, rings and large numerals (never small words — its contrast is the tenant's to
//    choose). Each family has its OWN composition (named on its block below) instead of one shared wave and logo tag; every box is
//    sized to its words on its own face (`fit`), so nothing runs past its box on any brand.
/** Typed as the two keys text AND field layers share, so it spreads into either (a Partial<TextLayer> would carry kind "text"). */
const SERIF: { face: DesignFace; bold: boolean } = { face: "display", bold: false }
/** Section labels are tracked caps (1/1000 em) — a name, never a sentence. */
const TRACK = 140
/** The height `s` needs at `fs` in a `w` box: the plain line breaker, or the styled one when the letters are tracked (wider). */
const tHeight = (s: string, fs: number, w: number, lh = 1.25, face: DesignFace | null = null, tracking = 0) =>
  (tracking ? layoutRichText({ text: s, fontSize: fs, color: "ink", x: 0, y: 0, w, tracking, ...(face ? { face } : {}) }).length : layoutText(s, fs, w, face).length) * fs * lh
/** A text layer whose box is exactly the lines its words need at its width on its face (plus a hair) — and the y below it. */
function fit(name: string, text: string, x: number, y: number, w: number, fs: number, o: Partial<TextLayer> = {}): [TextLayer, number] {
  const lh = o.lineHeight ?? 1.25
  const h = Math.ceil(tHeight(o.caps ? text.toUpperCase() : text, fs, w, lh, o.face ?? null, o.tracking ?? 0) + fs * 0.25)
  return [txt(name, text, x, y, w, h, fs, { ...o, lineHeight: lh }), y + h]
}
/** A column composer: section label, serif heading, words, paragraph fields and rules stacked from a top, each sized to its words. */
function column(x: number, y: number, w: number) {
  const layers: L[] = []
  let cy = y
  const api = {
    layers,
    get y() { return cy },
    gap(d: number) { cy += d; return api },
    label(text: string, fs: number, color: DesignColor = "brand:primary") { const [l, b] = fit("Section label", text, x, cy, w, fs, { bold: true, caps: true, tracking: TRACK, color, lineHeight: 1.2 }); layers.push(l); cy = b; return api },
    serif(name: string, text: string, fs: number, o: Partial<TextLayer> = {}) { const [l, b] = fit(name, text, x, cy, w, fs, { ...SERIF, color: "brand:primary", lineHeight: 1.08, ...o }); layers.push(l); cy = b; return api },
    text(name: string, text: string, fs: number, o: Partial<TextLayer> = {}) { const [l, b] = fit(name, text, x, cy, w, fs, o); layers.push(l); cy = b; return api },
    rule(len = 32, color: DesignColor = "brand:accent", th = 2) { layers.push(shp("Accent rule", "rect", x, cy, len, th, color)); cy += th; return api },
    /** A bound field `lines` lines tall at its line height (a paragraph field is cut to the whole sentences that box holds). */
    field(name: string, f: DesignFieldKey, fs: number, lines: number, o: Partial<FieldLayer> = {}) { const lh = o.lineHeight ?? 1.2; const h = Math.ceil(fs * lh * lines + fs * 0.25); layers.push(fld(name, f, x, cy, w, h, fs, o)); cy += h; return api },
    push(...ls: L[]) { layers.push(...ls); return api },
  }
  return api
}
/** Ringed rows: a ring (a serif numeral or a line icon inside), a bold title and plain words beside it; rows `rowH` apart when given. */
function ringRows(items: readonly TemplateCard[], x: number, y: number, w: number, o: { ring: number; titleFs: number; bodyFs: number; gap: number; onDark?: boolean; icons?: readonly DesignIcon[]; rowH?: number }): { layers: L[]; bottom: number } {
  const layers: L[] = []
  let cy = y
  const tx = x + o.ring + o.ring * 0.42, tw = w - (tx - x)
  items.forEach((it, i) => {
    const top = cy
    layers.push(shp(`Ring ${i + 1}`, "ellipse", x, top, o.ring, o.ring, null, { stroke: o.onDark ? "brand:secondary" : "brand:accent", strokeWidth: 1.2 }))
    if (o.icons?.[i]) layers.push(ico(o.icons[i], x + o.ring * 0.22, top + o.ring * 0.22, o.ring * 0.56, o.onDark ? "white" : "brand:primary"))
    else { const n = o.ring * 0.5; layers.push(txt(`Numeral ${i + 1}`, String(i + 1), x, top + o.ring / 2 - n * 0.42, o.ring, Math.ceil(n * 1.1), n, { ...SERIF, align: "center", color: o.onDark ? "white" : "brand:primary" })) }
    const [tl, tb] = fit(`Step ${i + 1}: ${it.title}`, it.title, tx, top + Math.max(0, (o.ring - o.titleFs * 1.25) / 2 - o.titleFs * 0.15), tw, o.titleFs, { bold: true, color: o.onDark ? "white" : "brand:primary", lineHeight: 1.15 })
    const [bl, bb] = fit(`Step ${i + 1} words`, it.text, tx, tb + 2, tw, o.bodyFs, { color: o.onDark ? "white" : "ink", lineHeight: 1.38 })
    layers.push(tl, bl)
    cy = o.rowH ? top + o.rowH : Math.max(top + o.ring, bb) + o.gap
  })
  return { layers, bottom: cy }
}
/** The agent's lines: the name in the serif, the brand, and the telephone and website on line icons. */
function contactRows(x: number, y: number, w: number, fs: number, onDark = false): { layers: L[]; bottom: number } {
  const layers: L[] = [
    fld("Agent name", "agent.name", x, y, w, Math.ceil(fs * 1.45 * 1.2 + 2), fs * 1.45, { ...SERIF, color: onDark ? "white" : "brand:primary" }),
    fld("Brand name", "brand.display_name", x, y + fs * 1.95, w, Math.ceil(fs * 0.85 * 1.2 * 2 + 2), fs * 0.85, { color: onDark ? "white" : "muted" }),
  ]
  const reach = reachRows(x, y + fs * 1.95 + fs * 0.85 * 2.4 + fs * 0.6, w, fs, onDark)
  return { layers: [...layers, ...reach.layers], bottom: reach.bottom }
}
/** The ways to reach the agent alone — the telephone and the website on line icons (beside a card that already names them). */
function reachRows(x: number, y: number, w: number, fs: number, onDark = false): { layers: L[]; bottom: number } {
  const ic = fs * 1.25, gap = fs * 0.55, layers: L[] = []
  let cy = y
  for (const [icon, f, name] of [["phone", "agent.phone", "Telephone"], ["globe", "brand.website", "Website"]] as const) {
    layers.push(ico(icon, x, cy, ic, onDark ? "white" : "brand:accent"), fld(name, f, x + ic + gap, cy + (ic - fs * 1.2) / 2, w - ic - gap, Math.ceil(fs * 1.2 + 2), fs, { color: onDark ? "white" : "ink" }))
    cy += ic + fs * 0.5
  }
  return { layers, bottom: cy }
}
/** The identity card: a card (white on a field or a photo, a tint of the primary on paper), the agent's portrait, a small label,
 *  the agent's name in the serif and the brand. */
function agentCard(x: number, y: number, w: number, h: number, fs: number, label: string, onPaper = false): L[] {
  const pd = Math.round(h * 0.16), ph = h - 2 * pd, tx = x + pd + ph + pd * 0.9, tw = w - (tx - x) - pd * 0.6
  return [
    onPaper ? shp("Identity card", "rect", x, y, w, h, "brand:primary", { radius: Math.round(h * 0.09), opacity: 0.07 }) : shp("Identity card", "rect", x, y, w, h, "white", { radius: Math.round(h * 0.09) }),
    photo("Agent portrait", x + pd, y + pd, ph, ph, { mask: "circle", focusY: 0.35 }),
    txt("Card label", label, tx, y + pd, tw, Math.ceil(fs * 0.62 * 1.25 + 1), Math.max(7, fs * 0.62), { bold: true, caps: true, tracking: TRACK, color: "muted" }),
    fld("Card agent", "agent.name", tx, y + pd + fs * 0.95, tw, Math.ceil(fs * 1.25 * 1.2 + 2), fs * 1.25, { ...SERIF, color: "brand:primary" }),
    fld("Card brand", "brand.display_name", tx, y + pd + fs * 2.45, tw, Math.ceil(fs * 0.7 * 1.2 * 2 + 2), Math.max(7, fs * 0.7), { color: "muted" }),
  ]
}
// TOMBSTONE (lane ZT2): `logoTag` (a white tag hanging from the trim carrying the logo) and `wave` (a curved band under a ribbon of
// the secondary) were the ONE motif every round-Z family shared — the owner's "very plain". Each family now has its own signature
// (the blocks below); the logo sits on paper or a white plate in each piece, and the curved band remains a shape kind any design can
// add (SHAPE_KINDS "band"). No caller remains.
/** A photo SCRIM: the brand primary rising from clear to solid along `angle` (90° = top to bottom, 180° = right to left). It is
 *  solid (≥ 0.93) from `solidAt` of its run, and words sit only there — so they are judged against the brand color, never "on a
 *  photo", and read on any picture. */
const scrim = (x: number, y: number, w: number, h: number, angle = 90, solidAt = 0.66): ShapeLayer => shp("Photo scrim", "rect", x, y, w, h, null, {
  gradient: { type: "linear", angle, stops: [{ at: 0, color: "brand:primary", opacity: 0 }, { at: solidAt * 0.55, color: "brand:primary", opacity: 0.5 }, { at: solidAt, color: "brand:primary", opacity: 0.93 }, { at: 1, color: "brand:primary", opacity: 1 }] },
})
/** The listing's facts as an editorial strip — beds, baths and size from the record, divided by hairlines (no icons). */
function factStrip(x: number, y: number, w: number, fs: number, color: DesignColor = "ink", o: Partial<FieldLayer> = {}, rule: DesignColor = "brand:accent"): L[] {
  const cw = w / 3
  return (["listing.beds", "listing.baths", "listing.sqft"] as const).flatMap((f, i) => [
    ...(i ? [shp(`Fact rule ${i}`, "rect", x + i * cw, y + fs / 16, 1, fs, rule, { opacity: 0.7 })] : []),
    fld(DESIGN_FIELDS[f], f, x + i * cw + (i ? fs * 0.8 : 0), y, cw - fs * 1.2, Math.ceil(fs * 1.2 + 2), fs, { color, ...o }),
  ])
}

/** THE PREP TRI-FOLD (box kit piece prep_your_home_brochure) on the printer's real roll-fold sheet: each panel carries its §2C role.
 *  ZT2: the cover is a full-bleed photograph under the brand scrim with the promise set in the serif; the logo moves to the back. */
function prepTrifoldPages(t: DesignTemplate): DesignPage[] {
  const C = PREP_TRIFOLD_COPY
  const [outside, inside] = trifoldSides()
  const [flap, back, cover] = outside.panels, [left, middle, right] = inside.panels
  const P = 22
  // ── OUTSIDE: flap (five steps) · back (a person, a code, the imprint) · front cover (promise, hero, the agent) ──
  const fx = flap.x + P, fw = flap.w - 2 * P
  const fc = column(fx, 40, fw).label(C.flapEyebrow, 7.5, "brand:secondary").gap(8).serif("Flap heading", C.flapTitle, 23, { color: "white", lineHeight: 1.06 }).gap(12).rule(28, "brand:secondary").gap(20)
  const steps = ringRows(C.flapSteps, fx, fc.y, fw, { ring: 26, titleFs: 10.5, bodyFs: 8.5, gap: 0, onDark: true, rowH: 72 })
  const closer = column(fx, 524, fw).push(shp("Closer rule", "rect", fx, 524, fw, 0.8, "white", { opacity: 0.5 })).gap(10).text("Flap closer", C.flapCloser, 8.5, { color: "white", lineHeight: 1.4 })
  const bx = back.x + P, bw = back.w - 2 * P
  const bc = column(bx, 112, bw).label(C.backEyebrow, 7.5).gap(8).serif("Back heading", C.backTitle, 21, { lineHeight: 1.06 }).gap(10).text("Back words", C.backBody, 9, { lineHeight: 1.45 }).gap(14).rule()
  const contact = contactRows(bx, bc.y + 16, bw, 10)
  const qy = 510 - 30 - 88
  const cx = cover.x, cw = cover.w, ix = cx + P, iw = cw - 2 * P
  const cc = column(ix, 300, iw).label(C.coverEyebrow, 7.5, "brand:secondary").gap(9).serif("Cover title", C.coverTitle, 31, { color: "white", lineHeight: 1.02 }).gap(12).rule(28, "brand:secondary").gap(12).text("Cover promise", C.coverDeck, 9.5, { color: "white", lineHeight: 1.4 })
  const outsidePage = page("Outside", [
    shp("Flap field", "rect", flap.x, 0, flap.w, 612, "brand:primary"),
    ...fc.layers, ...steps.layers, ...closer.layers,
    logo(bx, 40, 132, 46),
    ...bc.layers, ...contact.layers,
    qr(bx, qy, 88),
    ...column(bx + 100, qy + 8, bw - 100).text("QR caption", C.backQr, 9.5, { bold: true, color: "brand:primary", lineHeight: 1.25 }).gap(5).text("QR note", "Opens on any phone camera. No app to install.", 8, { color: "muted", lineHeight: 1.35 }).layers,
    shp("Imprint rule", "rect", bx, 510, bw, 0.6, "muted", { opacity: 0.5 }),
    // the photograph stops where the scrim turns solid (470 pt): the same picture, and a 3:2 listing photo 1,600 px tall still
    // prints at 245 ppi on the 7.5 in panel instead of 213
    photo("Cover photo", cx, 0, cw, 470, { focusY: 0.42 }),
    shp("Cover field", "rect", cx, 460, cw, 152, "brand:primary"),
    // the scrim runs 10 pt past the photograph's edge, so that edge sits under the solid color (no hairline seam on screen)
    scrim(cx, 120, cw, 360, 90, 0.5),
    ...cc.layers,
    ...agentCard(ix, 500, iw, 84, 12, C.presentedBy),
    imprint(t.artifactType, bx, 520, bw, 70, 6.5),
  ])
  // ── INSIDE (read opened flat): preparation · how a price is set · the launch plan and the code ──
  const lx = left.x + P, lw = left.w - 2 * P
  const lc = column(lx, 196, lw).label(C.prepEyebrow, 7.5).gap(8).serif("Prep heading", C.prepTitle, 21, { lineHeight: 1.06 }).gap(11).rule().gap(18)
  const rooms = ringRows(C.prepRooms, lx, lc.y, lw, { ring: 28, titleFs: 10.5, bodyFs: 8.5, gap: 12, icons: ["sparkle", "check", "home", "tools"] })
  const mx = middle.x + P, mw = middle.w - 2 * P
  const mc = column(mx, 40, mw).label(C.marketEyebrow, 7.5).gap(8).serif("Market heading", C.marketTitle, 21, { lineHeight: 1.06 }).gap(10).text("Market lead", C.marketLead, 9, { lineHeight: 1.45 }).gap(18)
  const numbers: L[] = []
  let ny = mc.y
  C.marketNumbers.forEach((n, i) => {
    numbers.push(txt(`Figure ${i + 1}`, String(i + 1).padStart(2, "0"), mx, ny - 4, 40, 34, 28, { ...SERIF, color: "brand:accent" }))
    const [a, ab] = fit(`Number ${i + 1}`, n.title, mx + 44, ny, mw - 44, 11, { bold: true, color: "brand:primary", lineHeight: 1.15 })
    const [b, bb] = fit(`Number ${i + 1} words`, n.text, mx + 44, ab + 2, mw - 44, 8.5, { lineHeight: 1.4 })
    numbers.push(a, b)
    ny = bb + 16
  })
  // the note panel and the code panel end on one line across the opened spread
  const panelFoot = 512
  const noteH = Math.ceil(tHeight(C.marketNote, 8.5, mw - 24, 1.42) + 8.5 * 0.25)
  const noteY = Math.max(ny + 4, panelFoot - noteH - 24)
  const [note] = fit("Market note", C.marketNote, mx + 12, noteY + 12, mw - 24, 8.5, { lineHeight: 1.42 })
  const rx = right.x + P, rw = right.w - 2 * P
  const rc = column(rx, 40, rw).label(C.planEyebrow, 7.5).gap(8).serif("Plan heading", C.planTitle, 21, { lineHeight: 1.06 }).gap(11).rule().gap(18)
  const plan: L[] = []
  let py = rc.y
  const dots: number[] = []
  C.planSteps.forEach((s, i) => {
    dots.push(py)
    const [a, ab] = fit(`Plan step ${i + 1}`, s.title, rx + 20, py - 2, rw - 20, 10.5, { bold: true, color: "brand:primary", lineHeight: 1.15 })
    const [b, bb] = fit(`Plan step ${i + 1} words`, s.text, rx + 20, ab + 2, rw - 20, 8.5, { lineHeight: 1.4 })
    plan.push(a, b)
    py = bb + 14
  })
  const timeline: L[] = [shp("Timeline", "rect", rx + 4.4, dots[0] + 6, 1.2, dots[dots.length - 1] - dots[0], "brand:accent", { opacity: 0.45 }), ...dots.map((d, i) => shp(`Timeline dot ${i + 1}`, "ellipse", rx, d + 1.5, 10, 10, "brand:accent"))]
  const qrTop = Math.max(py + 6, panelFoot - 108)
  const insidePage = page("Inside", [
    photo("Room photo", left.x, 0, left.w, 172, { focusY: 0.55 }),
    ...lc.layers, ...rooms.layers,
    ...mc.layers, ...numbers,
    shp("Note panel", "rect", mx, noteY, mw, note.h + 24, "brand:primary", { opacity: 0.07, radius: 8 }), note,
    ...rc.layers, ...timeline, ...plan,
    shp("Code panel", "rect", rx, qrTop, rw, 108, "brand:primary", { opacity: 0.07, radius: 8 }),
    qr(rx + 10, qrTop + 10, 88),
    ...column(rx + 108, qrTop + 16, rw - 116).text("Plan QR caption", C.planQr, 9.5, { bold: true, color: "brand:primary", lineHeight: 1.25 }).gap(5).text("Plan QR note", "The same plan, kept current as your sale moves.", 8, { color: "muted", lineHeight: 1.35 }).layers,
    imprint(t.artifactType, rx, 528, rw, 62, 6.5),
  ])
  return [outsidePage, insidePage]
}

/** THE LISTING TRI-FOLD (artifact type brochure) on the same real sheet: facts and the description from the listing record, words
 *  that frame them. ZT2: a photographic cover under the scrim, the facts set large in the serif on the flap, the record's own
 *  description inside (a held line from its facts when the record has none) — no instruction to the agent is printed anywhere. */
function listingTrifoldPages(t: DesignTemplate): DesignPage[] {
  const C = LISTING_TRIFOLD_COPY
  const [outside, inside] = trifoldSides()
  const [flap, back, cover] = outside.panels, [left, middle, right] = inside.panels
  const P = 22, FOOT = 566
  // ROUND 2 (ZT2) — ONE STORY ACROSS THE PANELS, in the order a reader meets them: the cover → 01 the home in brief (the flap, first
  // seen as the cover opens) → 02 a closer look → 03 room by room → 04 around the corner → 05 see it in person (the back, read last).
  // THE SIGNATURE is the rule system that tells it: every chapter opens on its serif numeral and a hairline. Each fact prints ONCE
  // (integrator review, round 2: the price printed twice and the beds, baths and size twice): the price, address and town on the
  // cover, the beds, baths and size on the flap, the description inside — and no photo competes with the cover's.
  const fx = flap.x + P, fw = flap.w - 2 * P
  const fc = chapterHead(1, C.flapEyebrow, fx, 48, fw, true).gap(8).serif("Flap heading", C.flapTitle, 24, { color: "white", lineHeight: 1.06 }).gap(12).rule(32, "brand:secondary")
  // round QZ (lane QT): the three facts sat in tall empty bands down the whole flap (integrator: 21). They are a ruled block of
  // three now, and the flap's lower half says when to come (the open-house date the listing desk set — an invitation when none is
  // set, never an invented day) and what to ask for, closed by the flap's rule at the foot
  const facts: L[] = []
  const f0 = fc.y + 22, rh = 50
  ;(["listing.beds", "listing.baths", "listing.sqft"] as const).forEach((f, i) => {
    const top = f0 + i * rh
    facts.push(shp(`Fact rule ${i + 1}`, "rect", fx, top, fw, 0.6, "white", { opacity: 0.45 }),
      fld(DESIGN_FIELDS[f], f, fx, top + (rh - 30) / 2, fw, 32, 25, { ...SERIF, color: "white", lineHeight: 1.05 }))
  })
  facts.push(shp("Fact rule 4", "rect", fx, f0 + 3 * rh, fw, 0.6, "white", { opacity: 0.45 }))
  // round QZ (lane FR-B): the flap's small labels (and the cover's eyebrow and the flap's numeral, below) are WHITE on the brand field,
  // like every other word there — set in the brand secondary they failed the template's OWN print check under a brand whose secondary
  // is a mid tone of its primary (a section label at 1.9:1 out of the box; reviewer S2). The ornament (rules, ticks) keeps the secondary.
  const visit = column(fx, f0 + 3 * rh + 26, fw).label(C.flapVisitLabel, 7.5, "white").gap(6)
    .field("Open house", "listing.open_house", 15, 2, { ...SERIF, color: "white", lineHeight: 1.15 }).gap(18)
    .label(C.flapAskLabel, 7.5, "white").gap(8)
  const askTop = visit.y
  C.flapAsk.forEach((a, i) => facts.push(ico("check", fx, askTop + i * 24, 12, "brand:secondary"),
    txt(`Ask ${i + 1}`, a, fx + 20, askTop + i * 24 - 1, fw - 20, 16, 10, { color: "white", lineHeight: 1.3 })))
  facts.push(...visit.layers, shp("Fact rule 5", "rect", fx, FOOT, fw, 0.6, "white", { opacity: 0.45 }))
  // the back: who to call, then the code — the gaps between the words, the contact lines and the code are equal
  const bx = back.x + P, bw = back.w - 2 * P
  const bc = chapterHead(5, C.backEyebrow, bx, 112, bw).gap(8).serif("Back heading", C.backTitle, 24, { lineHeight: 1.06 }).gap(10).text("Back words", C.backBody, 9.5, { lineHeight: 1.45 }).gap(12).rule()
  const QS = 92, contactH = contactRows(bx, 0, bw, 10.5).bottom
  const gap = Math.max(14, (488 - bc.y - contactH - QS) / 2)
  const contact = contactRows(bx, bc.y + gap, bw, 10.5)
  const qy = contact.bottom + gap
  const cx = cover.x, cw = cover.w, ix = cx + P, iw = cw - 2 * P
  // the address takes two lines when it needs them; the rule, the price and the town are anchored to the cover's foot beneath it
  const cvr = column(ix, 372, iw).label(C.coverEyebrow, 7.5, "white").gap(9).field("Address", "listing.address", 27, 2, { ...SERIF, color: "white", lineHeight: 1.04 })
  const cvrFoot = column(ix, 476, iw).rule(28, "brand:secondary").gap(12).field("Price", "listing.price", 22, 1, { ...SERIF, color: "white" }).gap(4).field("City", "listing.city_state", 10, 1, { color: "white" })
  const outsidePage = page("Outside", [
    shp("Flap field", "rect", flap.x, 0, flap.w, 612, "brand:primary"),
    ...fc.layers, ...facts,
    logo(bx, 40, 132, 46),
    ...bc.layers, ...contact.layers,
    qr(bx, qy, QS),
    ...column(bx + QS + 12, qy + 10, bw - QS - 12).text("QR caption", C.backQr, 9.5, { bold: true, color: "brand:primary", lineHeight: 1.25 }).layers,
    shp("Imprint rule", "rect", bx, 496, bw, 0.6, "muted", { opacity: 0.5 }),
    photo("Cover photo", cx, 0, cw, 470, { focusY: 0.45 }),
    shp("Cover field", "rect", cx, 460, cw, 152, "brand:primary"),
    scrim(cx, 190, cw, 290, 90, 0.62),
    ...cvr.layers, ...cvrFoot.layers,
    imprint(t.artifactType, bx, 506, bw, 84, 6.5),
  ])
  const lx = left.x + P, lw = left.w - 2 * P
  const lc0 = chapterHead(2, C.homeEyebrow, lx, 222, lw).gap(8).serif("Home heading", C.homeTitle, 24, { lineHeight: 1.06 }).gap(12).rule().gap(14)
  const lc = lc0.field("Description", "listing.description", 10, Math.floor((FOOT - lc0.y) / 15 - 0.4), { lineHeight: 1.5 })
  const mx = middle.x + P, mw = middle.w - 2 * P
  const mc = chapterHead(3, C.galleryEyebrow, mx, 40, mw).gap(8).serif("Gallery heading", C.galleryTitle, 24, { lineHeight: 1.06 }).gap(16)
  const ph = (FOOT - mc.y - 8) / 2
  const rx = right.x + P, rw = right.w - 2 * P
  const rc = chapterHead(4, C.areaEyebrow, rx, 40, rw).gap(8).serif("Area heading", C.areaTitle, 24, { lineHeight: 1.06 }).gap(12).rule().gap(14).text("Area words", C.areaBody, 9, { lineHeight: 1.45 })
  const places = ringRows(C.areaAsks, rx, rc.y + 16, rw, { ring: 26, titleFs: 10, bodyFs: 8.5, gap: 12, icons: ["pin", "tag", "key"] })
  const inside2 = page("Inside", [
    photo("Inside photo 1", left.x, 0, left.w, 196, { focusY: 0.55 }),
    ...lc.layers,
    ...mc.layers,
    photo("Inside photo 2", mx, mc.y, mw, ph, { mask: "rounded", maskRadius: 6 }), photo("Inside photo 3", mx, mc.y + ph + 8, mw, ph, { mask: "rounded", maskRadius: 6 }),
    ...rc.layers, ...places.layers,
    photo("Neighborhood photo", rx, Math.max(places.bottom + 6, 356), rw, 494 - Math.max(places.bottom + 6, 356), { mask: "rounded", maskRadius: 6 }),
    imprint(t.artifactType, rx, 506, rw, 84, 6.5),
  ])
  return [outsidePage, inside2]
}
/** A tri-fold CHAPTER opening (round 2, ZT2): the chapter's serif numeral and a hairline running to the panel's edge, then its label —
 *  the rule system that carries one story across the panels. Returns the column, to go on stacking beneath. */
function chapterHead(n: number, label: string, x: number, y: number, w: number, onDark = false) {
  const nfs = 22, c = column(x, y, w)
  // round QZ pass 2 (lane FQ2): on a light panel the numeral was set in the ACCENT, and with the default brand kit (amber #F59E0B on
  // white) the template failed its own print check out of the box — "Chapter 2" and "Chapter 3" at 2.1:1. The numeral now takes the
  // brand primary (the color every heading on the panel already reads in) and the accent moves to the hairline, a shape the eye
  // reads as ornament and the contrast rule rightly does not judge.
  c.push(txt(`Chapter ${n}`, String(n).padStart(2, "0"), x, y, 34, Math.ceil(nfs * 1.12), nfs, { ...SERIF, color: onDark ? "white" : "brand:primary", lineHeight: 1.05 }),
    shp(`Chapter ${n} rule`, "rect", x + 38, y + nfs * 0.55, w - 38, 0.6, onDark ? "white" : "brand:accent", { opacity: onDark ? 0.55 : 0.9 }))
  return c.gap(Math.ceil(nfs * 1.12) + 8).label(label, 7.5, onDark ? "white" : "brand:primary")
}

// ── THE SIX PREMIUM FAMILIES (round Z, lane ZT; re-cut by lane ZT2). Each family is one composition across its pieces and every
//    piece is fully editable layers. Words: template-copy FAMILY_COPY; facts and paragraphs: bound fields.
//    1 SIGNATURE LISTING — full-bleed photograph under a brand scrim, the address in the serif.
//    2 MARKET PULSE — a Swiss module grid; the figure is the hero, set large on a hairline grid.
//    3 NEIGHBOR MAIL — an editorial letter: a masthead, a salutation in the serif, the agent's own bio.
//    4 GUIDE LIBRARY — the arch: an arch-framed photograph under a keyline, chapters opened by serif numerals.
//    5 PRESENTATION — large serif numerals (01 · 02 · 03) on hairlines; one idea a slide.
//    6 STREET SIGNAGE — one or two words at street scale in the serif, the facts in heavy Inter beneath.

/** 1 · SIGNATURE LISTING — the feature flyer (letter). */
function signatureFlyer(t: DesignTemplate, z: DesignSize): DesignPage[] {
  const F = FAMILY_COPY.signature, X = 36, W = z.width - 2 * X
  const im = pImprint(t.artifactType, z)
  const desc = column(X, 620, 262).label("The home", 7.5).gap(8).field("Description", "listing.description", 9.5, 6, { lineHeight: 1.45 })
  const agent = column(326, 620, 150).label("Your agent", 7.5).gap(8)
  const contact = contactRows(326, agent.y, 150, 9.5)
  const [cap] = fit("QR caption", "Scan for photos and showing times", 492, 698, 84, 7.5, { color: "muted", align: "center", lineHeight: 1.3 })
  return [page("Front", [
    // the photograph stops where the scrim turns solid (470 pt) — the address sits on the brand field either way, and the hero
    // keeps 240+ ppi from a 1,600 px tall listing photo
    photo("Hero photo", 0, 0, 612, 470, { focusY: 0.5 }),
    // the brand's mark on a white plate hung from the trim (it runs into the bleed so no sliver of photo shows above it)
    shp("Logo plate", "rect", 444, -9, 132, 84, "white"), logo(456, 18, 108, 44),
    shp("Hero field", "rect", 0, 460, 612, 96, "brand:primary"),
    scrim(0, 220, 612, 260, 90, 0.84),
    txt("Section label", F.eyebrow, X, 450, 300, 11, 8, { bold: true, caps: true, tracking: TRACK, color: "brand:secondary" }),
    fld("Address", "listing.address", X, 468, 372, 38, 32, { ...SERIF, color: "white", lineHeight: 1.04 }),
    fld("City", "listing.city_state", X, 512, 372, 15, 11, { color: "white" }),
    fld("Price", "listing.price", 392, 472, 184, 32, 26, { ...SERIF, color: "white", align: "right" }),
    shp("Price rule", "rect", 548, 512, 28, 2, "brand:secondary"),
    ...factStrip(X, 574, W, 15, "brand:primary", { ...SERIF }),
    shp("Band rule", "rect", X, 604, W, 0.6, "muted", { opacity: 0.5 }),
    ...desc.layers,
    shp("Divider", "rule", 305, 624, 2, 60, "brand:accent"),
    ...agent.layers, ...contact.layers,
    qr(498, 620, 72), cap,
    im,
  ])]
}
/** 1 · SIGNATURE LISTING — a three-slide square carousel: cover, the home, the visit. */
function signatureCarousel(t: DesignTemplate): DesignPage[] {
  const F = FAMILY_COPY.signature, X = 72, W = 936
  const im = (color: DesignColor) => imprint(t.artifactType, X, 936, W, 80, 16, color)
  const home = column(X, 612, W).label("The home", 24, "brand:primary").gap(14).field("Address", "listing.address", 54, 1, { ...SERIF, color: "brand:primary", lineHeight: 1.05 }).gap(18).field("Description", "listing.description", 28, 4, { lineHeight: 1.4 })
  return [
    page("Cover", [
      photo("Photo", 0, 0, 1080, 1080, { focusY: 0.45 }),
      scrim(0, 404, 1080, 676, 90, 0.5),
      txt("Section label", F.eyebrow, X, 746, 600, 34, 24, { bold: true, caps: true, tracking: TRACK, color: "brand:secondary" }),
      fld("Address", "listing.address", X, 786, W, 84, 74, { ...SERIF, color: "white", lineHeight: 1.04 }),
      fld("City", "listing.city_state", X, 876, 560, 40, 30, { color: "white" }),
      fld("Price", "listing.price", 640, 866, 368, 56, 46, { ...SERIF, color: "white", align: "right" }),
      im("white"),
    ]),
    page("The home", [
      photo("Living photo", 0, 0, 1080, 560, { focusY: 0.55 }),
      shp("Ribbon", "rect", 0, 560, 1080, 10, "brand:secondary"),
      ...home.layers,
      im("ink"),
    ]),
    page("Visit", [
      ...column(X, 120, W).label(LISTING_TRIFOLD_COPY.backEyebrow, 24, "brand:secondary").gap(20).serif("Heading", F.cta, 96, { color: "white", lineHeight: 1.02 }).gap(26).rule(96, "brand:secondary", 5).layers,
      shp("Card", "rect", X, 500, W, 360, "white", { radius: 28 }),
      photo("Agent portrait", X + 44, 548, 264, 264, { mask: "circle", focusY: 0.35 }),
      ...contactRows(X + 352, 572, W - 400, 28).layers,
      im("white"),
    ], "brand:primary"),
  ]
}
/** 1 · SIGNATURE LISTING — the story or reel cover (the lower 15% is left to the platform's own controls). */
function signatureStory(t: DesignTemplate): DesignPage[] {
  const F = FAMILY_COPY.signature, X = 96, W = 888
  const c = column(X, 1060, W).label(F.storyKicker, 34, "brand:secondary").gap(20).serif("Title", F.storyTitle, 136, { color: "white", lineHeight: 1.0 }).gap(24).rule(96, "brand:secondary", 6).gap(24)
    .field("Address", "listing.address", 50, 1, { bold: true, color: "white" }).gap(6).field("Agent", "agent.name", 38, 1, { color: "white" })
  return [page("Cover", [
    photo("Photo", 0, 0, 1080, 1920, { focusY: 0.4 }),
    scrim(0, 200, 1080, 1720, 90, 0.5),
    ...c.layers,
    imprint(t.artifactType, X, 1508, W, 104, 20, "white"),
  ])]
}
/** 1 · SIGNATURE LISTING — the video thumbnail (legible at the size a list shows it). */
function signatureThumb(t: DesignTemplate): DesignPage[] {
  const F = FAMILY_COPY.signature
  const c = column(64, 140, 520).label(F.eyebrow, 20, "brand:secondary").gap(16).serif("Title", F.thumbTitle, 104, { color: "white", lineHeight: 0.98 }).gap(20).rule(72, "brand:secondary", 5).gap(18)
    .field("Area", "listing.city_state", 34, 1, { color: "white" })
  return [page("Thumbnail", [
    photo("Photo", 0, 0, 1280, 720, { focusX: 0.62 }),
    scrim(0, 0, 1280, 720, 180, 0.5),
    ...c.layers,
    imprint(t.artifactType, 64, 584, 520, 88, 14, "white"),
  ])]
}
/** 1 · SIGNATURE LISTING — the property fact sheet (letter). */
function signatureSheet(t: DesignTemplate, z: DesignSize): DesignPage[] {
  const X = 36, W = 540
  const im = pImprint(t.artifactType, z)
  const about = column(X, 452, 300).label("The home", 7.5).gap(8).field("Description", "listing.description", 10, 9, { lineHeight: 1.5 })
  const contact = contactRows(372, 528, 204, 10)
  const [cap] = fit("QR caption", "Scan for photos and showing times", 456, contact.bottom + 24, 120, 8, { color: "muted", lineHeight: 1.3 })
  return [page("Sheet", [
    photo("Photo", 0, 0, 612, 330, { focusY: 0.55 }),
    scrim(0, 110, 612, 220, 90, 0.5),
    txt("Section label", "Property fact sheet", X, 224, 360, 11, 8, { bold: true, caps: true, tracking: TRACK, color: "brand:secondary" }),
    fld("Address", "listing.address", X, 242, 420, 36, 30, { ...SERIF, color: "white", lineHeight: 1.04 }),
    fld("City", "listing.city_state", X, 284, 420, 15, 11, { color: "white" }),
    fld("Price", "listing.price", X, 354, 170, 32, 26, { ...SERIF, color: "brand:primary" }),
    shp("Fact divider", "rect", X + 186, 356, 0.6, 30, "muted", { opacity: 0.6 }),
    ...factStrip(X + 206, 362, W - 206, 14, "brand:primary", { ...SERIF }),
    shp("Band rule", "rect", X, 408, W, 1.2, "brand:primary"),
    shp("Band rule thin", "rect", X, 412, W, 0.5, "brand:primary"),
    ...about.layers,
    // two details under the words, on one baseline with the code panel
    photo("Detail photo 1", X, 622, 146, 98, { mask: "rounded", maskRadius: 4, focusY: 0.55 }), photo("Detail photo 2", X + 154, 622, 146, 98, { mask: "rounded", maskRadius: 4, focusY: 0.55 }),
    logo(372, 452, 150, 52),
    ...contact.layers,
    qr(372, contact.bottom + 16, 72), cap,
    im,
  ])]
}

/** 2 · MARKET PULSE — the market reading infographic (portrait post): four SOURCED figures on a Swiss grid, the first module
 *  inverted on the brand field for the rhythm, and the source line of the reading. */
function marketInfographic(t: DesignTemplate): DesignPage[] {
  const M = FAMILY_COPY.market, X = 64, W = 952
  const head = column(X, 72, W).label(M.eyebrow, 22, "brand:primary").gap(18).serif("Title", M.title, 92, { lineHeight: 1.0 }).gap(14).field("Area", "listing.city_state", 30, 1, { prefix: "Around ", color: "ink" })
  const top = head.y + 30
  const mods = NL_MARKET_TILES.flatMap((f, i) => {
    const x = X + (i % 2) * 488, y = top + 18 + Math.floor(i / 2) * 330, dark = i === 0
    return [
      dark ? shp(`Module ${i + 1}`, "rect", x, y, 464, 306, "brand:primary") : shp(`Module rule ${i + 1}`, "rect", x, y, 464, 3, "brand:primary"),
      txt(`Index ${i + 1}`, String(i + 1).padStart(2, "0"), x + (dark ? 32 : 0), y + 28, 80, 30, 22, { bold: true, tracking: TRACK, color: dark ? "brand:secondary" : "brand:primary" }),
      fld(`Figure: ${DESIGN_FIELDS[f]}`, f, x + (dark ? 32 : 0), y + 76, dark ? 400 : 440, 100, 86, { bold: true, color: dark ? "white" : "brand:primary", lineHeight: 1.0 }),
      txt(`Label: ${DESIGN_FIELDS[f]}`, DESIGN_FIELDS[f], x + (dark ? 32 : 0), y + 196, dark ? 400 : 440, 72, 26, { color: dark ? "white" : "ink", lineHeight: 1.3 }),
    ]
  })
  const foot = top + 18 + 2 * 330 + 4
  return [page("Infographic", [
    ...head.layers,
    shp("Grid rule", "rect", X, top, W, 6, "brand:primary"),
    ...mods,
    shp("Foot rule", "rect", X, foot, W, 1, "muted", { opacity: 0.6 }),
    fld("Market source", "market.source", X, foot + 16, W, 30, 22, { color: "muted" }),
    txt("Method", M.deck, X, foot + 50, W, 60, 22, { color: "muted", lineHeight: 1.3 }),
    logo(X, 1184, 200, 70),
    imprint(t.artifactType, 300, 1176, 716, 110, 16),
  ])]
}
/** 2 · MARKET PULSE — the market analysis slides (CMA): the title, the recent sales read from the listing's own analysis (only
 *  sales that carry a price, a date and a recorded source — none are typed in, and an empty table says so), and how to read it. */
function marketSlides(t: DesignTemplate): DesignPage[] {
  const M = FAMILY_COPY.market
  const im = (c: DesignColor = "ink") => imprint(t.artifactType, 48, 624, 1184, 84, 14, c)
  return [
    page("Title", [
      photo("Photo", 700, 0, 580, 720, { focusY: 0.5 }),
      shp("Band", "rect", 684, 0, 16, 720, "brand:primary"),
      ...column(72, 150, 560).label(M.cmaTitleEyebrow, 18, "brand:primary").gap(18).field("Address", "listing.address", 62, 2, { ...SERIF, color: "brand:primary", lineHeight: 1.02 }).gap(18).rule(72, "brand:accent", 4).gap(18).field("Prepared by", "agent.name", 24, 1, { prefix: "Prepared by ", color: "muted" }).layers,
      logo(72, 470, 200, 72),
      imprint(t.artifactType, 48, 560, 600, 144, 14),
    ]),
    page("Recent sales", [
      ...column(72, 52, 1100).label(M.cmaSalesEyebrow, 18, "brand:primary").gap(12).serif("Heading", M.cmaSalesTitle, 50).gap(6).field("Near", "listing.address", 22, 1, { prefix: "Recorded sales near ", color: "muted" }).layers,
      // ROUND 2 (ZT2): ONE record-shaped field (cma.sales — expandDesignLayers) in place of a five-row ruled table and four column
      // fields: a list exactly as long as the record, the strip placing each sale by its recorded price, the source line — and with
      // no sourced sale, one designed held panel (the old table printed two sales over three blank rules)
      fld("Recent sales", "cma.sales", 72, 214, 1136, 394, 19),
      im(),
    ]),
    page("How to read it", [
      ...column(72, 52, 1100).label(M.cmaEyebrow, 18, "brand:primary").gap(12).serif("Heading", M.cmaReadTitle, 50).layers,
      // the family's Swiss module grid (the infographic's): three modules on one baseline, the first inverted on the brand field
      ...M.cmaMethod.flatMap((c, i) => {
        const x = 72 + i * 384, dark = i === 0, ix = x + 28, iw = 296
        return [dark ? shp(`Module ${i + 1}`, "rect", x, 190, 352, 384, "brand:primary") : shp(`Module ${i + 1} rule`, "rect", x, 190, 352, 4, "brand:primary"),
          ...(dark ? [] : [shp(`Module ${i + 1} keyline`, "rect", x, 573, 352, 1, "muted", { opacity: 0.5 })]),
          ...column(ix, 222, iw).text(`Index ${i + 1}`, `0${i + 1}`, 22, { bold: true, color: dark ? "brand:secondary" : "brand:primary", lineHeight: 1.1 }).gap(56)
            .text(`Card title ${i + 1}`, c.title, 28, { bold: true, color: dark ? "white" : "brand:primary", lineHeight: 1.12 }).gap(14)
            .text(`Card text ${i + 1}`, c.text, 19, { color: dark ? "white" : "ink", lineHeight: 1.42 }).layers]
      }),
      im(),
    ]),
  ]
}
/** 2 · MARKET PULSE — the email header: the logo on a white plate, the brand and the section line on the brand field. */
function marketEmailHeader(t: DesignTemplate): DesignPage[] {
  return [page("Header", [
    // the masthead field (section line, brand in the serif) framed by a corner of the secondary color, with the logo plate and a
    // quiet legal strip forming one white L around it: 14 px is the smallest type a phone reads (the save gate's floor), and set
    // in muted ink on white across the full width the compliance line stays legible without competing with the brand.
    // Round QZ (lane QT): the strip was 90 px and most brands' imprint takes two 14 px lines, so a band of empty white sat
    // under the legal line (scored 21). The field now takes 124 px; the strip keeps room for a three-line imprint (a brokerage
    // License # line makes three) and no more.
    shp("Plate", "rect", 0, 0, 150, 124, "white"),
    logo(18, 30, 114, 64),
    shp("Legal strip", "rect", 0, 124, 600, 76, "white"),
    shp("Rule", "rect", 150, 0, 4, 124, "brand:secondary"),
    shp("Base rule", "rect", 150, 120, 450, 4, "brand:secondary"),
    txt("Section label", FAMILY_COPY.market.emailLine, 178, 26, 404, 18, 14, { bold: true, caps: true, tracking: TRACK, color: "brand:secondary" }),
    fld("Brand", "brand.display_name", 178, 50, 404, 48, 34, { ...SERIF, color: "white", lineHeight: 1.08 }),
    imprint(t.artifactType, 16, 132, 568, 64, 14, "muted"),
  ], "brand:primary")]
}

/** 3 · NEIGHBOR MAIL — the neighbor postcard (6 × 9 in): a masthead and a letter. */
function mailNeighbor(t: DesignTemplate): DesignPage[] {
  const M = FAMILY_COPY.mail
  const front = column(30, 92, 214).label(M.neighborKicker, 7.5, "brand:primary").gap(10).serif("Headline", M.neighborFront, 34, { lineHeight: 1.02 }).gap(14).rule(28).gap(14)
    .field("From", "agent.name", 13, 1, { ...SERIF, prefix: "From ", color: "brand:primary" })
  const letter = column(30, 30, 282).serif("Salutation", M.salutation, 20).gap(10).field("Agent bio", "agent.bio", 9.5, 4, { lineHeight: 1.45 }).gap(8).text("Offer", M.neighborBody, 9.5, { lineHeight: 1.45 }).gap(10).field("Signature", "agent.name", 15, 1, { ...SERIF, color: "brand:primary" })
  return [
    page("Front", [
      shp("Masthead rule", "rect", 30, 30, 214, 1.5, "brand:primary"), shp("Masthead rule thin", "rect", 30, 34, 214, 0.5, "brand:primary"),
      fld("Masthead", "brand.display_name", 30, 44, 214, 26, 17, { ...SERIF, color: "brand:primary" }),
      ...front.layers,
      photo("Street photo", 270, 0, 378, 432, { focusY: 0.55 }),
      imprint(t.artifactType, 30, 330, 214, 80, 6.5),
    ]),
    page("Back", [
      ...letter.layers,
      ...reachRows(30, letter.y + 8, 282, 9.5).layers,
      qr(30, 312, 72),
      txt("QR caption", M.neighborQr, 114, 322, 196, 40, 8.5, { color: "muted", lineHeight: 1.3 }),
      shp("Mailing panel", "rect", 342, 24, 282, 300, null, { stroke: "muted", strokeWidth: 0.8, radius: 6 }),
      txt("Mailing note", M.mailing, 356, 36, 254, 14, 7.5, { color: "muted" }),
      imprint(t.artifactType, 342, 340, 282, 72, 6.5),
    ]),
  ]
}
/** 3 · NEIGHBOR MAIL — the just-listed postcard (box kit piece): the photo with a paper masthead card, and the letter. */
function mailJustListed(t: DesignTemplate): DesignPage[] {
  const M = FAMILY_COPY.mail
  // the masthead card sits in the sky corner (never over the house); the imprint runs on a paper footer under the photograph
  const card = column(42, 42, 232).label(FAMILY_COPY.signature.eyebrow, 7.5, "brand:primary").gap(8).field("Address", "listing.address", 24, 1, { ...SERIF, color: "brand:primary", lineHeight: 1.04 }).gap(3).field("City", "listing.city_state", 10, 1, { color: "muted" })
  const back = column(30, 30, 282).field("Price", "listing.price", 24, 1, { ...SERIF, color: "brand:primary" }).gap(8)
  const contact = contactRows(30, back.y + 40, 282, 9.5)
  return [
    page("Front", [
      photo("Photo", 0, 0, 648, 360, { focusY: 0.3 }),
      shp("Card", "rect", 24, 24, 268, card.y - 24 + 16, "white"),
      shp("Card rule", "rect", 24, 24, 268, 4, "brand:primary"),
      ...card.layers,
      imprint(t.artifactType, 30, 372, 588, 40, 6.2),
    ]),
    page("Back", [
      ...back.layers,
      ...factStrip(30, back.y, 282, 10, "ink", {}, "muted"),
      shp("Rule", "rect", 30, back.y + 24, 282, 0.6, "muted", { opacity: 0.5 }),
      ...contact.layers,
      txt("Neighbor note", M.justListedNote, 30, contact.bottom + 6, 282, 40, 9.5, { lineHeight: 1.4 }),
      qr(30, 270, 72), txt("QR caption", "Scan for every photo and the showing times", 112, 280, 190, 36, 8.5, { color: "muted", lineHeight: 1.3 }),
      shp("Mailing panel", "rect", 342, 24, 282, 300, null, { stroke: "muted", strokeWidth: 0.8, radius: 6 }),
      txt("Mailing note", M.mailing, 356, 36, 254, 14, 7.5, { color: "muted" }),
      imprint(t.artifactType, 30, 352, 588, 58, 6.5),
    ]),
  ]
}

/** 4 · GUIDE LIBRARY — the booklet (5.5 × 8.5 in): an arch-framed cover, a chapter, two more and the back. */
function guideBooklet(t: DesignTemplate, z: DesignSize): DesignPage[] {
  // The column and the imprint follow the page (half_letter 396 × 612 pt → W 336, imprint at 560: the same layout as before).
  const G = FAMILY_COPY.guide, X = 30, W = z.width - 2 * X
  const im = (c: DesignColor = "ink") => imprint(t.artifactType, X, z.height - 52, W, 32, 6, c)
  const ch = (n: number) => G.chapters[n]
  const cov = column(X, 362, W).label(G.bookKicker, 7.5, "brand:secondary").gap(9).serif("Title", G.bookTitle, 27, { color: "white", lineHeight: 1.04, align: "center" }).gap(12)
  return [
    page("Cover", [
      shp("Arch keyline", "arch", 86, 34, 224, 302, null, { stroke: "brand:secondary", strokeWidth: 1 }),
      photo("Cover photo", 98, 46, 200, 290, { mask: "arch", focusY: 0.5 }),
      ...cov.layers.map((l): L => (l.kind === "text" && l.name === "Section label" ? { ...l, align: "center" } : l)),
      shp("Accent rule", "rect", 184, cov.y, 28, 2, "brand:secondary"),
      ...column(X, cov.y + 14, W).text("Subtitle", G.bookDeck, 10, { color: "white", lineHeight: 1.4, align: "center" }).layers,
      fld("Agent", "agent.name", X, 526, W, 18, 12, { ...SERIF, color: "white", align: "center" }),
      im("white"),
    ], "brand:primary"),
    page("Chapter one", [
      txt("Chapter number", "01", X, 34, 140, 72, 68, { ...SERIF, color: "brand:accent", lineHeight: 1.0 }),
      ...column(X, 118, W).label("Chapter one", 7.5).gap(8).serif("Chapter title", ch(0).title, 24, { lineHeight: 1.06 }).gap(12).rule().gap(14).text("Body", ch(0).text, 10.5, { lineHeight: 1.55 }).gap(16)
        .serif("Pull line", G.pullLine, 15, { lineHeight: 1.25 }).layers,
      photo("Chapter photo", X, 344, W, 196, { mask: "rounded", maskRadius: 8, focusY: 0.5 }),
      im(),
    ]),
    page("Chapters two and three", [
      ...[1, 2].flatMap((n, i) => {
        const y = 36 + i * 168
        return [txt(`Chapter number ${n + 1}`, `0${n + 1}`, X, y, 90, 48, 44, { ...SERIF, color: "brand:accent", lineHeight: 1.0 }),
          ...column(X, y + 54, W).serif(`Chapter title ${n + 1}`, ch(n).title, 19, { lineHeight: 1.08 }).gap(8).text(`Body ${n + 1}`, ch(n).text, 10.5, { lineHeight: 1.5 }).layers]
      }),
      shp("Notes panel", "rect", X, 384, W, 156, "brand:primary", { opacity: 0.06, radius: 8 }),
      txt("Notes label", G.notesLabel, X + 16, 398, W - 32, 12, 7.5, { bold: true, caps: true, tracking: TRACK, color: "brand:primary" }),
      ...[0, 1, 2, 3].map((i) => shp(`Notes line ${i + 1}`, "rule", X + 16, 436 + i * 26, W - 32, 0.8, "muted")),
      im(),
    ]),
    page("Back", [
      ...column(X, 60, W).label("Your next step", 7.5, "brand:secondary").gap(9).serif("Back title", G.backTitle, 26, { color: "white", lineHeight: 1.06 }).layers,
      ...contactRows(X, 176, W, 12, true).layers,
      shp("Code card", "rect", X, 320, 132, 132, "white", { radius: 10 }),
      qr(X + 10, 330, 112),
      txt("QR caption", "Scan for the full guide online", X + 150, 360, 186, 40, 11, { bold: true, color: "white", lineHeight: 1.3 }),
      im("white"),
    ], "brand:primary"),
  ]
}
/** 4 · GUIDE LIBRARY — the checklist lead magnet (letter): the arch-framed cover, the checklist and the next step. */
function guideMagnet(t: DesignTemplate, z: DesignSize): DesignPage[] {
  const G = FAMILY_COPY.guide, X = 36, W = 540
  const im = () => pImprint(t.artifactType, z)
  const cov = column(X, 120, 288).label(G.magnetKicker, 8).gap(12).serif("Title", G.magnetTitle, 38, { lineHeight: 1.02 }).gap(16).rule(36).gap(16).text("Subtitle", G.magnetDeck, 14, { color: "muted", lineHeight: 1.4 })
  const inside = ringRows(G.magnetInside, X, 492, W, { ring: 30, titleFs: 11.5, bodyFs: 9.5, gap: 10, icons: ["check", "tag", "phone"] })
  return [
    page("Cover", [
      shp("Top bar", "rect", 0, 0, 612, 8, "brand:primary"),
      logo(X, 40, 132, 46),
      ...cov.layers,
      shp("Arch keyline", "arch", 336, 52, 240, 390, null, { stroke: "brand:accent", strokeWidth: 1 }),
      photo("Cover photo", 350, 66, 212, 376, { mask: "arch", focusY: 0.5 }),
      shp("Inside rule", "rect", X, 470, W, 0.6, "muted", { opacity: 0.6 }),
      ...inside.layers,
      ...agentCard(X, Math.max(inside.bottom + 10, 640), 300, 76, 12, "Your guide from", true),
      im(),
    ]),
    page("Checklist", [
      shp("Top bar", "rect", 0, 0, 612, 8, "brand:primary"),
      ...column(X, 46, W).label("Step by step", 8, "brand:primary").gap(10).serif("Heading", "Work through these in order", 32).gap(14).rule().layers,
      ...G.checklist.flatMap((c, i) => {
        const y = 156 + i * 104
        return [txt(`Number ${i + 1}`, `0${i + 1}`, X, y - 4, 64, 46, 40, { ...SERIF, color: "brand:accent", lineHeight: 1.0 }),
          shp(`Box ${i + 1}`, "rect", 548, y + 6, 26, 26, null, { stroke: "brand:primary", strokeWidth: 1.2, radius: 4 }),
          txt(`Step ${i + 1}`, c, X + 74, y + 6, 420, 60, 15, { bold: true, color: "brand:primary", lineHeight: 1.3 }),
          shp(`Line ${i + 1}`, "rect", X, y + 84, W, 0.8, "muted", { opacity: 0.4 })]
      }),
      im(),
    ]),
    page("Next step", [
      shp("Top bar", "rect", 0, 0, 612, 8, "brand:primary"),
      ...column(X, 46, W).label("Your next step", 8, "brand:primary").gap(10).serif("Heading", "Talk it through with a person", 32).gap(14).rule().layers,
      ...agentCard(X, 150, W, 120, 16, "Your agent", true),
      ...reachRows(X, 304, 320, 14).layers,
      ...ringRows(G.nextSteps, X, 392, 320, { ring: 30, titleFs: 12, bodyFs: 10, gap: 18 }).layers,
      shp("Code panel", "rect", 390, 296, 186, 216, "brand:primary", { opacity: 0.07, radius: 12 }),
      qr(408, 314, 150),
      txt("QR caption", "Scan to book a time", 400, 474, 166, 20, 11, { bold: true, color: "brand:primary", align: "center" }),
      im(),
    ]),
  ]
}

/** 5 · PRESENTATION — the clean deck: title, agenda, one idea, close. */
function presentationDeck(t: DesignTemplate): DesignPage[] {
  const D2 = FAMILY_COPY.deck
  const im = (c: DesignColor = "ink") => imprint(t.artifactType, 48, 644, 1184, 60, 14, c)
  return [
    page("Title", [
      photo("Photo", 640, 0, 640, 720, { focusY: 0.5 }),
      shp("Ribbon", "rect", 640, 0, 10, 720, "brand:secondary"),
      txt("Spine label", "Presentation", 470, 344, 260, 24, 16, { bold: true, caps: true, tracking: TRACK, color: "brand:secondary", rotation: 270 }),
      ...column(72, 150, 500).serif("Title", D2.title, 64, { color: "white", lineHeight: 1.02 }).gap(26).rule(72, "brand:secondary", 4).gap(22)
        .field("Presenter", "agent.name", 26, 1, { color: "white" }).layers,
      imprint(t.artifactType, 48, 600, 560, 104, 14, "white"),
    ], "brand:primary"),
    page("Agenda", [
      ...column(72, 60, 1100).label("Today", 18, "brand:primary").gap(12).serif("Heading", D2.agendaTitle, 54).layers,
      ...D2.agenda.flatMap((c, i) => {
        const x = 72 + i * 384
        // ROUND 2 review: the module grid is set larger and lower (numeral 150, title 36, text 23) so the three modules hold the
        // slide down to the imprint instead of sitting on its top half over an empty band
        return [txt(`Number ${i + 1}`, `0${i + 1}`, x, 196, 240, 160, 150, { ...SERIF, color: "brand:accent", lineHeight: 1.0 }), shp(`Rule ${i + 1}`, "rect", x, 376, 336, 1.5, "brand:primary"),
          ...column(x, 398, 336).serif(`Card title ${i + 1}`, c.title, 36, { lineHeight: 1.1 }).gap(14).text(`Card text ${i + 1}`, c.text, 23, { lineHeight: 1.42 }).layers]
      }),
      im(),
    ]),
    page("One idea", [
      photo("Photo", 0, 0, 600, 720, { focusY: 0.5 }),
      ...column(680, 140, 528).label("One idea", 18, "brand:primary").gap(16).serif("Point", D2.point, 58, { lineHeight: 1.04 }).gap(24).rule(72, "brand:accent", 4).gap(24).text("Support", D2.support, 25, { color: "muted", lineHeight: 1.4 }).layers,
      imprint(t.artifactType, 680, 600, 552, 104, 14),
    ]),
    page("Close", [
      ...column(72, 96, 720).serif("Heading", D2.close, 104, { color: "white", lineHeight: 1.0 }).gap(24).rule(72, "brand:secondary", 4).layers,
      ...contactRows(72, 300, 640, 26, true).layers,
      shp("Code card", "rect", 900, 96, 280, 400, "white", { radius: 20 }),
      logo(940, 124, 200, 70),
      qr(930, 220, 220),
      txt("QR caption", "Scan to keep these slides", 880, 512, 320, 30, 20, { color: "white", align: "center" }),
      im("white"),
    ], "brand:primary"),
  ]
}
/** 5 · PRESENTATION — the buyer consultation slides (buyer content only; no seller pricing). */
function presentationBuyer(t: DesignTemplate): DesignPage[] {
  const B = FAMILY_COPY.deck
  const im = () => imprint(t.artifactType, 48, 644, 1184, 60, 14)
  return [
    page("Welcome", [
      photo("Photo", 700, 0, 580, 720, { focusY: 0.5 }),
      shp("Ribbon", "rect", 690, 0, 10, 720, "brand:secondary"),
      ...column(72, 110, 560).label("Buyer consultation", 18, "brand:primary").gap(16).serif("Title", B.buyerTitle, 56, { lineHeight: 1.04 }).gap(22).rule(72, "brand:accent", 4).layers,
      ...agentCard(72, 400, 560, 140, 24, "Your agent", true),
      imprint(t.artifactType, 48, 600, 620, 104, 14),
    ]),
    page("How it works", [
      ...column(72, 60, 1100).label("How the search works", 18, "brand:primary").gap(12).serif("Heading", B.buyerSettleTitle, 54).layers,
      ...B.buyerSettle.flatMap((c, i) => {
        const x = 72 + i * 384
        // ROUND 2 review: the module grid is set larger and lower (numeral 150, title 36, text 23) so the three modules hold the
        // slide down to the imprint instead of sitting on its top half over an empty band
        return [txt(`Number ${i + 1}`, `0${i + 1}`, x, 196, 240, 160, 150, { ...SERIF, color: "brand:accent", lineHeight: 1.0 }), shp(`Rule ${i + 1}`, "rect", x, 376, 336, 1.5, "brand:primary"),
          ...column(x, 398, 336).serif(`Card title ${i + 1}`, c.title, 36, { lineHeight: 1.1 }).gap(14).text(`Card text ${i + 1}`, c.text, 23, { lineHeight: 1.42 }).layers]
      }),
      im(),
    ]),
    page("Have ready", [
      ...column(72, 60, 640).label("Have these ready", 18, "brand:primary").gap(12).serif("Heading", B.buyerReadyTitle, 54).layers,
      ...ringRows(B.buyerReady, 72, 236, 640, { ring: 100, titleFs: 32, bodyFs: 23, gap: 76, icons: ["mail", "check"] }).layers,
      shp("Contact panel", "rect", 780, 200, 428, 360, "brand:primary", { opacity: 0.07, radius: 20 }),
      ...contactRows(816, 236, 360, 22).layers,
      im(),
    ]),
  ]
}

/** 6 · STREET SIGNAGE — the open-house sign (18 × 24 in): read from the curb. The day is the listing's own open-house date; with
 *  none set, an invitation that names no day and no hour. */
function signageOpenHouse(t: DesignTemplate): DesignPage[] {
  const G = FAMILY_COPY.signage
  return [page("Sign", [
    shp("Field", "rect", 0, 0, 1296, 1000, "brand:primary"),
    shp("Logo plate", "rect", 80, 80, 400, 170, "white", { radius: 14 }),
    logo(100, 100, 360, 130),
    txt("Headline", G.openHouse, 80, 300, 1136, 640, 312, { ...SERIF, color: "white", lineHeight: 0.96 }),
    shp("Accent rule", "rect", 0, 1000, 1296, 18, "brand:secondary"),
    fld("When", "listing.open_house", 80, 1070, 1136, 116, 92, { ...SERIF, color: "brand:primary", lineHeight: 1.04 }),
    ico("pin", 80, 1222, 92, "brand:accent"),
    fld("Address", "listing.address", 200, 1222, 1016, 96, 80, { bold: true }),
    fld("Agent", "agent.name", 200, 1330, 1016, 72, 58, { color: "muted" }),
    shp("Imprint rule", "rect", 80, 1450, 1136, 2, "muted", { opacity: 0.5 }),
    imprint(t.artifactType, 80, 1476, 1136, 196, 22),
  ])]
}
/** 6 · STREET SIGNAGE — the just-listed yard sign (24 × 18 in, box kit piece). */
function signageJustListed(t: DesignTemplate): DesignPage[] {
  const G = FAMILY_COPY.signage
  return [page("Sign", [
    shp("Field", "rect", 0, 0, 1060, 1296, "brand:primary"),
    shp("Ribbon", "rect", 1060, 0, 22, 1296, "brand:secondary"),
    txt("Headline", G.justListed, 90, 96, 920, 500, 250, { ...SERIF, color: "white", lineHeight: 0.96 }),
    shp("Accent rule", "rect", 90, 618, 160, 10, "brand:secondary"),
    fld("Phone", "agent.phone", 90, 670, 940, 130, 110, { bold: true, color: "white" }),
    fld("Agent", "agent.name", 90, 816, 940, 80, 64, { color: "white" }),
    logo(1160, 90, 480, 200),
    qr(1200, 400, 400),
    txt("QR caption", G.scan, 1150, 830, 500, 130, 52, { ...SERIF, color: "brand:primary", align: "center", lineHeight: 1.1 }),
    imprint(t.artifactType, 90, 1010, 940, 200, 22, "white"),
  ])]
}

// ── THE MARKET NEWSLETTER, composed FROM the one newsletter section model (lib/kernel/newsletter/section-types.ts — the taxonomy the
//    newsletter generators, the assembler and the section planner write). Round Y follow-up (integrator, 2026-12-09): the owner's
//    words on the reference — it does not have our sections, but its layout is good. So the LAYOUT is a masthead, tinted section
//    panels paired two-up where a section is short, and a closing agent block; the SECTIONS are the model's, in its default order.
//    A section the model gains appears here with its own label and description; one it drops disappears. Each section's panel
//    grows to absorb its page's leftover height, so no page ends on an empty half. ─────────────────────────────────────────────

/** The newsletter's sections in the model's default order. `custom` (a section the generator could not classify) is not a slot. */
const newsletterSections = (): NewsletterSectionTypeDef[] => ALL_SECTION_TYPES.filter((d) => d.key !== "custom").sort((a, b) => a.defaultOrder - b.defaultOrder)
const nlLabel = (d: NewsletterSectionTypeDef) => NEWSLETTER_COPY.readerLabels[d.key] ?? d.label
/** Sections that take the full width; every other section is a half panel, paired with its neighbor when that one is half too. */
// ROUND 2 (ZT2): the client story and the café were full width while they printed a slot line and a photo; held, they are half cards
const NL_FULL_WIDTH = new Set(["agent_intro", "market_update", "new_listings", "property_highlight", "tips", "cta"])
/** The held sentence of a section the copy names no line for (a section added to the platform's model later): its own label. */
const heldSentenceFor = (label: string) => `Nothing verified for ${label.toLowerCase()} is on file for this issue, so nothing is printed in its place.`
/** The market snapshot's figures — the twin's labels, read from the field vocabulary (one wording). */
const NL_MARKET_TILES = ["market.active_listings", "market.new_listings_30d", "market.median_asking_price", "market.avg_days_on_market"] as const
interface NlBlock { half: boolean; grow: number; minH: (w: number) => number; build: (x: number, y: number, w: number, h: number) => L[] }

function newsletterPages(t: DesignTemplate, z: DesignSize): DesignPage[] {
  const P = 12, G = 12, HEAD = 30, X = 36, W = z.width - 2 * X, HALF = (W - G) / 2
  const IMPRINT_FS = 6.5
  const BOTTOM = z.height - z.safe - IMPRINT_FS * 1.3 * 4 - 10
  const START_FIRST = 138, START_NEXT = 46, CLOSE_H = 180
  const SLOT = 11, SLH = 1.35
  const tH = (s: string, size: number, w: number, lh = 1.25) => layoutText(s, size, w).length * lineAdvance(size, lh)
  const panel = (d: NewsletterSectionTypeDef, x: number, y: number, w: number, h: number, fill: DesignColor = "paper", o: Partial<ShapeLayer> = {}) => shp(`Panel: ${nlLabel(d)}`, "rect", x, y, w, h, fill, { radius: 8, ...o })
  const head = (d: NewsletterSectionTypeDef, x: number, y: number, w: number, color: DesignColor = "brand:primary") => eyebrow(nlLabel(d), x + P, y + P, w - 2 * P, 9, color)
  // ROUND 2 (ZT2) — NO SLOT LINE IS PRINTED. A section printed the words it asked the agent for ("One local news item in your own
  // words…") in an empty panel. Now a section with a VERIFIED MODULE prints it — the issue's event and listing, read from the issue
  // lane ZN's writer stored (the record-shaped fields issue.event / issue.spotlight) — and a section without one is a HELD card: a
  // dashed keyline (the space is reserved, not forgotten), its label, and one sentence to the reader saying what is not on file.
  const HELD_FS = 9.5, TAG_FS = 7.5
  const heldLine = (d: NewsletterSectionTypeDef) => NEWSLETTER_COPY.held[d.key] ?? heldSentenceFor(nlLabel(d))
  const heldCard = (d: NewsletterSectionTypeDef): NlBlock => ({
    half: true, grow: 0, minH: (w) => HEAD + TAG_FS * 1.25 + 5 + tH(heldLine(d), HELD_FS, w - 2 * P, 1.35) + P,
    // a held card takes only its own height — it never absorbs the page's leftover room (the reviewer's "page of empty dashed
    // boxes"); that room goes to the section that has something to say, so the tag and the line sit under the label
    build: (x, y, w, h) => {
      const th = tH(heldLine(d), HELD_FS, w - 2 * P, 1.35), top = y + HEAD
      return [panel(d, x, y, w, h, "paper", { stroke: "muted", strokeWidth: 0.6, dash: "dashed" }), head(d, x, y, w),
        txt(`Held: ${nlLabel(d)}`, NEWSLETTER_COPY.held.tag, x + P, top, w - 2 * P, TAG_FS * 1.25, TAG_FS, { bold: true, caps: true, color: "muted" }),
        txt(`Held line: ${nlLabel(d)}`, heldLine(d), x + P, top + TAG_FS * 1.25 + 5, w - 2 * P, th, HELD_FS, { color: "muted", lineHeight: 1.35 })]
    },
  })
  const generic = heldCard
  const BUILD: Record<string, (d: NewsletterSectionTypeDef) => NlBlock> = {
    agent_intro: (d) => {
      const PH = 64, tw = (w: number) => w - 2 * P - PH - 16
      // sized for a bio of three lines beside the photograph — the height the opening note had, so the issue keeps its pages; a
      // longer bio is cut to the whole sentences its box holds (fieldShown), and the box grows with the page's leftover height
      return { half: false, grow: 1, minH: (w) => HEAD + Math.max(PH, SLOT * SLH * 3 + 18) + P,
        build: (x, y, w, h) => [panel(d, x, y, w, h), head(d, x, y, w), photo("Agent photo", x + P, y + HEAD, PH, PH, { mask: "circle" }),
          // ZT2: the agent's own bio (agents row; a held line from the name, brand and telephone when empty) in place of a line
          // asking the agent to type an opening note; the signature is the agent's name in the serif
          fld("Agent bio", "agent.bio", x + P + PH + 16, y + HEAD, tw(w), Math.max(SLOT * 1.4, h - HEAD - P - 18), SLOT, { lineHeight: SLH }), fld("Signature", "agent.name", x + P + PH + 16, y + h - P - 16, tw(w), 16, 12, { ...SERIF, color: "brand:primary" })] }
    },
    market_update: (d) => {
      const TILE_H = 92, GAP = 10
      return { half: false, grow: 0, minH: (w) => HEAD + 24 + tH(NEWSLETTER_COPY.snapshotSub, 9, w - 2 * P, 1.3) + 8 + TILE_H + 8 + 12 + P,
        build: (x, y, w, h) => {
          let cy = y + HEAD
          const out: L[] = [panel(d, x, y, w, h), head(d, x, y, w), fld("Area", "listing.city_state", x + P, cy, w - 2 * P, 22, 17, { prefix: "Around ", bold: true, color: "brand:primary" })]
          cy += 24
          const nh = tH(NEWSLETTER_COPY.snapshotSub, 9, w - 2 * P, 1.3)
          out.push(txt("Snapshot note", NEWSLETTER_COPY.snapshotSub, x + P, cy, w - 2 * P, nh, 9, { color: "muted", lineHeight: 1.3 }))
          cy += nh + 8
          const tw = (w - 2 * P - (NL_MARKET_TILES.length - 1) * GAP) / NL_MARKET_TILES.length
          NL_MARKET_TILES.forEach((f, i) => {
            const tx = x + P + i * (tw + GAP)
            out.push(shp(`Tile: ${DESIGN_FIELDS[f]}`, "rect", tx, cy, tw, TILE_H, "white", { radius: 6 }),
              fld(`Figure: ${DESIGN_FIELDS[f]}`, f, tx + 10, cy + 10, tw - 20, 24, 18, { bold: true, color: "brand:primary" }),
              txt(`Tile label: ${DESIGN_FIELDS[f]}`, DESIGN_FIELDS[f], tx + 10, cy + 40, tw - 20, TILE_H - 46, 8.5))
          })
          cy += TILE_H + 8
          out.push(fld("Market source", "market.source", x + P, cy, w - 2 * P, 12, 8, { color: "muted" }))
          return out
        } }
    },
    property_highlight: (d) => {
      const col = (w: number) => (w - 2 * P) * 0.48
      // ROUND 2 (ZT2): 110 pt of content height (was 132) — the feature fits on the front page beside the note and the market, so
      // the note no longer stretches over an empty band
      return { half: false, grow: 3, minH: () => HEAD + 110 + P,
        build: (x, y, w, h) => {
          const rx = x + P + col(w) + 16, rw = w - 2 * P - col(w) - 16, top = y + HEAD
          return [panel(d, x, y, w, h), head(d, x, y, w), photo("Featured photo", x + P, top, col(w), h - HEAD - P),
            fld("Featured address", "listing.address", rx, top, rw, 36, 15, { bold: true, color: "brand:primary" }), fld("Featured city", "listing.city_state", rx, top + 40, rw, 16, 10, { color: "muted" }),
            fld("Featured price", "listing.price", rx, top + 60, rw, 24, 18, { bold: true }), fld("Featured beds", "listing.beds", rx, top + 90, rw / 2, 16, 10.5), fld("Featured baths", "listing.baths", rx + rw / 2, top + 90, rw / 2, 16, 10.5),
            fld("Featured size", "listing.sqft", rx, top + 110, rw, 16, 10.5)]
        } }
    },
    // the issue's VERIFIED EVENT (its exact day, place and public source) or the held sentence ZN stored — drawn by the record
    local_event: (d) => ({ half: true, grow: 0, minH: () => HEAD + 70 + P,
      build: (x, y, w, h) => [panel(d, x, y, w, h), head(d, x, y, w), fld("Issue event", "issue.event", x + P, y + HEAD, w - 2 * P, h - HEAD - P, 10.5)] }),
    neighborhood_spotlight: (d) => heldCard(d),
    tips: (d) => {
      // ROUND 2 (ZT2): the explainer is the page's one section that always has words, so it takes the page's leftover room
      // (grow 1) and sets its cards in the grid (three across or two across) and at the size (10.5 up to 13 pt) that fills that
      // room most closely — the room becomes type, never a band between two rows of cards
      const BASE = 10.5, MAX = 13, CG = 14, RG = 12
      const cw = (w: number, cols: number) => (w - 2 * P - (cols - 1) * CG) / cols
      const rowsOf = (w: number, FS: number, cols: number) => {
        const rs: Array<{ items: typeof NEWSLETTER_COPY.tips; h: number }> = []
        for (let i = 0; i < NEWSLETTER_COPY.tips.length; i += cols) { const items = NEWSLETTER_COPY.tips.slice(i, i + cols); rs.push({ items, h: Math.max(...items.map((c) => FS * 1.75 + (Math.max(1, layoutText(c.title, FS * 1.15, cw(w, cols) - FS * 1.1).length) - 1) * FS * 1.15 * 1.25 + tH(c.text, FS * 0.9, cw(w, cols) - FS * 1.1, 1.35))) + 4 }) }
        return rs
      }
      const need = (w: number, FS: number, cols: number) => HEAD + rowsOf(w, FS, cols).reduce((a, r) => a + r.h + RG, -RG) + P
      return { half: false, grow: 1, minH: (w) => need(w, BASE, 3),
        build: (x, y, w, h) => {
          let best = { cols: 3, FS: BASE, spare: h - need(w, BASE, 3) }
          for (const cols of [3, 2]) for (let FS = BASE; FS <= MAX; FS += 0.5) {
            const spare = h - need(w, FS, cols)
            if (spare >= 0 && spare < best.spare) best = { cols, FS, spare }
          }
          const { cols, FS } = best, rs = rowsOf(w, FS, cols), gap = RG + best.spare / rs.length
          const out: L[] = [panel(d, x, y, w, h), head(d, x, y, w)]
          let cy = y + HEAD
          for (const r of rs) { r.items.forEach((c, i) => out.push(...card(c.title, c.text, x + P + i * (cw(w, cols) + CG), cy, cw(w, cols), r.h, FS))); cy += r.h + gap }
          return out
        } }
    },
    // the issue's VERIFIED LISTING (the author's own active listing, its current price and the brokerage's representation) or held
    new_listings: (d) => ({ half: false, grow: 0, minH: () => HEAD + 58 + P,
      build: (x, y, w, h) => [panel(d, x, y, w, h), head(d, x, y, w), fld("Issue listing", "issue.spotlight", x + P, y + HEAD, w - 2 * P, h - HEAD - P, 11)] }),
    cta: (d) => {
      const QS = 96, tw = (w: number) => w - 2 * P - QS - 24
      return { half: false, grow: 1, minH: (w) => HEAD + Math.max(tH(NEWSLETTER_COPY.cta, 15, tw(w), 1.3), QS + 18) + P,
        build: (x, y, w, h) => {
          // ROUND 2 (ZT2): given the back page's room, the offer is set in the serif at the size the room carries and the code grows,
          // each centered on the panel — never a line of bold words at the top of an empty field
          const big = h - HEAD - P > 200, qs = big ? 128 : QS, ww = w - 2 * P - qs - (big ? 40 : 24)
          // ROUND QZ (lane QU): with a back page's room, the offer is followed by what the review IS — three steps in a row along
          // the panel's foot (NEWSLETTER_COPY.ctaSteps) — so the panel carries the offer, the code and its meaning, never one
          // sentence in a field two-thirds of a page tall. The steps print only when the offer and the code still fit above them.
          const steps = NEWSLETTER_COPY.ctaSteps ?? [], SFS = 9.5, STF = 11, SG = 16
          const sw = (w - 2 * P - (steps.length - 1) * SG) / Math.max(1, steps.length)
          const stepTitleH = (c: { title: string }) => tH(c.title, STF, sw, 1.25)
          const stepH = steps.length ? Math.max(...steps.map((c) => stepTitleH(c) + 4 + tH(c.text, SFS, sw, 1.35))) : 0
          const withSteps = big && steps.length > 0 && h - HEAD - P - stepH - 28 >= qs + 18 + 24
          const room = h - HEAD - P - (withSteps ? stepH + 28 : 0)
          let fs = big ? 26 : 15
          const need = (f: number) => layoutText(NEWSLETTER_COPY.cta, f, ww, big ? "display" : null).length * f * (big ? 1.2 : 1.3)
          while (fs > 15 && need(fs) > room * 0.72) fs -= 1
          const ty = y + HEAD + Math.max(0, (room - need(fs)) / 2), qy = y + HEAD + Math.max(0, (room - qs - 18) / 2)
          const sy = y + h - P - stepH
          return [shp(`Panel: ${nlLabel(d)}`, "rect", x, y, w, h, "brand:primary", { radius: 10 }), head(d, x, y, w, "white"),
            ...(big ? [shp("Call to action rule", "rect", x + P, ty - 18, 40, 3, "brand:secondary")] : []),
            txt("Call to action text", NEWSLETTER_COPY.cta, x + P, ty, ww, Math.ceil(need(fs)) + 2, fs, big ? { ...SERIF, color: "white", lineHeight: 1.2 } : { bold: true, color: "white", lineHeight: 1.3 }),
            qr(x + w - P - qs, qy, qs), txt("QR caption", NEWSLETTER_COPY.ctaQr, x + w - P - qs - 20, qy + qs + 4, qs + 40, 14, 8.5, { align: "center", color: "white" }),
            ...(withSteps ? [shp("Review steps rule", "rect", x + P, sy - 16, w - 2 * P, 1, "white", { opacity: 0.45 }),
              ...steps.flatMap((c, i) => {
                const sx = x + P + i * (sw + SG), th = stepTitleH(c)
                return [txt(`Review step ${i + 1}`, c.title, sx, sy, sw, th, STF, { bold: true, color: "white", lineHeight: 1.25 }),
                  txt(`Review step ${i + 1} text`, c.text, sx, sy + th + 4, sw, tH(c.text, SFS, sw, 1.35), SFS, { color: "white", lineHeight: 1.35 })]
              })] : [])]
        } }
    },
  }
  // rows: a half section pairs with the next when that one is half too; a lone half takes the full width
  const blocks = newsletterSections().map((d) => { const b = (BUILD[d.key] ?? generic)(d); return { ...b, half: b.half && !NL_FULL_WIDTH.has(d.key) } })
  type Row = { items: NlBlock[]; width: number; minH: number; grow: number }
  const rows: Row[] = []
  for (let i = 0; i < blocks.length; i++) {
    const pair = blocks[i].half && blocks[i + 1]?.half
    const items = pair ? [blocks[i], blocks[i + 1]] : [blocks[i]]
    if (pair) i++
    const width = pair ? HALF : W
    rows.push({ items, width, minH: Math.max(...items.map((b) => b.minH(width))), grow: items.reduce((a, b) => a + b.grow, 0) })
  }
  // pages: fill each page in order; the closing agent block sits at the foot of the last page (the last row moves with it when
  // it does not fit beside)
  const startOf = (pi: number) => (pi === 0 ? START_FIRST : START_NEXT)
  const pages: Row[][] = [[]]
  let y = START_FIRST
  for (const r of rows) {
    if (y + r.minH > BOTTOM && pages[pages.length - 1].length) { pages.push([]); y = START_NEXT }
    pages[pages.length - 1].push(r); y += r.minH + G
  }
  const usedTo = (rs: Row[], pi: number) => startOf(pi) + rs.reduce((a, r) => a + r.minH + G, 0)
  if (usedTo(pages[pages.length - 1], pages.length - 1) + CLOSE_H > BOTTOM) {
    const last = pages[pages.length - 1]
    pages.push(last.length > 1 ? [last.pop()!] : [])
  }
  const secs = newsletterSections()
  return pages.map((rs, pi) => {
    const isLast = pi === pages.length - 1
    const limit = isLast ? BOTTOM - CLOSE_H - G : BOTTOM
    const slack = Math.max(0, limit + G - usedTo(rs, pi))
    const weight = rs.reduce((a, r) => a + r.grow, 0)
    const layers: L[] = pi === 0
      ? [shp("Masthead", "rect", 0, 0, z.width, 122, "brand:primary"), shp("Masthead rule", "rect", 0, 122, z.width, 4, "brand:accent"), shp("Logo plate", "rect", X - 8, 20, 126, 72, "white", { radius: 8 }), logo(X, 26, 110, 60),
          fld("Brand", "brand.display_name", 164, 20, z.width - 164 - X, 28, 22, { ...SERIF, color: "white" }), txt("Masthead line", NEWSLETTER_COPY.mastheadLine, 164, 50, 250, 16, 11, { color: "white" }),
          fld("Issue", "issue.label", 164, 68, z.width - 164 - X, 16, 10, { bold: true, color: "white" }),
          txt("In this issue", `${NEWSLETTER_COPY.contentsTitle}: ${secs.map(nlLabel).join(" · ")}`, 164, 88, z.width - 164 - X, 30, 8, { color: "white" })]
      : [shp("Top bar", "rect", 0, 0, z.width, 10, "brand:primary"), fld("Running head", "brand.display_name", X, 20, 300, 14, 9, { bold: true, color: "brand:primary" }),
          fld("Running issue", "issue.label", X + W - 300, 20, 300, 14, 9, { align: "right", color: "muted" })]
    let cy = startOf(pi)
    for (const r of rs) {
      const h = r.minH + (weight > 0 ? (slack * r.grow) / weight : slack / rs.length)
      r.items.forEach((b, i) => layers.push(...b.build(X + i * (r.width + G), cy, r.width, h)))
      cy += h + G
    }
    if (isLast) {
      const fy = BOTTOM - CLOSE_H
      layers.push(shp("Footer rule", "rule", X, fy, W, 0.8, "muted"), eyebrow("Your agent", X, fy + 10, 300, 9), ...contactBlock(X, fy + 28, 300, 11),
        fld("License", "agent.license", X, fy + 100, 300, 14, 9.5, { color: "muted" }), logo(X + W - 140, fy + 30, 140, 56),
        txt("Unsubscribe", NEWSLETTER_COPY.unsubscribe, X, fy + 124, W, 24, 8.5, { color: "muted", lineHeight: 1.3 }),
        fld("Mailing address", "brokerage.postal_address", X, fy + 150, W, 13, 8.5, { prefix: NEWSLETTER_COPY.postalPrefix, bold: true }),
        fld("Brokerage of record", "brokerage.name", X, fy + 165, W, 13, 8.5, { color: "muted" }))
    }
    layers.push(pImprint(t.artifactType, z, IMPRINT_FS))
    return page(pi === 0 ? "Front" : isLast ? "Back" : `Inside ${pi}`, layers)
  })
}

// ── THE HOME-DESCRIPTION BOOKLET (lane Y2's eight pages, re-cut by lane ZT2 in round Z). A story in chapters — the cover, how the
//    home lives, the facts and what has been done, the home in pictures, two viewing guides, the area, the reader's own notes —
//    each opened by the serif chapter numeral the tri-fold uses (the family's signature). Round 2 (integrator, 2026-12-13): the
//    updates page printed "Update — What and when, as the seller recorded it." three times (the words it asked the seller for); no
//    structured record of the seller's updates reaches the studio, so it is a HELD panel that says so to the reader, beside the
//    facts (printed once — the old separate facts page is gone). The two write-in pages ("Kitchen and dining ____") read as a form
//    the agent forgot to fill; they are VIEWING GUIDES now — what any buyer looks at in a room, claiming nothing about this home —
//    with ruled space for the reader's notes. Words: template-copy HOME_DESCRIPTION_COPY. ─────────────────────────────────────────
function homeDescriptionPages(t: DesignTemplate, z: DesignSize): DesignPage[] {
  const H = HOME_DESCRIPTION_COPY, M = 30, W = z.width - 2 * M, FOOT = z.height - z.safe - 6 * 1.3 * 4 - 14
  const im = () => pImprint(t.artifactType, z, 6)
  const opener = (n: number, label: string, title: string) => chapterHead(n, label, M, 30, W).gap(6).serif("Heading", title, 21)
  // a viewing guide: a ringed line icon, the thing to look at, one sentence, and ruled lines for the reader — the rows fill the page
  const guide = (items: readonly TemplateCard[], icons: readonly DesignIcon[], top: number): L[] => {
    const rowH = (FOOT - top) / items.length, RING = 26
    return items.flatMap((it, i) => {
      const y = top + i * rowH, tx = M + RING + 12, tw = W - RING - 12
      const [tl, tb] = fit(`Guide ${i + 1}: ${it.title}`, it.title, tx, y + 2, tw, 11, { bold: true, color: "brand:primary", lineHeight: 1.15 })
      const [bl, bb] = fit(`Guide ${i + 1} words`, it.text, tx, tb + 2, tw, 9, { color: "muted", lineHeight: 1.35 })
      const lines: L[] = []
      for (let ly = bb + 20, k = 1; ly < y + rowH - 8; ly += 20, k++) lines.push(shp(`Note line ${i + 1}.${k}`, "rule", tx, ly, tw, 0.6, "muted"))
      return [shp(`Guide ring ${i + 1}`, "ellipse", M, y, RING, RING, null, { stroke: "brand:accent", strokeWidth: 1.2 }), ico(icons[i], M + RING * 0.22, y + RING * 0.22, RING * 0.56, "brand:primary"), tl, bl, ...lines]
    })
  }
  const cover = (() => {
    const FY = 392, FH = 116
    return page("Cover", [photo("Cover photo", 0, 0, z.width, FY + 4), shp("Cover field", "rect", 0, FY, z.width, FH, "brand:primary"), shp("Cover rule", "rect", 0, FY, z.width, 4, "brand:accent"),
      eyebrow(H.coverEyebrow, M, FY + 20, W, 7.5, "white"),
      fld("Address", "listing.address", M, FY + 36, W, 30, 24, { ...SERIF, color: "white" }),
      fld("City", "listing.city_state", M, FY + 72, W, 16, 11, { color: "white" }),
      shp("Address rule", "rect", M, FY + 96, 40, 2, "brand:secondary"),
      logo(M, FY + FH + 16, 112, 34),
      txt("Presented by", H.presentedBy, M + W - 180, FY + FH + 14, 180, 11, 7.5, { bold: true, caps: true, tracking: TRACK, color: "muted", align: "right" }),
      fld("Agent name", "agent.name", M + W - 180, FY + FH + 26, 180, 18, 14, { ...SERIF, color: "brand:primary", align: "right" }),
      im()])
  })()
  const rooms = (() => {
    const c = opener(1, H.rooms.label, H.rooms.title)
    // ROUND 2 review: the description is set at a reading size (12 pt, 1.55) under a taller photograph, so a remark of ordinary
    // length fills the page instead of leaving its lower third white; a longer one is cut to the whole sentences that fit
    const py = c.y + 14, ph = 196
    return page("The rooms", [...c.layers, photo("Room photo", M, py, W, ph, { mask: "rounded", maskRadius: 6 }),
      fld("Description", "listing.description", M, py + ph + 16, W, FOOT - (py + ph + 16), 12, { lineHeight: 1.55 }), im()])
  })()
  const facts = (() => {
    const c = opener(2, H.facts.label, H.facts.title)
    const gy = c.y + 16, CW = (W - 16) / 2, CH = 52
    const keys: DesignFieldKey[] = ["listing.price", "listing.beds", "listing.baths", "listing.sqft"]
    const grid = keys.flatMap((f, i) => {
      const x = M + (i % 2) * (CW + 16), y = gy + Math.floor(i / 2) * (CH + 8)
      return [shp(`Fact rule ${i + 1}`, "rect", x, y, CW, 0.8, "brand:primary"),
        txt(`Fact label ${i + 1}`, H.facts.cells[i], x, y + 8, CW, 10, 7, { bold: true, caps: true, tracking: TRACK, color: "muted" }),
        fld(`Fact ${i + 1}`, f, x, y + 21, CW, 26, 20, { ...SERIF, color: "brand:primary" })]
    })
    const uy = gy + 2 * (CH + 8) + 10, lh = tHeight(H.updates.line, 9.5, W - 44, 1.4) + 4, UH = 22 + 26 + lh + 18
    const held: L[] = [shp("Updates panel", "rect", M, uy, W, UH, "brand:primary", { radius: 10, opacity: 0.07 }), shp("Updates bar", "rect", M + 16, uy + 18, 3, UH - 36, "brand:accent"),
      txt("Updates label", H.updates.label, M + 30, uy + 16, W - 44, 10, 7.5, { bold: true, caps: true, tracking: TRACK, color: "brand:primary" }),
      txt("Updates title", H.updates.title, M + 30, uy + 30, W - 44, 22, 16, { ...SERIF, color: "brand:primary" }),
      txt("Updates held line", H.updates.line, M + 30, uy + 56, W - 44, lh, 9.5, { color: "muted", lineHeight: 1.4 })]
    const py = uy + UH + 14
    return page("The facts", [...c.layers, ...grid, ...held, photo("Feature photo", M, py, W, FOOT - py, { mask: "rounded", maskRadius: 6 }), im()])
  })()
  const pictures = (() => {
    const c = opener(3, H.pictures.label, H.pictures.title)
    const top = c.y + 14, big = (FOOT - top) * 0.58, sw = (W - 10) / 2
    return page("In pictures", [...c.layers, photo("Picture 1", M, top, W, big, { mask: "rounded", maskRadius: 6 }),
      photo("Picture 2", M, top + big + 10, sw, FOOT - top - big - 10, { mask: "rounded", maskRadius: 6 }), photo("Picture 3", M + sw + 10, top + big + 10, sw, FOOT - top - big - 10, { mask: "rounded", maskRadius: 6 }), im()])
  })()
  const guidePage = (n: number, name: string, g: { label: string; title: string; intro: string }, items: readonly TemplateCard[], icons: readonly DesignIcon[]) => {
    const c = opener(n, g.label, g.title).gap(6).text("Intro", g.intro, 10, { color: "muted", lineHeight: 1.35 })
    return page(name, [...c.layers, ...guide(items, icons, c.y + 18), im()])
  }
  const area = (() => {
    const c = opener(6, H.area.label, H.area.title)
    // the QR card sits on the foot line, the sentence above it, and the photograph takes the height left between them
    const QS = 78, cy = FOOT - QS - 24, py = c.y + 14, bh = tHeight(H.area.text, 11, W, 1.5) + 3, ph = cy - 18 - bh - 14 - py
    const [bl] = fit("Body", H.area.text, M, py + ph + 14, W, 11, { lineHeight: 1.5 })
    return page("The area", [...c.layers, photo("Neighborhood photo", M, py, W, ph, { mask: "rounded", maskRadius: 6 }), bl,
      shp("QR card", "rect", M, cy, W, QS + 24, "brand:primary", { radius: 10, opacity: 0.07 }), qr(M + 12, cy + 12, QS),
      txt("QR caption", H.area.qr, M + QS + 28, cy + 12 + QS / 2 - 16, W - QS - 44, 32, 12, { ...SERIF, color: "brand:primary", lineHeight: 1.2 }), im()])
  })()
  const notes = (() => {
    const c = opener(7, H.notes.label, H.notes.title)
    const contact = contactRows(M, 0, W, 9)
    const ch = contact.bottom, cy = FOOT - ch
    const top = c.y + 16, step = (cy - 16 - top) / H.notes.prompts.length
    const rows = H.notes.prompts.flatMap((label, i) => {
      const y = top + i * step, out: L[] = [txt(`Question: ${label}`, label, M, y, W, 15, 11, { bold: true, color: "brand:primary" })]
      for (let ly = y + 36, k = 1; ly < y + step - 6; ly += 22, k++) out.push(shp(`Note line ${i + 1}.${k}`, "rule", M, ly, W, 0.6, "muted"))
      return out
    })
    return page("Notes", [...c.layers, ...rows, shp("Contact rule", "rect", M, cy - 10, W, 0.8, "brand:primary"), ...contactRows(M, cy, W, 9).layers, im()])
  })()
  return [cover, rooms, facts, pictures,
    guidePage(4, "Inside", H.inside, H.insideGuide, ["home", "key", "star", "box"]),
    guidePage(5, "Outside", H.outside, H.outsideGuide, ["pin", "sparkle", "box", "tools"]), area, notes]
}

// ── THE SELLER DISCOVERY QUESTIONNAIRE (lane Y2; re-cut by lane ZT2, round 2). Four questions sat at the top of each page over half
//    a page of white, and the cover printed "Prepared for:" above the AGENT's own name. Now each page opens with its chapter
//    numeral and a progress strip (01 of 06 … the meeting's order — the family's signature), each question is numbered and its
//    write-in lines fill the page to the foot, and the cover says who prepared it (the agent) and gives the seller a line for their
//    own name. Words: template-copy SELLER_DISCOVERY_COPY; the questions are lane Y2's. ───────────────────────────────────────────
const DISCOVERY_PAGES: ReadonlyArray<{ name: string; label: string; title: string; note?: string; noteFirst?: boolean; qs: readonly string[] }> = [
  { name: "Your goals", label: "Your goals", title: "What a good sale looks like to you", qs: ["What would make this sale a success for you?", "When would you ideally like to move?", "Have you found your next home?", "What concerns you most about selling?"] },
  { name: "Your home", label: "Your home", title: "What you know about the home", qs: ["What do you love most about the home?", "What has been updated, and roughly when?", "Is there anything a buyer should know?", "Pets, access or association rules to plan around?"] },
  { name: "Systems", label: "Systems and condition", title: "How the systems are holding up", note: "This does not replace the disclosures your state requires.", qs: ["Roof: about what year, and is there a receipt?", "Heating and air, water heater: about what year?", "Known repairs, leaks or past water damage?", "Permits for past work?"] },
  { name: "Ownership", label: "Ownership and association", title: "Who owns it, and the rules around it", qs: ["Everyone named on the deed", "Association name, contact and approval rules", "Leases, liens or equipment contracts (such as solar)", "Flood zone and insurance claims, if you know them"] },
  { name: "Money", label: "Your financial picture", title: "What the sale needs to do", note: "Estimates only. Please do not write account numbers here.", noteFirst: true, qs: ["Lender for each loan on the home", "What do you need the sale to cover?", "Credits or repairs you would consider offering", "Your timing for the move"] },
  { name: "Stays and marketing", label: "What stays, and how it is shown", title: "What stays, and what the photos show", qs: ["Appliances and fixtures that stay", "Items you plan to take with you", "Rooms or items to keep out of photos", "Open houses: yes, no or ask me first"] },
]
function discoveryPages(t: DesignTemplate, z: DesignSize): DesignPage[] {
  const C = SELLER_DISCOVERY_COPY, M = 48, W = z.width - 2 * M, FOOT = z.height - z.safe - 6.5 * 1.3 * 4 - 40, N = DISCOVERY_PAGES.length
  const im = () => pImprint(t.artifactType, z)
  // the progress strip: one segment per chapter, the current one in the brand color, the ones before it in its tint
  const strip = (cur: number, y: number): L[] => {
    const seg = (W - (N - 1) * 6) / N
    return [...DISCOVERY_PAGES.map((_, i) => shp(`Progress ${i + 1}`, "rect", M + i * (seg + 6), y, seg, 4, i === cur ? "brand:primary" : i < cur ? "brand:secondary" : "muted", { radius: 2, opacity: i === cur ? 1 : i < cur ? 0.8 : 0.25 })),
      txt("Progress count", `${String(cur + 1).padStart(2, "0")} ${C.of} ${String(N).padStart(2, "0")}`, M + W - 120, y + 10, 120, 12, 8.5, { bold: true, color: "muted", align: "right" })]
  }
  const cover = page("Cover", [shp("Band", "band", 0, 0, z.width, 240, "brand:primary", { flip: true }), logo(M, 40, 150, 60),
    ...column(M, 286, W).serif("Title", C.title, 36).gap(14).rule(48).gap(14).text("Intro", C.intro, 13, { color: "muted", lineHeight: 1.4 }).layers,
    txt("Your name label", C.yourName, M, 470, 260, 12, 8.5, { bold: true, caps: true, tracking: TRACK, color: "muted" }), shp("Your name line", "rule", M, 512, 260, 0.8, "muted"),
    txt("Prepared by", C.preparedBy, M + 300, 470, W - 300, 12, 8.5, { bold: true, caps: true, tracking: TRACK, color: "muted" }),
    fld("Agent", "agent.name", M + 300, 486, W - 300, 22, 16, { ...SERIF, color: "brand:primary" }), fld("Agent brand", "brand.display_name", M + 300, 510, W - 300, 14, 9.5, { color: "muted" }),
    shp("Online card", "rect", M, 560, W, 120, "brand:primary", { radius: 12, opacity: 0.07 }),
    txt("QR caption", C.online, M + 24, 600, W - 180, 44, 13, { color: "brand:primary", lineHeight: 1.35 }), qr(M + W - 124, 566, 108), im()])
  const pages = DISCOVERY_PAGES.map((pg, pi) => {
    const c = column(M, 40, W)
    c.push(...strip(pi, 40)).gap(30)
    const head = chapterHead(pi + 1, pg.label, M, c.y, W).gap(4).serif("Heading", pg.title, 26)
    let top = head.y + 10
    const out: L[] = [...c.layers, ...head.layers]
    if (pg.note && pg.noteFirst) { const [nl, nb] = fit("Note", pg.note, M, top, W, 10.5, { color: "brand:primary", bold: true }); out.push(nl); top = nb + 6 }
    const bottom = pg.note && !pg.noteFirst ? FOOT - 22 : FOOT
    const step = (bottom - top - 8) / pg.qs.length
    pg.qs.forEach((q, i) => {
      const y = top + 8 + i * step
      out.push(txt(`Number: ${q}`, `${pi + 1}.${i + 1}`, M, y - 1, 30, 16, 13, { ...SERIF, color: "brand:primary" }),
        txt(`Question: ${q}`, q, M + 34, y, W - 34, 16, 12.5, { bold: true, color: "brand:primary" }))
      for (let ly = y + 44, k = 1; ly < y + step - 10; ly += 28, k++) out.push(shp(`Line ${k}: ${q}`, "rule", M + 34, ly, W - 34, 0.8, "muted"))
    })
    if (pg.note && !pg.noteFirst) out.push(txt("Note", pg.note, M, FOOT - 14, W, 14, 9.5, { color: "muted" }))
    out.push(im())
    return page(pg.name, out)
  })
  return [cover, ...pages]
}

/** The welcome note's letter (lane Y2's words; ZT2 round 2 lifted it out so the signature can follow the letter's own last line). */
const WELCOME_LETTER = "Thank you for asking me to help you plan the sale of your home. Selling a home is a personal decision, and this plan starts from what you have told me so far.\n\nInside you will find your seller prep booklet, a short questionnaire about the home and your goals, a description of the home for you to check and a guide to preparing it for photos. Read them when it suits you, and answer the questions only as far as you are comfortable.\n\nWhen we meet, we will go through your timing, the home itself, how buyers will find it and what selling could mean for you financially. Nothing is decided until you decide it.\n\nWith thanks,"

const TEMPLATE_DEFS: Array<Omit<DesignTemplate, "build" | "origin" | "author"> & { author?: typeof DESIGN_TEMPLATE_AUTHOR_Y2 | typeof DESIGN_TEMPLATE_AUTHOR_ZT; pages: (t: DesignTemplate, z: DesignSize) => DesignPage[] }> = [
  { id: "fp-flyer-feature", artifactType: "flyer", label: "Feature flyer", description: "Signature Listing family. A full-bleed photograph under a brand scrim with the address and price set in the editorial serif, the beds, baths and size as a serif strip, the listing's own description, your contact lines and a QR.", size: "letter", author: DESIGN_TEMPLATE_AUTHOR_ZT,
    pages: (t, z) => signatureFlyer(t, z) },
  { id: "fp-newsletter-two-column", artifactType: "newsletter", label: "Two-column newsletter", description: "A masthead band with your brand in the serif, the market reading's four figures with its source line (blank, with the reason, when there is no reading), your own bio, a feature photo, and a back page with your contact block and a QR to subscribe.", size: "letter",
    pages: (t, z) => [
      page("Front", [
        // ZT2 round 2: the logo sits on a white plate — set straight on the brand field a dark mark vanished
        shp("Masthead", "rect", 0, 0, 612, 120, "brand:primary"), shp("Logo plate", "rect", 28, 22, 126, 76, "white", { radius: 8 }), logo(36, 28, 110, 64),
        fld("Brand name", "brand.display_name", 170, 32, 400, 32, 26, { ...SERIF, color: "white" }),
        txt("Issue", "Local notes · this month", 170, 70, 400, 20, 12, { color: "white" }),
        eyebrow("This month", 36, 146, 260, 10), txt("Lead story", "Your market, and a word from your agent", 36, 164, 540, 34, 26, { ...SERIF, color: "brand:primary" }),
        // ZT2: the two columns used to print instructions to the agent ("Start with the one number…", "Add a second note…"). They
        // now carry the SOURCED market reading (blank, with the source line saying why, when there is none) and the agent's own bio
        // (a held line from the agent's name, brand and telephone when the agents row has none) — nothing for the agent to overwrite.
        // ZT2 round 2: the two columns stopped two-thirds down the page. The figures now stand in a tinted column that runs to the
        // foot (the reading's four figures in the serif, its source line under them), and the bio and the photograph share the other
        eyebrow("The numbers", 36, 212, 258, 9),
        shp("Figures panel", "rect", 36, 230, 258, 470, "brand:primary", { radius: 10, opacity: 0.06 }),
        ...(["market.median_asking_price", "market.active_listings", "market.new_listings_30d", "market.avg_days_on_market"] as const).flatMap((f, i) => [
          ...(i ? [shp(`Figure rule ${i + 1}`, "rect", 52, 246 + i * 98 - 10, 226, 0.6, "muted", { opacity: 0.6 })] : []),
          fld(`Figure ${i + 1}`, f, 52, 250 + i * 98, 226, 40, 32, { ...SERIF, color: "brand:primary" }),
          txt(`Figure ${i + 1} label`, DESIGN_FIELDS[f], 52, 294 + i * 98, 226, 28, 9.5, { color: "muted", lineHeight: 1.3 }),
        ]),
        fld("Market source", "market.source", 52, 642, 226, 50, 8.5, { color: "muted", lineHeight: 1.35 }),
        eyebrow("From your agent", 318, 212, 258, 9),
        fld("Agent bio", "agent.bio", 318, 232, 258, 176, 11, { lineHeight: 1.45 }),
        fld("Signature", "agent.name", 318, 412, 258, 22, 15, { ...SERIF, color: "brand:primary" }),
        photo("Feature photo", 318, 446, 258, 254, { mask: "rounded", maskRadius: 8 }),
        pImprint(t.artifactType, z),
      ]),
      // the back: the invitation, your card beside the code on a tinted plate, and the brokerage's mailing address and the way to
      // stop the notes — the two lines a mailed or emailed newsletter owes its reader
      page("Back", [
        shp("Top band", "band", 0, 0, 612, 140, "brand:primary", { flip: true }),
        ...column(36, 170, 540).label("Stay in touch", 10).gap(10).serif("Heading", "Questions about your home's value or a move?", 30).layers,
        ...contactRows(36, 290, 300, 14).layers,
        shp("Code plate", "rect", 380, 282, 196, 214, "brand:primary", { radius: 12, opacity: 0.07 }), qr(418, 300, 120),
        txt("QR caption", "Scan to get next month's notes", 392, 432, 172, 36, 11, { ...SERIF, align: "center", color: "brand:primary", lineHeight: 1.25 }),
        shp("Footer rule", "rule", 36, 540, 540, 0.8, "muted"), logo(36, 556, 140, 52),
        fld("Brokerage of record", "brokerage.name", 196, 560, 380, 16, 10, { bold: true, color: "brand:primary" }),
        fld("Mailing address", "brokerage.postal_address", 196, 578, 380, 16, 9.5, { prefix: NEWSLETTER_COPY.postalPrefix, color: "muted" }),
        txt("Unsubscribe", NEWSLETTER_COPY.unsubscribe, 196, 598, 380, 40, 9, { color: "muted", lineHeight: 1.35 }),
        pImprint(t.artifactType, z),
      ]),
    ] },
  { id: "fp-social-square-listing", artifactType: "social_post", label: "Square listing carousel", description: "Signature Listing family. Three square slides: the cover (the photograph under a brand scrim, the address and price in the serif), the home (a room photo and the listing's own description) and the visit (your card, your contact lines and the call to action).", size: "square_1080", author: DESIGN_TEMPLATE_AUTHOR_ZT,
    pages: (t) => signatureCarousel(t) },
  { id: "fp-story-cover-arch", artifactType: "story_cover", label: "Story cover with photo scrim", description: "Signature Listing family. A tall photograph under a brand scrim, a short serif title, the address from the listing and your name, with the bottom of the frame left clear for the app's controls — sized for stories and reel covers.", size: "story_1080x1920", author: DESIGN_TEMPLATE_AUTHOR_ZT,
    pages: (t) => signatureStory(t) },
  { id: "fp-brochure-trifold-listing", artifactType: "brochure", label: "Tri-fold listing brochure", description: "A letter roll-fold on the printer's real sheet (3.625 in tuck panel, mirrored sides) told as five numbered chapters. Outside: a photographic cover under the brand scrim with the address and the one printing of the price in the serif, a flap on the brand field with the facts set large, and a back panel that invites you to see it in person — contact, a QR and the imprint, evenly spaced. Inside: the home in its own words, room by room in photographs, and why this neighbourhood.", size: "trifold_letter", author: DESIGN_TEMPLATE_AUTHOR_ZT,
    pages: (t) => listingTrifoldPages(t) },
  { id: "fp-deck-clean", artifactType: "slide_deck", label: "Editorial slide deck", description: "Presentation family. A title slide on the brand field with a turned spine label beside the photograph, an agenda opened by large serif numerals, one idea a slide, and a close with your contact lines and a QR on a white card.", size: "slide_16x9", author: DESIGN_TEMPLATE_AUTHOR_ZT,
    pages: (t) => presentationDeck(t) },
  { id: "fp-book-booklet", artifactType: "book", label: "Booklet", description: "Guide Library family. A 5.5×8.5 in booklet: an arch-framed cover photograph under a keyline, a chapter opener with a serif numeral and a pull line, two more chapters with a notes panel, and a back page with your contact lines and a QR.", size: "half_letter", author: DESIGN_TEMPLATE_AUTHOR_ZT,
    pages: (t, z) => guideBooklet(t, z) },
  { id: "fp-postcard-neighbor", artifactType: "postcard", label: "Neighbor postcard", description: "Neighbor Mail family. Front: an editorial masthead with your brand, one serif headline and your name beside a street photo. Back: a salutation, your own bio, a no-obligation offer, your signature, your contact lines, a QR and a clear mailing panel.", size: "postcard_6x9", author: DESIGN_TEMPLATE_AUTHOR_ZT,
    pages: (t) => mailNeighbor(t) },
  { id: "fp-property-sheet", artifactType: "property_sheet", label: "Property fact sheet", description: "Signature Listing family. The photograph under a brand scrim with the address in the serif, the price and facts on one ruled line, the listing's own description with two detail photos, your logo, contact lines and a QR.", size: "letter", author: DESIGN_TEMPLATE_AUTHOR_ZT,
    pages: (t, z) => signatureSheet(t, z) },
  { id: "fp-thumb-bold", artifactType: "thumbnail", label: "Bold video thumbnail", description: "Signature Listing family. A large serif title and the area from the listing on a brand scrim drawn across the photograph — legible at the size a video list shows it.", size: "thumb_1280x720", author: DESIGN_TEMPLATE_AUTHOR_ZT,
    pages: (t) => signatureThumb(t) },
  { id: "fp-lead-magnet-guide", artifactType: "lead_magnet", label: "Checklist guide", description: "Guide Library family. An arch-framed cover photograph beside the title with what is inside and who it is from, a five-step checklist with boxes to tick, and a next-step page with your card, contact lines and a QR.", size: "letter", author: DESIGN_TEMPLATE_AUTHOR_ZT,
    pages: (t, z) => guideMagnet(t, z) },
  { id: "fp-open-house-sign", artifactType: "open_house_sign", label: "Open-house sign", description: "Street Signage family. An 18×24 in sign: OPEN HOUSE in the serif at street scale on the brand field with your logo on a white plate, the open-house date from the listing (an invitation when none is set), the address and your name — readable from the curb.", size: "sign_18x24", author: DESIGN_TEMPLATE_AUTHOR_ZT,
    pages: (t) => signageOpenHouse(t) },
  { id: "fp-cma-slides", artifactType: "cma_slides", label: "Market analysis slides", description: "Market Pulse family. A title slide, a recent-sales list read from the analysis's sourced sales — exactly as many rows as there are sales, each with its date, price and source, and a strip that places each sale on one price line; when none is on file it sets a designed held panel in their place, never empty rows — and how to read it on the family's module grid. The CMA disclaimer rides the imprint of every slide.", size: "slide_16x9", author: DESIGN_TEMPLATE_AUTHOR_ZT,
    pages: (t) => marketSlides(t) },
  { id: "fp-buyer-consult", artifactType: "buyer_presentation", label: "Buyer consultation slides", description: "Presentation family. Welcome with your card, how the search works opened by large serif numerals, and what to have ready — buyer content only, no seller pricing.", size: "slide_16x9", author: DESIGN_TEMPLATE_AUTHOR_ZT,
    pages: (t) => presentationBuyer(t) },
  { id: "fp-infographic-glance", artifactType: "infographic", label: "At-a-glance infographic", description: "Market Pulse family. Four figures bound to the market reading (active and new listings, median asking price, days on market) on a Swiss module grid, the first inverted on the brand field, and the source line of the reading — a figure with no source stays blank.", size: "portrait_1080x1350", author: DESIGN_TEMPLATE_AUTHOR_ZT,
    pages: (t) => marketInfographic(t) },
  { id: "fp-email-header", artifactType: "email_header", label: "Email header", description: "Market Pulse family. Your logo on a white plate, the section line and your brand name in the serif on the brand field for the top of an email; the imprint sits beneath a hairline.", size: "email_header_600x200", author: DESIGN_TEMPLATE_AUTHOR_ZT,
    pages: (t) => marketEmailHeader(t) },
  // ── THE SELLER BOX KIT (OC-30) — seven pieces, each with a QR to the seller's digital kit ────────────────────────────────
  // Round QZ (lane QT): the box's first piece is the SELLER's prep booklet, not the agent's presentation (the tombstone at
  // RETIRED_DESIGN_ARTIFACT_TYPES). The chapters are the presentation's explanatory sections (template-copy
  // PRESENTATION_SECTION_KEYS — the same headings the box's printed booklet sets), two to a page; no "meet your agent" page, no
  // page filled in together at the meeting, and no figure of the seller's anywhere.
  { id: "fp-box-seller-prep-booklet", artifactType: "seller_prep_booklet", label: "Seller prep booklet", description: "The seller's own guide for the box: a cover that says who prepared it, contents, how a sale runs from today to the closing table, seventeen chapters on pricing, preparation, marketing, showings, offers and closing set two to a page, a prep checklist, what to bring to our meeting, and a resources page with the QR to the digital kit. No price, estimate or figure of the seller's is printed.", size: "letter", author: DESIGN_TEMPLATE_AUTHOR_Y2,
    pages: (t, z) => {
      const im = () => pImprint(t.artifactType, z)
      const sections = PRESENTATION_SECTION_KEYS.map((k) => copyOf(k))
      return [
        page("Cover", [shp("Cover field", "rect", 0, 0, 612, 420, "brand:primary"),
          shp("Cover ring", "ellipse", 352, -150, 470, 470, null, { stroke: "brand:secondary", strokeWidth: 1.2 }), shp("Cover ring inner", "ellipse", 432, -70, 310, 310, null, { stroke: "brand:secondary", strokeWidth: 0.8, opacity: 0.6 }),
          eyebrow("Seller prep", 36, 74, 300, 10, "brand:secondary"),
          txt("Title", "Getting your home ready to sell", 36, 96, 330, 150, 40, { ...SERIF, color: "white", lineHeight: 1.05 }),
          shp("Title rule", "rect", 36, 248, 48, 3, "brand:secondary"),
          txt("Subtitle", "How a home is prepared, priced, marketed and sold, and what to bring to our meeting.", 36, 264, 290, 66, 14, { color: "white", lineHeight: 1.35 }),
          shp("Photo ring", "ellipse", 338, 297, 246, 246, "white"), photo("Home photo", 346, 305, 230, 230, { mask: "circle" }),
          txt("Prepared by", "Prepared by", 36, 452, 260, 12, 8, { bold: true, caps: true, tracking: TRACK, color: "muted" }),
          fld("Agent", "agent.name", 36, 468, 280, 32, 26, { ...SERIF, color: "brand:primary" }),
          fld("License", "agent.license", 36, 506, 280, 15, 10.5, { color: "muted" }), fld("Brokerage", "brokerage.name", 36, 524, 280, 15, 10.5, { color: "muted" }),
          shp("Logo rule", "rule", 36, 588, 540, 0.8, "muted"), logo(36, 606, 160, 60), im()]),
        contentsPage(t, z, sections, ["Your prep checklist", "What to bring to our meeting", "Your resources"]),
        (() => {
          const steps: Array<[DesignIcon, string, string]> = [["home", "Understand the home", "Its story, its updates, what a buyer will ask."], ["tag", "Price it with evidence", "Recent nearby sales and today's competition."], ["camera", "Prepare and present", "Repairs, staging and photography."], ["calendar", "Market and show", "Launch, showings and feedback."], ["key", "Negotiate and close", "Offers, inspections and the hand-over."]]
          const TOP = 150, S = 56, FOOT = z.height - z.safe - 6.5 * 1.3 * 4 - 24, ROW = (FOOT - TOP - S * 1.7) / (steps.length - 1)
          return page("Process", [shp("Top bar", "rect", 0, 0, 612, 12, "brand:primary"), eyebrow("How it works", 36, 48, 300, 10),
            txt("Heading", "From today to the closing table", 36, 66, 540, 44, 30, { ...SERIF, color: "brand:primary" }), shp("Heading rule", "rect", 36, 114, 48, 3, "brand:accent"),
            ...steps.slice(0, -1).map((_, i) => shp(`Timeline ${i + 1}`, "rect", 36 + S / 2 - 0.75, TOP + i * ROW + S + 6, 1.5, ROW - S - 12, "brand:accent")),
            ...steps.flatMap(([icon, title, body], i) => {
              const top = TOP + i * ROW
              return [...iconRows([[icon, title, body]], 36, top, 470, S * 1.7, S),
                txt(`Step number ${i + 1}`, String(i + 1).padStart(2, "0"), 506, top, 70, 40, 32, { ...SERIF, color: "brand:primary", align: "right", opacity: 0.35 })]
            }), im()])
        })(),
        ...teachPages(t, z, sections),
        prepChecklistPage(t, z),
        // What to bring: the papers a buyer, a lender or a title company will ask for — the box's own list is built from what is
        // still missing for THIS seller (box-kit-pieces); the gallery's is the general list, with lines for the seller's questions
        page("What to bring", [shp("Top bar", "rect", 0, 0, 612, 12, "brand:primary"), eyebrow("Before we meet", 36, 44, 300, 10),
          txt("Heading", "What to bring to our meeting", 36, 62, 540, 40, 28, { ...SERIF, color: "brand:primary" }), shp("Heading rule", "rect", 36, 108, 48, 3, "brand:accent"),
          txt("Subheading", "Gathering these now saves days once a buyer is found. Bring what you have; we will find the rest together.", 36, 122, 540, 36, 12.5, { color: "muted", lineHeight: 1.4 }),
          ...SELLER_PREP_BRING.flatMap((x, i) => { const col = i % 2, row = Math.floor(i / 2), x0 = 36 + col * 280, y0 = 178 + row * 78
            return [shp(`Box ${i + 1}`, "rect", x0, y0 + 2, 15, 15, null, { stroke: "brand:primary", strokeWidth: 1.2 }), txt(`Item ${i + 1}`, x.title, x0 + 26, y0, 234, 20, 13.5, { bold: true, color: "brand:primary" }), txt(`Why ${i + 1}`, x.text, x0 + 26, y0 + 21, 234, 46, 11.5, { color: "ink", lineHeight: 1.38 })] }),
          shp("Questions field", "rect", 36, 178 + Math.ceil(SELLER_PREP_BRING.length / 2) * 78 + 8, 540, 34, "brand:primary"),
          txt("Questions label", "Questions you want answered", 54, 178 + Math.ceil(SELLER_PREP_BRING.length / 2) * 78 + 17, 500, 18, 13, { ...SERIF, color: "white" }),
          ...[0, 1, 2, 3, 4].map((k) => shp(`Question line ${k + 1}`, "rule", 36, 178 + Math.ceil(SELLER_PREP_BRING.length / 2) * 78 + 72 + k * 30, 540, 0.7, "muted")), im()]),
        page("Your resources", [shp("Close field", "rect", 0, 0, 612, 420, "brand:primary"), shp("Close rule", "rect", 0, 420, 612, 4, "brand:accent"),
          ...column(48, 120, 330).label("Your resources", 9, "brand:secondary").gap(12).serif("Heading", "Your prep guide online", 40, { color: "white" }).gap(16).text("Body", "Scan the code to open this booklet online, the short videos with their words, and the questions to answer before we meet.", 14, { color: "white", lineHeight: 1.45 }).layers,
          shp("Code plate", "rect", 404, 120, 160, 160, "white", { radius: 12 }), qr(416, 132, 136),
          ...contactRows(48, 470, 330, 13).layers, logo(404, 478, 160, 60), im()]),
      ]
    } },
  { id: "fp-box-seller-discovery", artifactType: "seller_discovery", label: "Seller discovery", description: "A cover that says who prepared it, with a line for the seller's name and a QR to answer online, and six chapters of numbered questions with write-in lines that fill each page (goals, the home, systems, ownership, money, what stays and marketing), each opened by its numeral and a progress strip, so the meeting starts from the seller's own answers.", size: "letter", author: DESIGN_TEMPLATE_AUTHOR_Y2,
    pages: (t, z) => discoveryPages(t, z) },
  { id: "fp-box-lid", artifactType: "vip_pre_listing_experience_lid", label: "Pre-listing box lid", description: "The box lid: your logo, a large title, who it is prepared for, the address and a QR to the digital kit.", size: "box_lid_12x9",
    // ZT2 round 2: the lid was a title and "Prepared for:" in plain type over white. It is the box's cover now — the brand field
    // across the lid with the promise in the serif, the home's address as the dedication, and a white plate for the logo and code
    pages: (t, z) => [page("Lid", [shp("Lid field", "rect", 0, 0, 864, 648, "brand:primary"),
      shp("Corner", "ellipse", 560, 430, 420, 420, null, { stroke: "brand:secondary", strokeWidth: 1.2, opacity: 0.5 }), shp("Corner inner", "ellipse", 640, 510, 260, 260, null, { stroke: "brand:secondary", strokeWidth: 0.8, opacity: 0.35 }),
      ...column(64, 92, 470).label("Your pre-listing experience", 13, "brand:secondary").gap(18).serif("Title", "Your home. Your next chapter.", 58, { color: "white", lineHeight: 1.05 }).gap(24).rule(64, "brand:accent", 3).layers,
      txt("Prepared for", "Prepared for", 64, 386, 470, 16, 11, { bold: true, caps: true, tracking: TRACK, color: "brand:secondary" }),
      fld("Address", "listing.address", 64, 406, 470, 40, 30, { ...SERIF, color: "white" }), fld("City", "listing.city_state", 64, 448, 470, 20, 14, { color: "white" }),
      shp("Plate", "rect", 596, 64, 212, 452, "white", { radius: 14 }), logo(620, 92, 164, 70), shp("Plate rule", "rule", 620, 190, 164, 0.8, "muted"),
      qr(640, 214, 124), txt("QR caption", "Scan to open your plan online", 616, 346, 172, 30, 11, { align: "center", color: "muted", lineHeight: 1.3 }),
      fld("Agent", "agent.name", 616, 416, 172, 24, 17, { ...SERIF, color: "brand:primary", align: "center" }), fld("Agent brand", "brand.display_name", 616, 444, 172, 30, 10, { color: "muted", align: "center" }),
      imprint(t.artifactType, 64, 556, 500, 60, 9, "white")])] },
  { id: "fp-box-home-description", artifactType: "home_description_brochure", label: "Home description brochure", description: "An eight-page booklet that tells the home's story in numbered chapters: a cover photograph over the brand field with the address in the serif, how the home lives (the listing's own description), the facts from the listing beside a held panel for the seller's recorded updates, the home in pictures, two viewing guides with room for notes, the area with a QR, and the reader's walk-through notes with your contact lines.", size: "half_letter", author: DESIGN_TEMPLATE_AUTHOR_Y2,
    pages: (t, z) => homeDescriptionPages(t, z) },
  { id: "fp-box-prep-trifold", artifactType: "prep_your_home_brochure", label: "Prep your home to sell", description: "A letter roll-fold on the printer's real sheet (3.625 in tuck panel, mirrored sides). Outside: a photographic cover under the brand scrim with one promise in the serif and your identity card; a back panel with your logo, contact block, a QR and the imprint; a flap of five ringed steps on the brand field. Inside: room-by-room preparation, how a price is set (no figure is printed), and the launch plan with a QR to the digital plan.", size: "trifold_letter", author: DESIGN_TEMPLATE_AUTHOR_ZT,
    pages: (t) => prepTrifoldPages(t) },
  { id: "fp-box-just-listed-postcard", artifactType: "just_listed_postcard", label: "Just listed postcard", description: "Neighbor Mail family. Front: the photograph with a masthead card (JUST LISTED, the address in the serif, the city) in its sky corner and the imprint on a paper footer. Back: the price and facts from the listing, your contact lines, a note for neighbors, a QR and a clear mailing panel.", size: "postcard_6x9", author: DESIGN_TEMPLATE_AUTHOR_ZT,
    pages: (t) => mailJustListed(t) },
  { id: "fp-box-just-listed-sign", artifactType: "just_listed_sign", label: "Just listed sign", description: "Street Signage family. A 24×18 in yard sign: JUST LISTED in the serif at street scale, your telephone and name on the brand field, your logo and a large QR to the listing on paper.", size: "sign_24x18", author: DESIGN_TEMPLATE_AUTHOR_ZT,
    pages: (t) => signageJustListed(t) },
  // ── ROUND Y (lane Y2; owner 2026-12-09 point 3) — the box inserts, the guides, the buyer's digital worksheet, the newsletter ──
  { id: "fp-box-welcome-note", artifactType: "welcome_note", label: "Welcome note", description: "A one-page letter for the top of the box: your logo, a note from you, what is inside and what happens at the meeting, your contact details and a QR to the digital kit.", size: "letter", author: DESIGN_TEMPLATE_AUTHOR_Y2,
    pages: (t, z) => [page("Note", [
      shp("Side rule", "rect", 0, 0, 14, 792, "brand:primary"), logo(36, 40, 160, 60),
      eyebrow("Welcome", 36, 128, 300, 11),
      fld("Heading", "agent.name", 36, 148, 540, 40, 28, { prefix: "A note from ", ...SERIF, color: "brand:primary" }),
      shp("Rule", "rule", 36, 196, 80, 2.5, "brand:accent"),
      // ZT2 round 2: the signature in the serif straight after the letter (no band between), and the way to reach you on one card
      // at the foot — the telephone, the website and the code together
      ...(() => {
        const [letter, lb] = fit("Letter", WELCOME_LETTER, 36, 220, 540, 12.5, { lineHeight: 1.5 })
        return [letter, fld("Signature", "agent.name", 36, lb + 10, 300, 34, 26, { ...SERIF, color: "brand:primary" }), fld("License", "agent.license", 36, lb + 46, 300, 16, 10, { color: "muted" })]
      })(),
      shp("Reach card", "rect", 36, 592, 540, 112, "brand:primary", { radius: 12, opacity: 0.07 }),
      txt("Reach label", "Reach me", 56, 610, 300, 12, 8.5, { bold: true, caps: true, tracking: TRACK, color: "brand:primary" }),
      ico("phone", 56, 634, 16), fld("Phone", "agent.phone", 80, 635, 260, 16, 12),
      ico("globe", 56, 662, 16), fld("Website", "brand.website", 80, 663, 260, 16, 12),
      qr(474, 602, 92), txt("QR caption", "Scan to open your plan online", 350, 632, 112, 34, 9.5, { align: "right", color: "brand:primary", lineHeight: 1.3 }),
      pImprint(t.artifactType, z),
    ])] },
  { id: "fp-agent-team-brochure", artifactType: "agent_team_brochure", label: "Agent and team brochure", description: "Two pages for the box or the presentation folder: you, your License # and brokerage, how decisions are made, who does what, and what a client can expect — with a QR.", size: "letter", author: DESIGN_TEMPLATE_AUTHOR_Y2,
    pages: (t, z) => [agentTeamFront(t, z), agentTeamBack(t, z)] },
  { id: "fp-property-showcase", artifactType: "property_showcase", label: "Property showcase", description: "A one-page showcase: the address and price from the listing in the serif, a large photo, beds, baths and square feet, the listing's own description (a held line from its facts when the record has none), your contact block and a QR.", size: "letter", author: DESIGN_TEMPLATE_AUTHOR_Y2,
    pages: (t, z) => [page("Showcase", [
      eyebrow("Property showcase", 36, 32, 300, 10), txt("Kicker", "Just listed", 36, 48, 300, 40, 32, { ...SERIF, color: "brand:primary" }),
      fld("Address", "listing.address", 36, 92, 380, 26, 18, { ...SERIF }), fld("City", "listing.city_state", 36, 120, 380, 18, 11, { color: "muted" }),
      fld("Price", "listing.price", 376, 96, 200, 30, 24, { ...SERIF, color: "brand:primary", align: "right" }),
      photo("Lead photo", 36, 150, 540, 300),
      shp("Fact bar", "rect", 36, 462, 540, 44, "paper"),
      ico("home", 52, 473, 22), fld("Beds", "listing.beds", 80, 476, 120, 18, 12),
      ico("star", 230, 473, 22), fld("Baths", "listing.baths", 258, 476, 120, 18, 12),
      ico("tag", 400, 473, 22), fld("Square feet", "listing.sqft", 428, 476, 140, 18, 12),
      // ZT2: the record's own description in place of four lines of instructions to the agent (a held line from its facts when empty)
      eyebrow("The home", 36, 522, 300, 10),
      fld("Description", "listing.description", 36, 540, 330, 154, 10.5, { lineHeight: 1.45 }),
      ...contactBlock(390, 530, 186, 9), qr(476, 610, 90),
      pImprint(t.artifactType, z),
    ])] },
  { id: "fp-seller-guide", artifactType: "seller_guide", label: "Seller guide", description: "A guide for sellers: a cover, contents, nineteen chapters from first goals to moving day set two to a page, each opened on its own numbered band with three short cards, a prep checklist, a goals worksheet and a back page with your contact block and QR.", size: "letter", author: DESIGN_TEMPLATE_AUTHOR_Y2,
    pages: (t, z) => {
      const im = () => pImprint(t.artifactType, z)
      return [
        // ROUND 2 review: the logo sat on the brand field and vanished; it sits on a white plate now, under the box kit's ring motif
        page("Cover", [shp("Cover field", "rect", 0, 0, 612, 470, "brand:primary"),
          shp("Cover ring", "ellipse", 352, -150, 470, 470, null, { stroke: "brand:secondary", strokeWidth: 1.2 }), shp("Cover ring inner", "ellipse", 432, -70, 310, 310, null, { stroke: "brand:secondary", strokeWidth: 0.8, opacity: 0.6 }),
          shp("Logo plate", "rect", 28, 28, 166, 76, "white", { radius: 8 }), logo(36, 36, 150, 60), eyebrow("Seller guide", 36, 186, 400, 12, "brand:secondary"),
          txt("Title", "Selling your home, step by step", 36, 210, 380, 110, 40, { ...SERIF, color: "white", lineHeight: 1.1 }),
          shp("Cover band", "band", 0, 410, 612, 120, "brand:accent"),
          txt("Subtitle", "What happens, in what order, and what you decide at each step.", 36, 548, 540, 40, 15, { color: "muted" }),
          fld("Agent", "agent.name", 36, 620, 360, 26, 16, { ...SERIF, color: "brand:primary" }), fld("Brand", "brand.display_name", 36, 648, 360, 18, 11, { color: "muted" }), im()]),
        contentsPage(t, z, SELLER_SECTIONS, ["Your prep checklist", "Your goals worksheet"]),
        ...teachPages(t, z, SELLER_SECTIONS),
        prepChecklistPage(t, z),
        page("Goals worksheet", [shp("Top bar", "rect", 0, 0, 612, 12, "brand:primary"), eyebrow("Worksheet", 36, 44, 300, 10), txt("Heading", "Your goals worksheet", 36, 62, 540, 40, 28, { ...SERIF, color: "brand:primary" }),
          ...writeIns(["When do you need to move?", "Is your next home secured?", "What must the sale cover?", "What would make this sale a success?", "What worries you most?", "Questions for your agent"], 36, 120, 540, 96), im()]),
        page("Back", [shp("Back field", "rect", 0, 0, 612, 300, "brand:primary"), txt("Back title", "Questions at any step? Ask a person.", 36, 110, 540, 80, 34, { ...SERIF, color: "white", lineHeight: 1.1 }), ...contactBlock(36, 340, 330, 13), qr(420, 340, 150), fld("License", "agent.license", 36, 470, 330, 18, 10, { color: "muted" }), logo(36, 560, 160, 60), im()]),
      ]
    } },
  { id: "fp-buyer-guide", artifactType: "buyer_guide", label: "Buyer guide", description: "A guide for buyers: a cover, contents, sixteen chapters from representation to the first months of owning set two to a page, three worksheets (home search, budget, tour and compare) and a back page with your contact block and QR.", size: "letter", author: DESIGN_TEMPLATE_AUTHOR_Y2,
    pages: (t, z) => {
      const im = () => pImprint(t.artifactType, z)
      const cols = ["Home A", "Home B", "Home C"]
      return [
        page("Cover", [photo("Cover photo", 0, 0, 612, 420), shp("Cover band", "band", 0, 360, 612, 130, "brand:primary"), eyebrow("Buyer guide", 36, 400, 400, 12, "white"),
          txt("Title", "Buying a home, with a plan", 36, 500, 540, 90, 38, { ...SERIF, color: "brand:primary", lineHeight: 1.1 }),
          txt("Subtitle", "Representation, money, the search, the offer and closing, one step at a time.", 36, 596, 540, 40, 14, { color: "muted" }),
          fld("Agent", "agent.name", 36, 650, 300, 24, 15, { ...SERIF, color: "brand:primary" }), logo(430, 640, 146, 54), im()]),
        contentsPage(t, z, BUYER_SECTIONS, ["Your home search worksheet", "Your budget worksheet", "Tour and compare"]),
        ...teachPages(t, z, BUYER_SECTIONS),
        page("Search worksheet", [shp("Top bar", "rect", 0, 0, 612, 12, "brand:primary"), eyebrow("Worksheet", 36, 44, 300, 10), txt("Heading", "Your home search worksheet", 36, 62, 540, 40, 28, { ...SERIF, color: "brand:primary" }), ...writeIns(BUYER_PLANNING_ROWS, 36, 120, 540, 110), im()]),
        page("Budget worksheet", [shp("Top bar", "rect", 0, 0, 612, 12, "brand:primary"), eyebrow("Worksheet", 36, 44, 300, 10), txt("Heading", "Your budget worksheet", 36, 62, 540, 40, 28, { ...SERIF, color: "brand:primary" }),
          txt("Note", "Fill this in with your lender. Your own comfort, not the approval amount, sets the number.", 36, 104, 540, 20, 11, { color: "brand:primary" }),
          ...writeIns(["Monthly payment you are comfortable with", "Property taxes, insurance and dues each month", "Cash for the down payment and closing costs", "Cash to keep in reserve after closing", "Lender and loan program"], 36, 140, 540, 104), im()]),
        page("Tour and compare", [shp("Top bar", "rect", 0, 0, 612, 12, "brand:primary"), eyebrow("Worksheet", 36, 44, 300, 10), txt("Heading", "Tour and compare", 36, 62, 540, 40, 28, { ...SERIF, color: "brand:primary" }),
          ...cols.map((c, i) => txt(`Column ${c}`, c, 216 + i * 120, 120, 110, 20, 13, { bold: true, color: "brand:primary" })),
          ...BUYER_COMPARISON_ROWS.flatMap((r, i) => [txt(`Row ${i + 1}`, r, 36, 160 + i * 88, 170, 40, 11, { bold: true }), shp(`Row line ${i + 1}`, "rule", 36, 230 + i * 88, 540, 0.8, "muted")]),
          ...[0, 1, 2].map((i) => shp(`Column line ${i + 1}`, "rule", 208 + i * 120, 120, 0.8, 640, "muted")), im()]),
        page("Back", [shp("Back band", "band", 0, 0, 612, 220, "brand:primary", { flip: true }), txt("Back title", "Ready when you are", 36, 250, 540, 50, 30, { bold: true, color: "brand:primary" }), ...contactBlock(36, 320, 330, 13), qr(420, 320, 150), fld("License", "agent.license", 36, 450, 330, 18, 10, { color: "muted" }), im()]),
      ]
    } },
  { id: "fp-buyer-consultation-worksheet", artifactType: "buyer_consultation_worksheet", label: "Buyer consultation planning worksheet", description: "A 16:9 digital worksheet to share on screen or send after the meeting: a title slide, the roadmap, sixteen numbered chapter slides, a planning worksheet, a home comparison and the next step with a QR. Buyer material only — never in a seller's box.", size: "slide_16x9", author: DESIGN_TEMPLATE_AUTHOR_Y2,
    pages: (t, z) => {
      const im = () => imprint(t.artifactType, 48, 640, 1000, 64, 14)
      return [
        // ROUND 2 review: the logo sat on the brand field and vanished (a dark mark on the dark field); it now sits on a white plate
        page("Title", [shp("Right field", "rect", 720, 0, 560, 720, "brand:primary"), shp("Photo ring", "ellipse", 850, 140, 300, 300, null, { stroke: "brand:secondary", strokeWidth: 1.5 }), photo("Agent photo", 860, 150, 280, 280, { mask: "circle" }),
          shp("Logo plate", "rect", 860, 500, 280, 120, "white", { radius: 10 }), logo(880, 520, 240, 80),
          eyebrow("Buyer consultation", 72, 150, 600, 20), txt("Title", "Your home search, planned together", 72, 186, 600, 200, 52, { ...SERIF, color: "brand:primary", lineHeight: 1.1 }),
          shp("Rule", "rule", 72, 410, 120, 3, "brand:accent"), fld("Agent", "agent.name", 72, 436, 600, 40, 26), fld("License", "agent.license", 72, 480, 600, 24, 16, { color: "muted" }),
          imprint(t.artifactType, 48, 612, 640, 96, 14)]),
        // ROUND 2 review: the roadmap is drawn as a road — five stations on one accent line across the slide, each numbered in the
        // serif with its step beneath — where five short rows used to fill the left third and leave the rest of the slide empty
        (() => {
          const steps: Array<[DesignIcon, string, string]> = [["check", "Plan", "Your priorities, timing and representation, in writing."], ["tag", "Finance", "A budget you are comfortable with and a preapproval."], ["pin", "Search", "Saved searches, tours and an honest comparison."], ["mail", "Offer", "Price and terms built from evidence."], ["key", "Close", "Inspections, appraisal, title and the keys."]]
          const X0 = 72, CW = 1136 / steps.length, R = 84, LY = 230
          return page("Roadmap", [eyebrow("The roadmap", 72, 56, 800, 18), txt("Heading", "Five steps from today to the keys", 72, 84, 1100, 60, 40, { ...SERIF, color: "brand:primary" }),
            shp("Road", "rect", X0 + CW / 2, LY + R / 2 - 1, CW * (steps.length - 1), 2, "brand:accent"),
            ...steps.flatMap(([icon, title, body], i) => {
              const cx = X0 + i * CW + CW / 2, tx = X0 + i * CW + 12, tw = CW - 24
              return [shp(`Station ${i + 1}`, "ellipse", cx - R / 2, LY, R, R, "white", { stroke: "brand:accent", strokeWidth: 2 }), ico(icon, cx - R * 0.26, LY + R * 0.24, R * 0.52, "brand:primary"),
                txt(`Step number ${i + 1}`, String(i + 1).padStart(2, "0"), tx, LY + R + 36, tw, 56, 48, { ...SERIF, color: "brand:primary", align: "center", opacity: 0.35 }),
                txt(`Title: ${title}`, title, tx, LY + R + 100, tw, 34, 26, { bold: true, color: "brand:primary", align: "center" }),
                txt(`Detail: ${title}`, body, tx, LY + R + 142, tw, 110, 17, { color: "muted", align: "center", lineHeight: 1.35 })]
            }), im()])
        })(),
        ...BUYER_SECTIONS.map((sec, i) => slidePage(t, sec, i + 1, BUYER_SECTIONS.length)),
        page("Planning worksheet", [eyebrow("Planning worksheet", 72, 56, 800, 18), txt("Heading", "Your plan, in your words", 72, 84, 1100, 60, 40, { ...SERIF, color: "brand:primary" }), ...writeIns(BUYER_PLANNING_ROWS, 72, 170, 1136, 90, 22), im()]),
        page("Property comparison", [eyebrow("Property comparison", 72, 56, 800, 18), txt("Heading", "Comparing the homes you toured", 72, 84, 1100, 60, 40, { ...SERIF, color: "brand:primary" }),
          ...["Home A", "Home B", "Home C"].map((c, i) => txt(`Column ${c}`, c, 432 + i * 260, 160, 240, 30, 22, { bold: true, color: "brand:primary" })),
          ...BUYER_COMPARISON_ROWS.flatMap((r, i) => [txt(`Row ${i + 1}`, r, 72, 204 + i * 70, 340, 30, 18, { bold: true }), shp(`Row line ${i + 1}`, "rule", 72, 240 + i * 70, 1136, 1, "muted")]), im()]),
        page("Next step", [eyebrow("Your next step", 72, 56, 800, 18), txt("Heading", "Start your saved search today", 72, 84, 1100, 60, 40, { ...SERIF, color: "brand:primary" }), ...contactBlock(72, 200, 600, 22), qr(900, 180, 260), txt("QR caption", "Scan to start your search", 860, 450, 340, 30, 18, { align: "center", color: "muted" }), im()]),
      ]
    } },
  { id: "fp-newsletter-market-letter", artifactType: "market_newsletter", label: "Market newsletter", description: "An original newsletter built from the platform's newsletter sections, in their order: a note from you, a market update read from the market reading (its source and date printed, a figure it lacks left blank), new listings, a featured listing bound to its record, local news and events, a neighborhood spotlight, mortgage rates, home tips, a client's words, a local favorite and a call to action, then your agent block and the compliance footer with the unsubscribe line and your office mailing address. The issue line comes from the issue's send record.", size: "letter", author: DESIGN_TEMPLATE_AUTHOR_Y2,
    pages: (t, z) => newsletterPages(t, z) },
]

/** The gallery: one or more genuinely different first-party templates per artifact type (and the seven box-kit pieces). */
export const DESIGN_TEMPLATES: readonly DesignTemplate[] = TEMPLATE_DEFS.map((d) => {
  const t: DesignTemplate = { id: d.id, artifactType: d.artifactType, label: d.label, description: d.description, size: d.size, origin: "first-party", author: d.author ?? DESIGN_TEMPLATE_AUTHOR, build: () => ({} as DesignDocument) }
  t.build = () => { seq = 0; return doc0(t, d.pages(t, DESIGN_SIZES[d.size])) }
  return t
})
export const designTemplateById = (id: string) => DESIGN_TEMPLATES.find((t) => t.id === id) ?? null

// ═══ THE GALLERY IN THE APP (wave 159 round QZ, lane QT — owner: "template gallery should be used in the app.") ════════════════
// The gallery is opened from wherever a printed or digital piece starts — a listing, a contact, the brand kit, the Academy,
// the command palette — by ONE link shape, read back by ONE reader. A purpose orders the gallery (that purpose's templates first, the
// rest after, nothing hidden); a listing (when the link carries one) is read by the store through the actor's listing scope.

// MOVED (wave 159 round QZ, lane QB, 2026-12-16 — byte-for-byte, nothing changed): DESIGN_GALLERY_PURPOSES (its note included), the
// DesignGalleryPurpose type, isGalleryPurpose, the uuid test, designGalleryHref (THE ONE LINK) and readDesignGalleryRequest (THE ONE
// READER) now live in the pure leaf lib/design-studio/gallery-link.ts:14-39, so the pages that link INTO the gallery reach that one
// file and not this module. Re-exported here, so every reader of this module (the studio's editor, the guards) is unchanged.
export { DESIGN_GALLERY_PURPOSES, designGalleryHref, readDesignGalleryRequest, type DesignGalleryPurpose } from "./gallery-link"
import type { DesignGalleryPurpose } from "./gallery-link"   // here, not at the top: lines above stay where other docs cite them
const GALLERY_BRAND_TYPES: readonly DesignArtifactType[] = ["agent_team_brochure", "email_header", "slide_deck", "book", "lead_magnet", "thumbnail"]
const GALLERY_LEARNING_TYPES: readonly DesignArtifactType[] = ["seller_guide", "buyer_guide", "buyer_consultation_worksheet", "lead_magnet", "book", "infographic"]
const GALLERY_TOUCH_TYPES: readonly DesignArtifactType[] = ["newsletter", "market_newsletter", "email_header", "social_post", "infographic"]
/** PURE — the purposes an artifact type serves (every type serves at least one; the gallery guard holds that, reading it through
 *  designGalleryOrder below — its one caller — so it stays module-private). */
function designGalleryPurposesOf(type: DesignArtifactType): DesignGalleryPurpose[] {
  const t = DESIGN_ARTIFACT_TYPES[type]
  const out: DesignGalleryPurpose[] = []
  if (t.listing) out.push("listing")
  if (t.audience === "seller") out.push("seller")
  if (t.audience === "buyer") out.push("buyer")
  if (t.mailed || GALLERY_TOUCH_TYPES.includes(type)) out.push("stay_in_touch")
  if (GALLERY_BRAND_TYPES.includes(type)) out.push("brand")
  if (GALLERY_LEARNING_TYPES.includes(type)) out.push("learning")
  return out
}
/** PURE — the gallery's templates in the order a purpose asks for: that purpose's first (catalog order), then every other one. */
export function designGalleryOrder<T extends { artifactType: DesignArtifactType }>(templates: readonly T[], purpose: DesignGalleryPurpose | null): { first: T[]; rest: T[] } {
  if (!purpose) return { first: [], rest: [...templates] }
  const first = templates.filter((t) => designGalleryPurposesOf(t.artifactType).includes(purpose))
  return { first, rest: templates.filter((t) => !first.includes(t)) }
}

/** THE GALLERY'S SAMPLE (round QZ, lane QT — the integrator scored the gallery 19–20: every thumbnail showed "Choose a photo",
 *  "[Listing address]" and no logo). A thumbnail now previews the piece FINISHED: the tenant's brand kit and logo, the listing the
 *  gallery was opened for (else a sample listing that says it is one), sample photographs and sample market figures (round QZ pass 2:
 *  no longer a sample QR code — an unplaced code previews as the editor's slot). Every sample is
 *  LABELED as one where it is shown (the gallery's "Sample" tag), never saved: a design created from the template starts from
 *  the template, not from this preview. The photographs are synthetic images that carry their generator's provenance in their own
 *  metadata (IPTC digital source type "trainedAlgorithmicMedia") — no stock or third-party photograph is used. */
export const DESIGN_GALLERY_SAMPLE = {
  listing: { id: "sample", address: "24 Sample Lane", city: "Sample City", state: "ST", price: 485000, beds: 3, baths: 2, sqft: 1840, zip: null,
    description: "Sample description. A bright, open plan with a renovated kitchen, a covered porch and a fenced yard, set on a quiet street.", openHouse: null } satisfies DesignListingFacts,
  photos: [{ path: "/modern-house-exterior.png", width: 1024, height: 612 }, { path: "/modern-house-with-pool.png", width: 1024, height: 680 }],
  portrait: { path: "/professional-real-estate-agent.png", width: 1024, height: 680 },
  // Round QZ pass 2 (lane FQ2): the newsletter's "The numbers" panel previewed four labels over empty rules (reviewer S2). A market
  // reading exists only for a bound listing's ZIP, so the preview fills the four figures with SAMPLE figures, labeled "Sample
  // figures" on the card (sampleFigures below) and named as sample in the source line itself — never saved into a design.
  market: { zip: "00000", asOf: "this preview", source: "Sample figures for the preview, not a market reading",
    figures: { median_asking_price: "$462,500", active_listings: "128", new_listings_30d: "41", avg_days_on_market: "27" } } satisfies DesignMarketFacts,
} as const
/** PURE — a design as the studio CREATES it for this brand kit (round QZ pass 2, lane FQ2; reviewer S2 on studio-editor: a dashed gray
 *  box reading "No logo in your brand kit" sat on the brochure itself). A kit with no logo cannot print one, and the export never
 *  draws a stand-in (it refuses a shown logo layer — design-store.ts prepareExport), so a design started for such a kit starts with
 *  every logo slot HIDDEN, and the white "Logo plate" behind each with it. Hidden, not removed: the layers stay in Layers, and once the
 *  kit has a logo the agent shows them again. The gallery's preview reads the same function, so the preview and the design opened from
 *  it are the same page. A kit WITH a logo gets the document back unchanged. */
export function designWithoutMissingLogo(doc: DesignDocument, brand: Pick<DesignBrand, "logoUrl">): DesignDocument {
  if (typeof brand.logoUrl === "string" && brand.logoUrl.trim()) return doc
  const slot = (l: DesignLayer) => (l.kind === "image" && l.role === "logo") || (l.kind === "shape" && /^logo plate$/i.test(String(l.name ?? "")))
  if (!doc.pages.some((p) => p.layers.some((l) => slot(l) && !l.hidden))) return doc
  return { ...doc, pages: doc.pages.map((p) => ({ ...p, layers: p.layers.map((l) => (slot(l) && !l.hidden ? { ...l, hidden: true } : l)) })) }
}
/** PURE — a template's thumbnail, finished: the page as `pageSvg` draws it for print (no editor placeholder anywhere), with the
 *  brand kit's logo, the given listing's facts (else the sample listing), sample photographs at `origin`, sample market figures, and
 *  an unplaced QR code drawn as the SAME slot the editor shows (round QZ pass 2: a sample code promised what the design lacks).
 *  The flags say what the caller must label, each true only when that sample is DRAWN: `sampleListing` when the sample listing
 *  changes the picture (a newsletter that prints no listing is not tagged "Sample listing" — reviewer S2), `sampleFigures` when
 *  the sample market figures print, `samplePhotos` when a sample photograph is drawn. */
export function designGalleryThumbnail(doc: DesignDocument, brand: DesignBrand, o: { listing: DesignListingFacts | null; origin: string; pixelWidth: number; pageIndex?: number; samplePhotos?: { photos: readonly string[]; portrait: string | null } | null }): { svg: string; sampleListing: boolean; samplePhotos: boolean; sampleFigures: boolean } {
  doc = designWithoutMissingLogo(doc, brand)
  const pi = Math.max(0, Math.min(doc.pages.length - 1, o.pageIndex ?? 0))
  const origin = /^https:\/\/[^\s"'<>/]+$/.test(o.origin) ? o.origin : null
  // Wave 159 round QZ (lane FD): reviewer B saw "Previews use … sample photos" over blank photo slots — the photographs are drawn
  // only from an https origin, and a local http capture has none. The studio now hands in the same three sample photographs as
  // downscaled data URIs it made in the browser (the SAFE_HREF rule admits only https and data:image URIs, so nothing else can
  // ride in), and the result SAYS whether a sample photograph was drawn, so the gallery claims sample photos only when it shows them.
  const given = o.samplePhotos && o.samplePhotos.photos.length && o.samplePhotos.photos.every((h) => SAFE_HREF.test(h)) ? o.samplePhotos : null
  const images: NonNullable<SvgContext["images"]> = {}
  let k = 0, photos = 0
  let logoDrawn = false
  for (const l of doc.pages[pi].layers) {
    if (l.kind !== "image") continue
    if (l.role === "logo") { if (brand.logoUrl && SAFE_HREF.test(brand.logoUrl)) { images[l.id] = { href: brand.logoUrl, width: l.naturalWidth || l.w, height: l.naturalHeight || l.h }; logoDrawn = true } continue }
    const person = /agent|portrait|headshot|team|you\b/i.test(`${l.name} ${l.alt ?? ""}`)
    const at = person ? -1 : k++ % DESIGN_GALLERY_SAMPLE.photos.length
    const p = at < 0 ? DESIGN_GALLERY_SAMPLE.portrait : DESIGN_GALLERY_SAMPLE.photos[at]
    const href = given ? (at < 0 ? (given.portrait && SAFE_HREF.test(given.portrait) ? given.portrait : null) : given.photos[at % given.photos.length]) : origin ? `${origin}${p.path}` : null
    // (a hidden photo slot is not drawn, so it is not claimed)
    if (href) { images[l.id] = { href, width: p.width, height: p.height }; if (!l.hidden) photos++ }
  }
  // A white "Logo plate" behind a logo the kit does not have printed as an empty white box (the newsletter's masthead). A kit with no
  // logo already hid both (designWithoutMissingLogo — the design made from this template starts the same way); a kit whose logo is
  // not a drawable https file still leaves the plate out of the preview.
  const shown: DesignDocument = { ...doc, pages: doc.pages.map((p, i) => i !== pi ? p : { ...p, layers: p.layers.filter((l) => logoDrawn || !(l.kind === "shape" && /^logo plate$/i.test(l.name))) }) }
  const listing = o.listing ?? DESIGN_GALLERY_SAMPLE.listing
  // sample market figures print only where the page sets a market field (the newsletter's "The numbers"); a bound reading is never
  // replaced — the gallery has none to hand
  const figures = shown.pages[pi].layers.some((l) => l.kind === "field" && !l.hidden && l.field.startsWith("market.") && l.field !== "market.source")
  const facts: DesignBoundFacts | null = figures ? { market: DESIGN_GALLERY_SAMPLE.market } : null
  const svg = pageSvg(shown, pi, { brand, listing, facts, images, mode: "preview" }, { pixelWidth: o.pixelWidth })
  // the sample listing is CLAIMED only when it changes the picture: the same page drawn with no listing at all is compared
  const sampleListing = !o.listing && svg !== pageSvg(shown, pi, { brand, listing: null, facts, images, mode: "preview" }, { pixelWidth: o.pixelWidth })
  return { svg, sampleListing, samplePhotos: photos > 0, sampleFigures: figures }
}

/** The kinds the editor's "Add" menu offers (round Z adds the vector shapes, the frame, the line and the brand gradient scrim). */
export type NewLayerKind = "text" | "field" | "photo" | "shape" | "band" | "ellipse" | "icon" | "qr" | "triangle" | "polygon" | "star" | "arch" | "line" | "frame" | "gradient" | "heading"
/** A fresh empty layer of a kind, centered on the page (the editor's "Add" menu). */
export function newLayer(kind: NewLayerKind, size: DesignSize, existing: Set<string>): DesignLayer {
  let id = ""
  do { id = `${kind.slice(0, 2)}${Math.random().toString(36).slice(2, 8)}` } while (existing.has(id))
  const w = size.width * 0.4, h = size.height * 0.12, x = (size.width - w) / 2, y = (size.height - h) / 2
  const fs = size.print ? 14 : Math.round(size.width / 30)
  switch (kind) {
    case "text": return { kind: "text", id, name: "Text", text: "New text", x, y, w, h, fontSize: fs, color: "ink", align: "left" }
    case "field": return { kind: "field", id, name: "Data field", field: "agent.name", x, y, w, h: fs * 1.6, fontSize: fs, color: "ink", align: "left" }
    case "photo": return { kind: "image", id, name: "Photo", role: "photo", assetRef: null, src: null, x, y: y - h, w, h: h * 3, fit: "cover", zoom: 1, focusX: 0.5, focusY: 0.5, mask: "rect", alt: "Photo" }
    case "shape": return { kind: "shape", id, name: "Rectangle", shape: "rect", x, y, w, h, fill: "brand:primary" }
    case "ellipse": return { kind: "shape", id, name: "Ellipse", shape: "ellipse", x, y, w: h * 2, h: h * 2, fill: "brand:accent" }
    case "band": return { kind: "shape", id, name: "Curved band", shape: "band", x: 0, y: size.height * 0.7, w: size.width, h: size.height * 0.15, fill: "brand:primary" }
    case "icon": return { kind: "shape", id, name: "Icon", shape: "icon", icon: "home", x, y, w: fs * 3, h: fs * 3, fill: null, stroke: "brand:accent", strokeWidth: 1.6 }
    case "qr": { const s = size.print ? 90 : Math.round(size.width / 5); return { kind: "qr", id, name: "QR code", x, y, w: s, h: s, destinationUrl: null, scanUrl: null, qrCodeId: null, slug: null } }
    case "heading": return { kind: "text", id, name: "Heading", text: "A headline worth reading", x: size.safe, y: y - h, w: size.width - 2 * size.safe, h: fs * 3.2, fontSize: fs * 2.6, bold: true, color: "brand:primary", align: "left", lineHeight: 1.1 }
    case "triangle": { const s = Math.min(w, h * 2); return { kind: "shape", id, name: "Triangle", shape: "triangle", x: (size.width - s) / 2, y: (size.height - s) / 2, w: s, h: s, fill: "brand:accent" } }
    case "polygon": { const s = Math.min(w, h * 2); return { kind: "shape", id, name: "Polygon", shape: "polygon", sides: 6, x: (size.width - s) / 2, y: (size.height - s) / 2, w: s, h: s, fill: "brand:secondary" } }
    case "star": { const s = Math.min(w, h * 2); return { kind: "shape", id, name: "Star", shape: "star", points: 5, inner: 0.45, x: (size.width - s) / 2, y: (size.height - s) / 2, w: s, h: s, fill: "brand:accent" } }
    case "arch": { const aw = Math.min(w, h * 2) * 0.8; return { kind: "shape", id, name: "Arch", shape: "arch", x: (size.width - aw) / 2, y: (size.height - aw * 1.3) / 2, w: aw, h: aw * 1.3, fill: "brand:primary" } }
    case "line": return { kind: "shape", id, name: "Line", shape: "line", x, y: size.height / 2 - 6, w, h: 12, fill: null, stroke: "brand:accent", strokeWidth: size.print ? 1.5 : 4 }
    case "frame": return { kind: "shape", id, name: "Frame", shape: "frame", x: size.safe, y: size.safe, w: size.width - 2 * size.safe, h: size.height - 2 * size.safe, fill: null, stroke: "brand:accent", strokeWidth: size.print ? 0.75 : 2 }
    case "gradient": return { kind: "shape", id, name: "Brand gradient", shape: "rect", x: 0, y: size.height * 0.45, w: size.width, h: size.height * 0.55, fill: null, gradient: { type: "linear", angle: 90, stops: [{ at: 0, color: "brand:primary", opacity: 0 }, { at: 1, color: "brand:primary", opacity: 0.92 }] } }
  }
}
