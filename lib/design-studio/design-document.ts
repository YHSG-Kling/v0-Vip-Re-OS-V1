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
 * TEMPLATES are first-party originals written for this product (origin first-party; author lane 159S, and lane 159Y2 for the
 * round-Y additions and upgrades — the box inserts, the seller and buyer guides, the buyer consultation worksheet, the market
 * newsletter, and the fuller box pieces, whose explanatory words come from the ONE shared copy lib/design-studio/template-copy.ts
 * that the printed seller box also reads). They take structure and
 * hierarchy lessons from the owner's reference pieces (a strong cover panel with a large photo, curved brand bands, icon rows, a
 * readable contact block, a small capitalised section label over a heading) and NOTHING else: every colour is a brand token,
 * every name, phone, License # and logo comes from the tenant's brand kit at render time, and no reference words, photos or
 * marks are carried. No Etsy listing's design, text or image is used.
 */
import QRCode from "qrcode"
import { hasFairHousingViolation } from "@/lib/compliance/client-text-guard"
import { SELLER_SECTIONS, BUYER_SECTIONS, PRESENTATION_SECTION_KEYS, PREP_STEPS, AGENT_TEAM, NEWSLETTER_COPY, BUYER_PLANNING_ROWS, BUYER_COMPARISON_ROWS, type TemplateSection } from "./template-copy"
// Round Y follow-up (integrator, 2026-12-09): the newsletter's sections are the ONE section model, and a printed QR code is held to
// the ONE placement minimum. Both are pure leaves (no imports), so this module stays client-safe.
import { ALL_SECTION_TYPES, type NewsletterSectionTypeDef } from "@/lib/kernel/newsletter/section-types"
import { QR_PLACEMENT_MINIMUMS } from "@/lib/marketing/qr-contract"

export const DESIGN_SCHEMA = "design_document/v1" as const
const DESIGN_TEMPLATE_AUTHOR = "lane 159S" as const
/** Round Y (owner 2026-12-09 point 3): the templates lane Y2 added or rewrote carry their own author. */
const DESIGN_TEMPLATE_AUTHOR_Y2 = "lane 159Y2" as const

// ─── Sizes ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────

interface DesignSize { label: string; width: number; height: number; print: boolean; bleed: number; safe: number; unit: "pt" | "px"; folds?: readonly number[] }
const P = (label: string, width: number, height: number, safe = 18): DesignSize => ({ label, width, height, print: true, bleed: 9, safe, unit: "pt" })
const S = (label: string, width: number, height: number, safe = 48): DesignSize => ({ label, width, height, print: false, bleed: 0, safe, unit: "px" })
/** Print sizes carry a 0.125 in bleed and a safe margin inside the trim. The box-kit sizes are lane 159D's print sizes
 *  (artifact-pdf PRINT_PIECE_SIZES on that branch) by the same keys and dimensions. */
export const DESIGN_SIZES = {
  letter: P("US Letter 8.5×11 in", 612, 792),
  half_letter: P("Booklet 5.5×8.5 in", 396, 612),
  // FOLDS (owner, 2026-12-11): a tri-fold sheet is three panels; the x of each crease. No word and no imprint may cross one.
  trifold_letter: { ...P("Tri-fold on Letter landscape", 792, 612), folds: [264, 528] },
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
/** The creases of a folded size (x in the size's units), empty for a flat one — the editor draws them, the validator holds them. */
export const designFolds = (key: string): readonly number[] => (isDesignSizeKey(key) ? (DESIGN_SIZES[key] as DesignSize).folds ?? [] : [])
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
  pre_listing_presentation: { label: "Pre-listing presentation (box kit)", audience: "seller", listing: false, mailed: false },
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
/** The seven box-kit pieces (OC-30), in the owner's order.
 *  @proofSeam scripts/wave159-s-guard.ts asserts all seven have a gallery template and are listed here; this mirrors the survivor lib/listing-presentation/presell-policy.ts:324 BOX_KIT_PIECES, kept as its own literal because this module is pure and client-reached. */
export const BOX_KIT_DESIGN_TYPES = ["pre_listing_presentation", "seller_discovery", "vip_pre_listing_experience_lid", "home_description_brochure", "prep_your_home_brochure", "just_listed_postcard", "just_listed_sign"] as const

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
  if (type === "pre_listing_presentation" || type === "seller_discovery") out.push("estimates")
  if (t.mailed || type === "lead_magnet" || type === "seller_guide") out.push("not_solicitation")
  return out
}

// ─── Colours, fonts, fields ──────────────────────────────────────────────────────────────────────────────────────────────────

/** A colour is a BRAND TOKEN (resolved from the tenant's brand kit at render) or a literal #rrggbb. */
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
} as const
export type DesignFieldKey = keyof typeof DESIGN_FIELDS
const isDesignFieldKey = (v: unknown): v is DesignFieldKey => typeof v === "string" && Object.prototype.hasOwnProperty.call(DESIGN_FIELDS, v)
/** Fields a SOURCED reading fills. With no source they print BLANK and the export goes on (a figure is never invented, and an
 *  empty market reading is not a reason to stop a newsletter); every other field with no value refuses the export. */
export const DESIGN_SOURCED_FIELDS: ReadonlySet<DesignFieldKey> = new Set(["market.active_listings", "market.new_listings_30d", "market.median_asking_price", "market.avg_days_on_market", "market.source"])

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
}

/** A listing's facts for binding (read under the session's listing scope). `zip` places the market snapshot. */
export interface DesignListingFacts { id: string; address: string | null; city: string | null; state: string | null; price: number | null; beds: number | null; baths: number | null; sqft: number | null; zip?: string | null }

// ─── Layers ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────

interface LayerBase { id: string; name: string; x: number; y: number; w: number; h: number; locked?: boolean; hidden?: boolean }
interface TextLayer extends LayerBase { kind: "text"; text: string; fontSize: number; bold?: boolean; color: DesignColor; align?: "left" | "center" | "right"; lineHeight?: number; caps?: boolean }
interface FieldLayer extends LayerBase { kind: "field"; field: DesignFieldKey; prefix?: string; fontSize: number; bold?: boolean; color: DesignColor; align?: "left" | "center" | "right" }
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
  mask?: "rect" | "circle"
  rights?: DesignImageRights | null
  alt?: string
}
const SHAPE_KINDS = ["rect", "ellipse", "band", "rule", "icon"] as const
export const DESIGN_ICONS = ["home", "check", "camera", "phone", "mail", "globe", "key", "calendar", "star", "tag", "sparkle", "tools", "box", "pin"] as const
export type DesignIcon = (typeof DESIGN_ICONS)[number]
interface ShapeLayer extends LayerBase { kind: "shape"; shape: (typeof SHAPE_KINDS)[number]; fill: DesignColor | null; stroke?: DesignColor | null; strokeWidth?: number; radius?: number; opacity?: number; flip?: boolean; icon?: DesignIcon }
interface QrLayer extends LayerBase { kind: "qr"; destinationUrl: string | null; scanUrl: string | null; qrCodeId: string | null; slug: string | null }
interface ImprintLayer extends LayerBase { kind: "imprint"; locked: true; disclaimers: DesignDisclaimerKey[]; fontSize: number; color: DesignColor; align?: "left" | "center" }
export type DesignLayer = TextLayer | FieldLayer | ImageLayer | ShapeLayer | QrLayer | ImprintLayer
type DesignLayerKind = DesignLayer["kind"]

interface DesignPage { id: string; name: string; background: DesignColor; layers: DesignLayer[] }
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

export const DESIGN_LIMITS = { pages: 24, layersPerPage: 120, textChars: 2000, title: 120 } as const

// ─── Text layout on the print face's metrics ─────────────────────────────────────────────────────────────────────────────────

/** Inter (public/fonts/inter, the one print face) advance widths for U+0020..U+007E, in 1/1000 em — read from the font file
 *  through lib/documents/artifact-pdf.ts readTrueTypeFace (scripts/wave159-s-guard.ts re-reads them and holds them equal). */
export const PRINT_FACE_ASCII_ADVANCE: readonly number[] = [281, 288, 466, 633, 642, 982, 644, 300, 365, 365, 501, 662, 288, 460, 288, 360, 631, 407, 610, 618, 646, 593, 620, 566, 619, 620, 288, 302, 662, 662, 662, 511, 966, 690, 654, 730, 722, 601, 590, 746, 743, 269, 571, 672, 565, 903, 753, 765, 639, 765, 644, 642, 646, 744, 690, 985, 682, 679, 629, 365, 360, 365, 471, 456, 323, 562, 612, 571, 612, 583, 370, 613, 591, 242, 242, 549, 242, 876, 591, 600, 612, 612, 376, 528, 327, 591, 562, 818, 546, 562, 552, 426, 333, 426, 662]
const HIGH_ADVANCE: Record<string, number> = { "’": 261, "‘": 261, "“": 440, "”": 440, "–": 500, "—": 1000, "•": 563, "·": 288, "©": 914, "®": 666, "€": 667, "é": 583, "…": 864, "×": 662, "½": 900 }
const PRINT_FACE_ASCENT = 0.969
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
export function advance1000(ch: string): number {
  const cp = ch.codePointAt(0) ?? 32
  if (cp >= 32 && cp <= 126) return PRINT_FACE_ASCII_ADVANCE[cp - 32]
  return HIGH_ADVANCE[ch] ?? 600
}
function textWidth(s: string, size: number): number {
  let u = 0
  for (const ch of s) u += advance1000(ch)
  return (u * size) / 1000
}
/** PURE — THE line breaker (greedy on words; an explicit newline breaks; a word wider than the box is broken by characters). */
export function layoutText(text: string, size: number, width: number): string[] {
  const out: string[] = []
  for (const para of printableDesignText(text).split("\n")) {
    const words = para.split(/ +/).filter((w) => w.length > 0)
    if (!words.length) { out.push(""); continue }
    let cur = ""
    for (const word of words) {
      const cand = cur ? `${cur} ${word}` : word
      if (textWidth(cand, size) <= width) { cur = cand; continue }
      if (cur) out.push(cur)
      if (textWidth(word, size) <= width) { cur = word; continue }
      let piece = ""
      for (const ch of word) {
        if (textWidth(piece + ch, size) > width && piece) { out.push(piece); piece = ch } else piece += ch
      }
      cur = piece
    }
    out.push(cur)
  }
  return out
}
const lineAdvance = (size: number, lh = 1.25) => size * lh

/** A layout line with its own x (alignment is resolved here once, for every surface). */
interface PlacedLine { text: string; x: number; baseline: number; size: number; bold: boolean }
export function placeLines(lines: string[], box: { x: number; y: number; w: number }, size: number, align: "left" | "center" | "right" = "left", lh = 1.25, bold = false): PlacedLine[] {
  return lines.map((t, i) => {
    const tw = textWidth(t, size)
    const x = align === "center" ? box.x + (box.w - tw) / 2 : align === "right" ? box.x + box.w - tw : box.x
    return { text: t, x, baseline: box.y + size * PRINT_FACE_ASCENT + i * lineAdvance(size, lh), size, bold }
  })
}

// ─── Resolution: colours, fields, imprint ───────────────────────────────────────────────────────────────────────────────────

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
  }
}

/** PURE — the imprint's words: the brokerage of record (and the brand name it trades as), the License # lines, the fair-housing
 *  line, then the type's disclaimers. Derived from the brand kit every time; never stored, never typed. */
function imprintText(layer: Pick<ImprintLayer, "disclaimers">, brand: DesignBrand): string {
  const who = [brand.displayName && brand.displayName !== brand.brokerageName ? `${brand.displayName}, brokered by ${brand.brokerageName}` : brand.brokerageName, brand.agentName, brand.licenseLine, brand.brokerageLicenseLine && brand.brokerageLicenseLine !== brand.licenseLine ? brand.brokerageLicenseLine : null, brand.phone]
    .filter((x) => typeof x === "string" && x.trim()).join(" · ")
  const fh = brand.fairHousing && /equal housing/i.test(brand.fairHousing) ? brand.fairHousing : `Equal Housing Opportunity. ${brand.fairHousing ?? ""}`.trim()
  return [who, fh, ...layer.disclaimers.map((k) => DESIGN_DISCLAIMERS[k])].filter(Boolean).join(" ")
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

const k = 0.5523
/** A circle as four cubic curves (no arcs — the PDF path parser and the SVG renderer read the same string). */
function circlePath(cx: number, cy: number, r: number): string {
  const c = r * k
  return `M ${cx - r} ${cy} C ${cx - r} ${cy - c} ${cx - c} ${cy - r} ${cx} ${cy - r} C ${cx + c} ${cy - r} ${cx + r} ${cy - c} ${cx + r} ${cy} C ${cx + r} ${cy + c} ${cx + c} ${cy + r} ${cx} ${cy + r} C ${cx - c} ${cy + r} ${cx - r} ${cy + c} ${cx - r} ${cy} Z`
}
/** PURE — a shape's outline in LOCAL coordinates (0,0 = the layer's top-left), y downward. */
export function shapePath(l: Pick<ShapeLayer, "shape" | "w" | "h" | "radius" | "flip">): string {
  const { w, h } = l
  const f = (y: number) => (l.flip ? h - y : y)
  switch (l.shape) {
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
   *  (the store refuses first). */
  mode: "editor" | "export"
}

function textSvg(lines: PlacedLine[], color: string): string {
  return lines.map((ln) => ln.text ? `<text x="${num(ln.x)}" y="${num(ln.baseline)}" font-family="Inter, sans-serif" font-size="${num(ln.size)}" fill="${color}"${ln.bold ? ` stroke="${color}" stroke-width="${num(Math.max(0.25, ln.size * 0.035))}" stroke-linejoin="round"` : ""} xml:space="preserve">${esc(ln.text)}</text>` : "").join("")
}
/** The fair-housing mark: a house outline with an equals sign, drawn first-party (the shape the EHO logo describes). */
export function ehoMarkPath(x: number, y: number, s: number): string {
  // s = mark side; local 24-grid scaled
  const t = (a: number, b: number) => `${num(x + (a * s) / 24)} ${num(y + (b * s) / 24)}`
  return `M ${t(2, 11)} L ${t(12, 3)} L ${t(22, 11)} L ${t(19.5, 11)} L ${t(19.5, 21)} L ${t(4.5, 21)} L ${t(4.5, 11)} Z M ${t(8, 12.5)} L ${t(8, 14.5)} L ${t(16, 14.5)} L ${t(16, 12.5)} Z M ${t(8, 16.5)} L ${t(8, 18.5)} L ${t(16, 18.5)} L ${t(16, 16.5)} Z`
}

/** PURE — ONE layer as SVG markup (absolute page coordinates). Every string is escaped; an image href must be https or a data
 *  image; anything else draws the placeholder. */
function layerSvg(l: DesignLayer, ctx: SvgContext): string {
  if (l.hidden && l.kind !== "imprint") return ""
  const col = (c: DesignColor | null | undefined) => resolveColor(c ?? null, ctx.brand)
  switch (l.kind) {
    case "text": {
      const t = l.caps ? l.text.toUpperCase() : l.text
      return textSvg(placeLines(layoutText(t, l.fontSize, l.w), l, l.fontSize, l.align, l.lineHeight ?? 1.25, !!l.bold), col(l.color) ?? "#12223a")
    }
    case "field": {
      const v = resolveField(l.field, ctx.brand, ctx.listing, ctx.facts ?? null)
      const shown = v ? `${l.prefix ?? ""}${v}` : ctx.mode === "editor" ? `[${DESIGN_FIELDS[l.field]}]` : ""
      return textSvg(placeLines(layoutText(shown, l.fontSize, l.w), l, l.fontSize, l.align, 1.2, !!l.bold), v ? col(l.color) ?? "#12223a" : "#9aa3b2")
    }
    case "shape": {
      const fill = col(l.fill), stroke = col(l.stroke ?? null)
      const op = l.opacity != null && l.opacity < 1 ? ` fill-opacity="${num(Math.max(0, l.opacity))}"` : ""
      if (l.shape === "icon") {
        const p = ICON_PATHS[l.icon ?? "home"]
        const s = Math.min(l.w, l.h) / 24
        return `<g transform="translate(${num(l.x + (l.w - 24 * s) / 2)} ${num(l.y + (l.h - 24 * s) / 2)}) scale(${num(s)})"><path d="${p}" fill="none" stroke="${stroke ?? fill ?? "#12223a"}" stroke-width="${num(l.strokeWidth ?? 1.6)}" stroke-linecap="round" stroke-linejoin="round"/></g>`
      }
      return `<path transform="translate(${num(l.x)} ${num(l.y)})" d="${shapePath(l)}" fill="${fill ?? "none"}"${op}${stroke ? ` stroke="${stroke}" stroke-width="${num(l.strokeWidth ?? 1)}"` : ""}/>`
    }
    case "image": {
      const img = ctx.images?.[l.id]
      const href = l.role === "logo" ? img?.href ?? null : img?.href ?? l.src
      if (!href || !SAFE_HREF.test(href)) {
        if (ctx.mode !== "editor") return ""
        const label = l.role === "logo" ? (ctx.brand.logoUrl ? "Brand logo" : "No logo in your brand kit") : "Choose a photo"
        return `<g><rect x="${num(l.x)}" y="${num(l.y)}" width="${num(l.w)}" height="${num(l.h)}" fill="#e7eaf0" stroke="#9aa3b2" stroke-dasharray="6 4"/>${textSvg(placeLines(layoutText(label, Math.max(10, Math.min(28, l.h / 6)), l.w - 8), { x: l.x + 4, y: l.y + l.h / 2 - Math.min(28, l.h / 6) / 2, w: l.w - 8 }, Math.max(10, Math.min(28, l.h / 6)), "center"), "#5b6474")}</g>`
      }
      const nw = img?.width ?? l.naturalWidth ?? l.w, nh = img?.height ?? l.naturalHeight ?? l.h
      const r = imageRect(l, nw, nh)
      const clip = l.mask === "circle" ? `<path d="${circlePath(l.x + l.w / 2, l.y + l.h / 2, Math.min(l.w, l.h) / 2)}"/>` : `<rect x="${num(l.x)}" y="${num(l.y)}" width="${num(l.w)}" height="${num(l.h)}"/>`
      return `<g><clipPath id="c-${esc(l.id)}">${clip}</clipPath><image clip-path="url(#c-${esc(l.id)})" href="${esc(href)}" x="${num(r.x)}" y="${num(r.y)}" width="${num(r.w)}" height="${num(r.h)}" preserveAspectRatio="none"/></g>`
    }
    case "qr": {
      const side = Math.min(l.w, l.h)
      if (!l.scanUrl) {
        if (ctx.mode !== "editor") return ""
        return `<g><rect x="${num(l.x)}" y="${num(l.y)}" width="${num(side)}" height="${num(side)}" fill="#ffffff" stroke="#9aa3b2" stroke-dasharray="6 4"/>${textSvg(placeLines(layoutText("QR: place it from the panel", Math.max(8, side / 9), side - 8), { x: l.x + 4, y: l.y + side / 2 - side / 9, w: side - 8 }, Math.max(8, side / 9), "center"), "#5b6474")}</g>`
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
  const body = (page?.layers ?? []).map((l) => layerSvg(bleedExtend(l, size, b), ctx)).join("")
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
/** PURE — the imprint's needed height for its words at its width. */
function imprintNeededHeight(l: ImprintLayer, brand: DesignBrand): number {
  const lines = imprintLines(l, brand)
  return lines.length ? lines.length * lineAdvance(l.fontSize, 1.3) : 0
}
const MIN_IMPRINT_PT = 6
const MIN_IMPRINT_PX = 14

/**
 * PURE — THE STRUCTURE RULES every save holds (the store adds the facts it must read: media rights, tenant QR codes, the
 * listing scope). Returns refusals (`errors`) and advisories (`warnings`). The client is never trusted to have run it.
 */
export function validateDesignStructure(doc: unknown, brand: DesignBrand | null): { ok: boolean; errors: string[]; warnings: string[]; doc: DesignDocument | null } {
  const errors: string[] = [], warnings: string[] = []
  const d = doc as DesignDocument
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
    if (!isDesignColor(p.background)) errors.push(`${where}'s background colour is not a brand colour or a #rrggbb colour.`)
    const imprints = p.layers.filter((l) => l?.kind === "imprint") as ImprintLayer[]
    if (imprints.length !== 1) errors.push(imprints.length === 0 ? `${where} has no compliance imprint — it was removed, and a page cannot be saved without it.` : `${where} has more than one compliance imprint.`)
    p.layers.forEach((l, li) => {
      if (!l || typeof l !== "object" || !["text", "field", "image", "shape", "qr", "imprint"].includes(l.kind)) { errors.push(`${where} has a layer the studio does not know.`); return }
      const name = `${where}, "${String(l.name ?? l.kind).slice(0, 40)}"`
      if (typeof l.id !== "string" || !/^[A-Za-z0-9_-]{1,40}$/.test(l.id) || ids.has(l.id)) errors.push(`${name} has a missing or repeated id.`)
      ids.add(String(l.id))
      for (const kk of ["x", "y", "w", "h"] as const) if (typeof l[kk] !== "number" || !Number.isFinite(l[kk])) errors.push(`${name} has no ${kk}.`)
      if (!(l.w > 0) || !(l.h > 0)) errors.push(`${name} has no size.`)
      if (l.x + l.w < 0 || l.y + l.h < 0 || l.x > size.width || l.y > size.height) warnings.push(`${name} sits entirely off the page.`)
      // FOLDS (owner, 2026-12-11): on a folded size no words, no code and no fine print cross a crease — the fold would split them
      // across two panels of the folded piece. Art (photos, bands, tints) may run across; words may not.
      if (l.kind === "text" || l.kind === "field" || l.kind === "qr" || l.kind === "imprint") {
        const fold = ((size as DesignSize).folds ?? []).find((f) => l.x < f - 0.5 && l.x + l.w > f + 0.5)
        if (fold != null) errors.push(`${name} runs across a fold (${(fold / 72).toFixed(2)} in from the left edge) — the crease would split it across two panels. Keep it inside one panel.`)
      }
      switch (l.kind) {
        case "text":
          if (typeof l.text !== "string" || l.text.length > DESIGN_LIMITS.textChars) errors.push(`${name}: text up to ${DESIGN_LIMITS.textChars} characters.`)
          if (!(l.fontSize >= 4 && l.fontSize <= 400)) errors.push(`${name}: font size out of range.`)
          if (!isDesignColor(l.color)) errors.push(`${name}: colour is not a brand colour or #rrggbb.`)
          break
        case "field":
          if (!isDesignFieldKey(l.field)) errors.push(`${name}: binds to a field the studio does not know.`)
          if (!(l.fontSize >= 4 && l.fontSize <= 400)) errors.push(`${name}: font size out of range.`)
          if (!isDesignColor(l.color)) errors.push(`${name}: colour is not a brand colour or #rrggbb.`)
          break
        case "shape":
          if (!(SHAPE_KINDS as readonly string[]).includes(l.shape)) errors.push(`${name}: unknown shape.`)
          if (l.fill != null && !isDesignColor(l.fill)) errors.push(`${name}: fill is not a brand colour or #rrggbb.`)
          if (l.stroke != null && !isDesignColor(l.stroke)) errors.push(`${name}: outline is not a brand colour or #rrggbb.`)
          if (l.shape === "icon" && !(DESIGN_ICONS as readonly string[]).includes(String(l.icon))) errors.push(`${name}: unknown icon.`)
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
            if (earlier && !earlier.hidden && (earlier.kind === "text" || earlier.kind === "field" || earlier.kind === "qr" || (earlier.kind === "image" && earlier.role === "logo")) && overlaps(earlier, l)) errors.push(`${name}: the fine print sits on top of "${String(earlier.name ?? earlier.kind).slice(0, 40)}" — move one so neither covers the other.`)
          }
          // COVERED: any layer drawn AFTER the imprint that overlaps it would hide it.
          for (const later of p.layers.slice(li + 1)) {
            if (later && !later.hidden && overlaps(later, l) && !(later.kind === "shape" && (later.fill == null || (later.opacity ?? 1) === 0) && !later.stroke)) errors.push(`${name}: "${String(later.name ?? later.kind).slice(0, 40)}" is drawn over the compliance imprint — move it, or send it behind.`)
          }
          break
        }
      }
    })
  })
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
    const over = p.layers.slice(li + 1).find((o) => o && !o.hidden && overlaps(o, box) && !(o.kind === "shape" && (o.fill == null || (o.opacity ?? 1) === 0) && !o.stroke))
    if (over) out.push(`${where}: "${String(over.name ?? over.kind).slice(0, 40)}" is drawn over the QR code — move it, or send it behind, so the code can be scanned.`)
  }
  return out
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
/** Remove a layer — never the imprint (the button is not offered for it, and this refuses it too). */
export function removeLayer(doc: DesignDocument, pageIndex: number, id: string): DesignDocument {
  return { ...doc, pages: doc.pages.map((p, i) => (i !== pageIndex ? p : { ...p, layers: p.layers.filter((l) => l.id !== id || l.kind === "imprint") })) }
}
/** Snap a moving box to the page edges and centre, the safe area, and the other layers' edges/centres (within `tol`). */
export function snapBox(box: { x: number; y: number; w: number; h: number }, others: Array<{ x: number; y: number; w: number; h: number }>, size: DesignSize, tol = 6): { x: number; y: number; guides: Array<{ axis: "x" | "y"; at: number }> } {
  const xs = [0, size.safe, size.width / 2, size.width - size.safe, size.width, ...others.flatMap((o) => [o.x, o.x + o.w / 2, o.x + o.w])]
  const ys = [0, size.safe, size.height / 2, size.height - size.safe, size.height, ...others.flatMap((o) => [o.y, o.y + o.h / 2, o.y + o.h])]
  const pick = (pos: number, len: number, targets: number[]) => {
    let best: { d: number; v: number; at: number } | null = null
    for (const t of targets) for (const [off] of [[0], [len / 2], [len]] as Array<[number]>) {
      const dd = Math.abs(pos + off - t)
      if (dd <= tol && (!best || dd < best.d)) best = { d: dd, v: t - off, at: t }
    }
    return best
  }
  const bx = pick(box.x, box.w, xs), by = pick(box.y, box.h, ys)
  return { x: bx ? bx.v : box.x, y: by ? by.v : box.y, guides: [...(bx ? [{ axis: "x" as const, at: bx.at }] : []), ...(by ? [{ axis: "y" as const, at: by.at }] : [])] }
}
/** Align a layer to the page (left/centre/right/top/middle/bottom), inside the safe area for the edges. */
export function alignToPage(l: DesignLayer, size: DesignSize, how: "left" | "center" | "right" | "top" | "middle" | "bottom"): DesignLayer {
  switch (how) {
    case "left": return { ...l, x: size.safe }
    case "center": return { ...l, x: (size.width - l.w) / 2 }
    case "right": return { ...l, x: size.width - size.safe - l.w }
    case "top": return { ...l, y: size.safe }
    case "middle": return { ...l, y: (size.height - l.h) / 2 }
    case "bottom": return { ...l, y: size.height - size.safe - l.h }
  }
}
/** "Apply my brand kit": every literal colour becomes its brand token by role (fills → primary, accents → accent, text → ink
 *  on light and white on dark), so the tenant's colours govern the whole piece again. */
export function applyBrandKit(doc: DesignDocument): DesignDocument {
  const tok = (c: DesignColor | null | undefined, fallback: DesignColor): DesignColor | null => (c == null ? null : (BRAND_COLOR_TOKENS as readonly string[]).includes(c) ? c : fallback)
  return {
    ...doc, pages: doc.pages.map((p) => ({
      ...p, background: tok(p.background, "white") ?? "white",
      layers: p.layers.map((l): DesignLayer => {
        if (l.kind === "shape") return { ...l, fill: tok(l.fill, l.shape === "rule" || l.shape === "icon" ? "brand:accent" : "brand:primary"), stroke: tok(l.stroke ?? null, "brand:accent") }
        if (l.kind === "text" || l.kind === "field") return { ...l, color: tok(l.color, "ink") ?? "ink" }
        if (l.kind === "imprint") return { ...l, color: tok(l.color, "ink") ?? "ink" }
        return l
      }),
    })),
  }
}

// ═══ THE TEMPLATE GALLERY (first-party originals) ═══════════════════════════════════════════════════════════════════════════

interface DesignTemplate { id: string; artifactType: DesignArtifactType; label: string; description: string; size: DesignSizeKey; origin: "first-party"; author: typeof DESIGN_TEMPLATE_AUTHOR | typeof DESIGN_TEMPLATE_AUTHOR_Y2; build: () => DesignDocument }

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
const eyebrow = (text: string, x: number, y: number, w: number, size: number, color: DesignColor = "brand:accent") => txt("Section label", text, x, y, w, size * 1.4, size, { bold: true, caps: true, color })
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
    fld("Agent name", "agent.name", x, y, w, fs * 1.6, fs * 1.35, { bold: true, color: onDark ? "white" : "brand:primary" }),
    fld("Brand name", "brand.display_name", x, y + fs * 1.9, w, fs * 1.3, fs * 0.8, { color: onDark ? "white" : "muted" }),
    ico("phone", x, y + fs * 3.4, fs * 1.2, onDark ? "white" : "brand:accent"), fld("Phone", "agent.phone", x + fs * 1.7, y + fs * 3.5, w - fs * 1.7, fs * 1.3, fs, { color: c }),
    ico("globe", x, y + fs * 5.0, fs * 1.2, onDark ? "white" : "brand:accent"), fld("Website", "brand.website", x + fs * 1.7, y + fs * 5.1, w - fs * 1.7, fs * 1.3, fs, { color: c }),
  ]
}
const card = (title: string, body: string, x: number, y: number, w: number, h: number, fs: number): L[] => [
  shp(`Card rule: ${title}`, "rect", x, y, Math.max(3, fs * 0.28), h, "brand:accent"),
  txt(`Card title: ${title}`, title, x + fs * 1.1, y, w - fs * 1.1, fs * 1.6, fs * 1.15, { bold: true, color: "brand:primary" }),
  txt(`Card text: ${title}`, body, x + fs * 1.1, y + fs * 1.75, w - fs * 1.1, h - fs * 1.75, fs * 0.9, { color: "ink", lineHeight: 1.35 }),
]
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
/** A letter teaching page from one shared section: top bar, section label, heading, one line, three cards (and a chapter number). */
function teachPage(t: DesignTemplate, z: DesignSize, s: TemplateSection, n: number | null = null): DesignPage {
  return page(s.heading, [
    shp("Top bar", "rect", 0, 0, 612, 12, "brand:primary"),
    ...(n != null ? [txt("Chapter number", String(n).padStart(2, "0"), 506, 34, 70, 40, 30, { bold: true, color: "brand:accent", align: "right" })] : []),
    eyebrow(s.eyebrow, 36, 44, 440, 10),
    txt("Heading", s.heading, 36, 62, 460, 64, 26, { bold: true, color: "brand:primary", lineHeight: 1.15 }),
    txt("Subheading", s.sub, 36, 132, 540, 40, 13, { color: "brand:accent", lineHeight: 1.35 }),
    ...s.cards.flatMap((c, i) => card(c.title, c.text, 36, 196 + i * 150, 540, 120, 13)),
    pImprint(t.artifactType, z),
  ])
}
/** Write-in questions: a bold prompt and a line to write on, `step` apart. */
function writeIns(labels: readonly string[], x: number, y: number, w: number, step: number, fs = 12): L[] {
  return labels.flatMap((label, i) => [
    txt(`Question: ${label}`, label, x, y + i * step, w, fs * 1.6, fs, { bold: true, color: "brand:primary" }),
    shp(`Line: ${label}`, "rule", x, y + i * step + step - 14, w, 0.8, "muted"),
  ])
}
/** A 16:9 worksheet slide (the buyer consultation worksheet's grammar): heading, one line, three numbered cards, a chapter panel. */
function slidePage(t: DesignTemplate, s: TemplateSection, n: number): DesignPage {
  return page(s.heading, [
    shp("Chapter panel", "rect", 1080, 0, 200, 720, "brand:primary"),
    txt("Chapter number", String(n).padStart(2, "0"), 1100, 60, 160, 110, 96, { bold: true, color: "brand:accent", align: "center" }),
    eyebrow(s.eyebrow, 72, 56, 960, 18),
    txt("Heading", s.heading, 72, 84, 960, 60, 40, { bold: true, color: "brand:primary" }),
    txt("Subheading", s.sub, 72, 150, 960, 56, 20, { color: "muted", lineHeight: 1.3 }),
    ...s.cards.flatMap((c, i) => {
      const x = 72 + i * 330
      return [
        txt(`Number ${i + 1}`, `0${i + 1}`, x, 230, 100, 56, 44, { bold: true, color: "brand:accent" }),
        shp(`Rule ${i + 1}`, "rule", x, 292, 290, 2, "brand:primary"),
        txt(`Card title ${i + 1}`, c.title, x, 306, 290, 60, 23, { bold: true, color: "brand:primary", lineHeight: 1.15 }),
        txt(`Card text ${i + 1}`, c.text, x, 372, 290, 250, 18, { lineHeight: 1.35 }),
      ]
    }),
    imprint(t.artifactType, 48, 640, 1000, 64, 14),
  ])
}
/** A guide's contents page: each chapter's number and heading, in order. */
function contentsPage(t: DesignTemplate, z: DesignSize, sections: readonly TemplateSection[], extra: readonly string[]): DesignPage {
  const rows = [...sections.map((s) => s.heading), ...extra]
  const half = Math.ceil(rows.length / 2)
  const col = (items: string[], start: number) => items.map((h, i) => `${String(start + i).padStart(2, "0")}   ${h}`).join("\n")
  return page("Contents", [
    shp("Top bar", "rect", 0, 0, 612, 12, "brand:primary"), eyebrow("Inside this guide", 36, 44, 400, 10),
    txt("Heading", "Contents", 36, 62, 540, 40, 28, { bold: true, color: "brand:primary" }),
    txt("Contents left", col(rows.slice(0, half), 1), 36, 120, 262, 560, 10.5, { lineHeight: 2 }),
    txt("Contents right", col(rows.slice(half), half + 1), 314, 120, 262, 560, 10.5, { lineHeight: 2 }),
    pImprint(t.artifactType, z),
  ])
}
/** The agent-and-team pages (box insert, presentation insert, gallery brochure). Names and License # are bound fields. */
function agentTeamFront(t: DesignTemplate, z: DesignSize): DesignPage {
  return page("Meet your agent", [
    shp("Header", "rect", 0, 0, 612, 300, "brand:primary"), shp("Header curve", "band", 0, 250, 612, 90, "brand:primary"),
    photo("Agent photo", 400, 54, 176, 176, { mask: "circle" }),
    eyebrow("Meet your agent", 36, 60, 330, 11, "white"),
    fld("Agent", "agent.name", 36, 84, 340, 44, 30, { bold: true, color: "white" }),
    fld("License", "agent.license", 36, 136, 340, 18, 11, { color: "white" }),
    fld("Brokerage", "brokerage.name", 36, 158, 340, 18, 11, { color: "white" }),
    txt("Promise", AGENT_TEAM.meetSub, 36, 192, 340, 50, 12, { color: "white", lineHeight: 1.35 }),
    ...card(AGENT_TEAM.decisions.title, AGENT_TEAM.decisions.text, 36, 370, 540, 110, 13),
    ...card(AGENT_TEAM.tools.title, AGENT_TEAM.tools.text, 36, 500, 540, 110, 13),
    logo(36, 640, 150, 56),
    pImprint(t.artifactType, z),
  ])
}
function agentTeamBack(t: DesignTemplate, z: DesignSize): DesignPage {
  return page("The team", [
    shp("Top bar", "rect", 0, 0, 612, 12, "brand:primary"), eyebrow("The team behind your sale", 36, 44, 400, 10),
    txt("Heading", "Who does what", 36, 62, 540, 40, 28, { bold: true, color: "brand:primary" }),
    ...AGENT_TEAM.roles.flatMap((r, i) => card(r.title, r.text, 36 + (i % 2) * 280, 120 + Math.floor(i / 2) * 150, 260, 130, 12)),
    eyebrow("What you can expect", 36, 432, 400, 10),
    ...AGENT_TEAM.promises.flatMap((x, i) => [ico("check", 36, 452 + i * 30, 18), txt(`Promise ${i + 1}`, x, 62, 454 + i * 30, 300, 20, 12)]),
    ...contactBlock(380, 452, 196, 10), qr(440, 560, 96),
    txt("QR caption", "Scan to reach your agent", 400, 660, 176, 24, 9, { align: "center", color: "muted" }),
    pImprint(t.artifactType, z),
  ])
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
const NL_FULL_WIDTH = new Set(["agent_intro", "market_update", "new_listings", "property_highlight", "tips", "testimonial", "community_eats", "cta"])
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
  const slotOf = (d: NewsletterSectionTypeDef) => NEWSLETTER_COPY.slots[d.key] ?? d.description
  const panel = (d: NewsletterSectionTypeDef, x: number, y: number, w: number, h: number, fill: DesignColor = "paper") => shp(`Panel: ${nlLabel(d)}`, "rect", x, y, w, h, fill, { radius: 8 })
  const head = (d: NewsletterSectionTypeDef, x: number, y: number, w: number, color: DesignColor = "brand:accent") => eyebrow(nlLabel(d), x + P, y + P, w - 2 * P, 9, color)
  const slotTxt = (d: NewsletterSectionTypeDef, x: number, y: number, w: number, h: number, size = SLOT) => txt(`Slot: ${nlLabel(d)}`, slotOf(d), x, y, w, Math.max(size * 1.4, h), size, { lineHeight: SLH })

  const generic = (d: NewsletterSectionTypeDef, size = SLOT): NlBlock => ({
    half: true, grow: 1, minH: (w) => HEAD + tH(slotOf(d), size, w - 2 * P, SLH) + P,
    build: (x, y, w, h) => [panel(d, x, y, w, h), head(d, x, y, w), slotTxt(d, x + P, y + HEAD, w - 2 * P, h - HEAD - P, size)],
  })
  const BUILD: Record<string, (d: NewsletterSectionTypeDef) => NlBlock> = {
    agent_intro: (d) => {
      const PH = 64, tw = (w: number) => w - 2 * P - PH - 16
      return { half: false, grow: 1, minH: (w) => HEAD + Math.max(PH, tH(slotOf(d), SLOT, tw(w), SLH) + 24) + P,
        build: (x, y, w, h) => [panel(d, x, y, w, h), head(d, x, y, w), photo("Agent photo", x + P, y + HEAD, PH, PH, { mask: "circle" }),
          slotTxt(d, x + P + PH + 16, y + HEAD, tw(w), h - HEAD - P - 24), fld("Signature", "agent.name", x + P + PH + 16, y + h - P - 18, tw(w), 16, 11, { bold: true, color: "brand:primary" })] }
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
      return { half: false, grow: 3, minH: () => HEAD + 132 + P,
        build: (x, y, w, h) => {
          const rx = x + P + col(w) + 16, rw = w - 2 * P - col(w) - 16, top = y + HEAD
          return [panel(d, x, y, w, h), head(d, x, y, w), photo("Featured photo", x + P, top, col(w), h - HEAD - P),
            fld("Featured address", "listing.address", rx, top, rw, 36, 15, { bold: true, color: "brand:primary" }), fld("Featured city", "listing.city_state", rx, top + 40, rw, 16, 10, { color: "muted" }),
            fld("Featured price", "listing.price", rx, top + 60, rw, 24, 18, { bold: true }), fld("Featured beds", "listing.beds", rx, top + 90, rw / 2, 16, 10.5), fld("Featured baths", "listing.baths", rx + rw / 2, top + 90, rw / 2, 16, 10.5),
            fld("Featured size", "listing.sqft", rx, top + 110, rw, 16, 10.5)]
        } }
    },
    local_event: (d) => {
      const ROW = 38, note = (w: number) => tH(NEWSLETTER_COPY.eventsSub, 9, w - 2 * P, 1.3)
      return { half: true, grow: 0, minH: (w) => HEAD + note(w) + 6 + 3 * ROW + P,
        build: (x, y, w, h) => {
          const out: L[] = [panel(d, x, y, w, h), head(d, x, y, w), txt("Events note", NEWSLETTER_COPY.eventsSub, x + P, y + HEAD, w - 2 * P, note(w), 9, { color: "muted", lineHeight: 1.3 })]
          const top = y + HEAD + note(w) + 6
          for (let i = 0; i < 3; i++) out.push(ico("calendar", x + P, top + i * ROW, 20), txt(`Event ${i + 1}`, NEWSLETTER_COPY.eventLine, x + P + 28, top + i * ROW, w - 2 * P - 28, 15, 10, { bold: true }),
            txt(`Event source ${i + 1}`, NEWSLETTER_COPY.eventSource, x + P + 28, top + i * ROW + 16, w - 2 * P - 28, 13, 8.5, { color: "muted" }))
          return out
        } }
    },
    neighborhood_spotlight: (d) => ({ half: true, grow: 2, minH: (w) => HEAD + 100 + 8 + tH(slotOf(d), SLOT, w - 2 * P, SLH) + P,
      build: (x, y, w, h) => {
        const th = tH(slotOf(d), SLOT, w - 2 * P, SLH), ph = h - HEAD - P - th - 8
        return [panel(d, x, y, w, h), head(d, x, y, w), photo("Neighborhood photo", x + P, y + HEAD, w - 2 * P, ph), slotTxt(d, x + P, y + HEAD + ph + 8, w - 2 * P, th)]
      } }),
    tips: (d) => {
      const FS = 10.5, COLS = 3, CG = 14
      const cw = (w: number) => (w - 2 * P - (COLS - 1) * CG) / COLS
      const rowsOf = (w: number) => {
        const rs: Array<{ items: typeof NEWSLETTER_COPY.tips; h: number }> = []
        for (let i = 0; i < NEWSLETTER_COPY.tips.length; i += COLS) { const items = NEWSLETTER_COPY.tips.slice(i, i + COLS); rs.push({ items, h: Math.max(...items.map((c) => FS * 1.75 + tH(c.text, FS * 0.9, cw(w) - FS * 1.1, 1.35))) + 4 }) }
        return rs
      }
      return { half: false, grow: 0, minH: (w) => HEAD + rowsOf(w).reduce((a, r) => a + r.h + 12, -12) + P,
        build: (x, y, w, h) => {
          const out: L[] = [panel(d, x, y, w, h), head(d, x, y, w)]
          let cy = y + HEAD
          for (const r of rowsOf(w)) { r.items.forEach((c, i) => out.push(...card(c.title, c.text, x + P + i * (cw(w) + CG), cy, cw(w), r.h, FS))); cy += r.h + 12 }
          return out
        } }
    },
    testimonial: (d) => ({ ...generic(d, 12.5), half: false }),
    community_eats: (d) => {
      const col = (w: number) => (w - 2 * P) * 0.42, tw = (w: number) => w - 2 * P - col(w) - 16
      return { half: false, grow: 2, minH: (w) => HEAD + Math.max(110, 26 + tH(slotOf(d), SLOT, tw(w), SLH)) + P,
        build: (x, y, w, h) => [panel(d, x, y, w, h), head(d, x, y, w), photo("Community photo", x + P, y + HEAD, col(w), h - HEAD - P),
          ico("pin", x + P + col(w) + 16, y + HEAD, 20), slotTxt(d, x + P + col(w) + 16, y + HEAD + 26, tw(w), h - HEAD - P - 26)] }
    },
    cta: (d) => {
      const QS = 96, tw = (w: number) => w - 2 * P - QS - 24
      return { half: false, grow: 1, minH: (w) => HEAD + Math.max(tH(NEWSLETTER_COPY.cta, 15, tw(w), 1.3), QS + 18) + P,
        build: (x, y, w, h) => [shp(`Panel: ${nlLabel(d)}`, "rect", x, y, w, h, "brand:primary", { radius: 10 }), head(d, x, y, w, "white"),
          txt("Call to action text", NEWSLETTER_COPY.cta, x + P, y + HEAD, tw(w), h - HEAD - P, 15, { bold: true, color: "white", lineHeight: 1.3 }),
          qr(x + w - P - QS, y + HEAD, QS), txt("QR caption", NEWSLETTER_COPY.ctaQr, x + w - P - QS - 20, y + HEAD + QS + 4, QS + 40, 14, 8.5, { align: "center", color: "white" })] }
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
      ? [shp("Masthead", "rect", 0, 0, z.width, 122, "brand:primary"), shp("Masthead rule", "rect", 0, 122, z.width, 4, "brand:accent"), logo(X, 26, 110, 60),
          fld("Brand", "brand.display_name", 164, 20, z.width - 164 - X, 28, 22, { bold: true, color: "white" }), txt("Masthead line", NEWSLETTER_COPY.mastheadLine, 164, 50, 250, 16, 11, { color: "white" }),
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

const TEMPLATE_DEFS: Array<Omit<DesignTemplate, "build" | "origin" | "author"> & { author?: typeof DESIGN_TEMPLATE_AUTHOR_Y2; pages: (t: DesignTemplate, z: DesignSize) => DesignPage[] }> = [
  { id: "fp-flyer-feature", artifactType: "flyer", label: "Feature flyer", description: "A full-width photo, a curved brand band, the address and price from the listing, three fact icons and your contact block.", size: "letter",
    pages: (t, z) => [page("Front", [
      photo("Hero photo", 0, 0, 612, 400),
      shp("Brand band", "band", 0, 330, 612, 120, "brand:primary"),
      eyebrow("Now available", 36, 372, 300, 11, "white"),
      fld("Address", "listing.address", 36, 392, 540, 34, 26, { bold: true, color: "white" }),
      fld("City", "listing.city_state", 36, 462, 300, 20, 13, { color: "muted" }),
      fld("Price", "listing.price", 376, 456, 200, 32, 24, { bold: true, color: "brand:primary", align: "right" }),
      ico("home", 36, 500, 22), fld("Beds", "listing.beds", 64, 503, 110, 18, 12),
      ico("star", 186, 500, 22), fld("Baths", "listing.baths", 214, 503, 110, 18, 12),
      ico("tag", 336, 500, 22), fld("Square feet", "listing.sqft", 364, 503, 140, 18, 12),
      shp("Divider", "rule", 36, 536, 540, 1.2, "brand:accent"),
      txt("Description", "Describe what makes this home worth a visit — the light, the layout, the street. Keep it to what a buyer can see and verify.", 36, 548, 330, 96, 11, { lineHeight: 1.4 }),
      ...contactBlock(390, 548, 186, 10),
      qr(486, 642, 72), logo(36, 652, 140, 48),
      pImprint(t.artifactType, z),
    ])] },
  { id: "fp-newsletter-two-column", artifactType: "newsletter", label: "Two-column newsletter", description: "A masthead band, two columns of local notes, a photo with caption, and a back page with your contact block and a QR to subscribe.", size: "letter",
    pages: (t, z) => [
      page("Front", [
        shp("Masthead", "rect", 0, 0, 612, 120, "brand:primary"), logo(36, 28, 110, 64),
        fld("Brand name", "brand.display_name", 170, 34, 400, 30, 22, { bold: true, color: "white" }),
        txt("Issue", "Local notes · this month", 170, 70, 400, 20, 12, { color: "white" }),
        eyebrow("This month", 36, 146, 260, 10), txt("Lead story", "What changed on your street", 36, 164, 540, 34, 24, { bold: true, color: "brand:primary" }),
        txt("Column 1", "Start with the one number your readers care about this month and where it came from. Then explain what it means for someone thinking about moving in the next year.", 36, 212, 258, 300, 11, { lineHeight: 1.45 }),
        txt("Column 2", "Add a second note: a new park, a road project, a school calendar date or a community event — something a neighbour would forward.", 318, 212, 258, 150, 11, { lineHeight: 1.45 }),
        photo("Feature photo", 318, 370, 258, 170), txt("Caption", "Caption: where and when this was taken.", 318, 546, 258, 30, 9, { color: "muted" }),
        pImprint(t.artifactType, z),
      ]),
      page("Back", [
        shp("Top band", "band", 0, 0, 612, 140, "brand:primary", { flip: true }),
        eyebrow("Stay in touch", 36, 170, 300, 10), txt("Heading", "Questions about your home's value or a move?", 36, 190, 540, 60, 22, { bold: true, color: "brand:primary" }),
        ...contactBlock(36, 270, 300, 12), qr(440, 270, 120), txt("QR caption", "Scan to get next month's notes", 420, 396, 160, 30, 10, { align: "center", color: "muted" }),
        pImprint(t.artifactType, z),
      ]),
    ] },
  { id: "fp-social-square-listing", artifactType: "social_post", label: "Square listing post", description: "A full-bleed photo with a translucent brand panel carrying the address, price and your logo.", size: "square_1080",
    pages: (t, z) => [page("Post", [
      photo("Photo", 0, 0, 1080, 1080), shp("Brand panel", "rect", 0, 700, 1080, 380, "brand:primary", { opacity: 0.88 }),
      eyebrow("Just listed", 64, 730, 600, 30, "white"), fld("Address", "listing.address", 64, 782, 952, 70, 54, { bold: true, color: "white" }),
      fld("Price", "listing.price", 64, 862, 500, 56, 44, { color: "white" }), logo(820, 850, 196, 80),
      imprint(t.artifactType, 64, 960, 952, 100, 16, "white"),
    ])] },
  { id: "fp-story-cover-arch", artifactType: "story_cover", label: "Story cover with brand band", description: "A tall photo over a curved band, a short title and your name — sized for stories and reel covers.", size: "story_1080x1920",
    pages: (t, z) => [page("Cover", [
      photo("Photo", 0, 0, 1080, 1250), shp("Band", "band", 0, 1080, 1080, 300, "brand:primary"),
      shp("Lower panel", "rect", 0, 1370, 1080, 550, "brand:primary"),
      eyebrow("Take the tour", 96, 1400, 800, 34, "white"), txt("Title", "Inside this home", 96, 1452, 888, 110, 88, { bold: true, color: "white" }),
      fld("Agent", "agent.name", 96, 1600, 888, 50, 40, { color: "white" }),
      imprint(t.artifactType, 96, 1700, 888, 120, 18, "white"),
    ])] },
  { id: "fp-brochure-trifold-listing", artifactType: "brochure", label: "Tri-fold listing brochure", description: "Outside: cover panel with photo and address, a contact panel and a mailing panel with a QR. Inside: features, photos and the neighbourhood.", size: "trifold_letter",
    pages: (t, z) => [
      page("Outside", [
        shp("Panel tint", "rect", 264, 0, 264, 612, "paper"),
        ...contactBlock(290, 80, 210, 11), qr(326, 250, 140), txt("QR caption", "Scan for photos, the floor plan and showing times", 290, 400, 212, 40, 10, { align: "center", color: "muted" }),
        photo("Cover photo", 528, 0, 264, 330), shp("Cover band", "band", 528, 270, 264, 110, "brand:primary"),
        eyebrow("For sale", 552, 300, 220, 10, "white"), fld("Address", "listing.address", 552, 390, 220, 60, 20, { bold: true, color: "brand:primary" }),
        fld("Price", "listing.price", 552, 456, 220, 26, 18, { color: "brand:accent", bold: true }), logo(552, 496, 140, 48),
        txt("Back panel", "Bring this brochure to the showing — your agent can answer any question about the home and the neighbourhood.", 26, 80, 212, 120, 12, { lineHeight: 1.4 }),
        imprint(t.artifactType, 18, 520, 228, 74, 6.5),
      ]),
      page("Inside", [
        eyebrow("The home", 26, 36, 212, 10), txt("Features heading", "What you will notice first", 26, 54, 212, 50, 18, { bold: true, color: "brand:primary" }),
        ...iconRows([["home", "Layout", "How the rooms connect."], ["sparkle", "Light", "Where the sun lands."], ["tools", "Updates", "What has been done, and when."]], 26, 120, 212, 110, 40),
        photo("Inside photo 1", 280, 36, 232, 250), photo("Inside photo 2", 280, 300, 232, 250),
        eyebrow("The area", 552, 36, 212, 10), txt("Area heading", "Around the corner", 552, 54, 212, 30, 18, { bold: true, color: "brand:primary" }),
        txt("Area text", "Name the parks, shops and commute routes nearby, with distances a buyer can check.", 552, 96, 212, 200, 11, { lineHeight: 1.45 }),
        imprint(t.artifactType, 544, 520, 230, 74, 6.5),
      ]),
    ] },
  { id: "fp-deck-clean", artifactType: "slide_deck", label: "Clean slide deck", description: "Title, agenda, photo-and-point and closing slides with your contact details.", size: "slide_16x9",
    pages: (t, z) => {
      const im = () => imprint(t.artifactType, 48, 652, 1184, 52, 14)
      return [
        page("Title", [shp("Left band", "rect", 0, 0, 520, 720, "brand:primary"), logo(56, 56, 200, 80), txt("Title", "Your title here", 56, 260, 420, 200, 56, { bold: true, color: "white" }), fld("Presenter", "agent.name", 56, 480, 420, 40, 26, { color: "white" }), photo("Photo", 520, 0, 760, 640), im()]),
        page("Agenda", [eyebrow("Today", 72, 64, 600, 18), txt("Heading", "What we will cover", 72, 96, 1000, 70, 48, { bold: true, color: "brand:primary" }), ...iconRows([["check", "Where things stand", "The facts as of today."], ["calendar", "The plan", "Steps and dates."], ["key", "Your decision", "What you choose next."]], 72, 210, 1100, 130, 84), im()]),
        page("Point", [photo("Photo", 0, 0, 640, 640), eyebrow("One idea", 700, 96, 520, 18), txt("Point", "One clear point per slide", 700, 130, 520, 140, 44, { bold: true, color: "brand:primary" }), txt("Support", "Support it with one fact and where it came from.", 700, 300, 520, 140, 24, { color: "muted" }), im()]),
        page("Close", [shp("Band", "band", 0, 420, 1280, 300, "brand:primary"), txt("Heading", "Thank you", 72, 96, 800, 80, 56, { bold: true, color: "brand:primary" }), ...contactBlock(72, 210, 600, 22), qr(1000, 150, 200), im()]),
      ]
    } },
  { id: "fp-book-booklet", artifactType: "book", label: "Booklet", description: "Cover, chapter opener, body page and back cover at 5.5×8.5 in.", size: "half_letter",
    pages: (t, z) => {
      const im = () => pImprint(t.artifactType, z, 6)
      return [
        page("Cover", [photo("Cover photo", 0, 0, 396, 360), shp("Band", "band", 0, 300, 396, 110, "brand:primary"), txt("Title", "A short guide", 30, 420, 336, 70, 28, { bold: true, color: "brand:primary" }), txt("Subtitle", "What to know before you decide", 30, 494, 336, 30, 13, { color: "muted" }), logo(30, 528, 120, 26), im()]),
        page("Chapter", [shp("Top rule", "rect", 30, 40, 60, 3, "brand:accent"), eyebrow("Chapter 1", 30, 52, 300, 9), txt("Chapter title", "Start with your goal", 30, 70, 336, 70, 24, { bold: true, color: "brand:primary" }), txt("Body", "Write the chapter here. One idea per paragraph, in the words you would use across a kitchen table.", 30, 150, 336, 360, 11, { lineHeight: 1.5 }), im()]),
        page("Body", [txt("Body", "Continue the chapter. A list of steps reads well on a page this size.", 30, 40, 336, 120, 11, { lineHeight: 1.5 }), ...iconRows([["check", "Step one", "What to do first."], ["check", "Step two", "What comes next."]], 30, 170, 336, 80, 36), im()]),
        page("Back", [shp("Back band", "rect", 0, 0, 396, 612, "brand:primary"), ...contactBlock(30, 60, 336, 13, true), qr(138, 300, 120), imprint(t.artifactType, z.safe, z.height - z.safe - 6 * 1.3 * 5, z.width - 2 * z.safe, 6 * 1.3 * 5, 6, "white")], "brand:primary"),
      ]
    } },
  { id: "fp-postcard-neighbor", artifactType: "postcard", label: "Neighbour postcard", description: "A bold front with one message and a photo; the back carries your note, contact block and a clear mailing panel.", size: "postcard_6x9",
    pages: (t, z) => [
      page("Front", [photo("Photo", 0, 0, 648, 280), shp("Band", "band", 0, 220, 648, 110, "brand:primary"), txt("Headline", "A note for your street", 30, 286, 440, 34, 26, { bold: true, color: "white" }), logo(500, 346, 120, 40), imprint(t.artifactType, 30, 344, 440, 64, 6)]),
      page("Back", [
        txt("Message", "Write two or three sentences a neighbour would actually want: a recent sale nearby, what it means, and how to reach you.", 30, 30, 290, 150, 11, { lineHeight: 1.45 }),
        ...contactBlock(30, 190, 290, 10), shp("Mailing panel", "rect", 360, 120, 270, 170, null, { stroke: "muted", strokeWidth: 0.8 }), txt("Mailing note", "Mailing panel — keep clear for the address and postage.", 370, 130, 250, 30, 8, { color: "muted" }),
        imprint(t.artifactType, 30, 340, 588, 62, 6.5),
      ]),
    ] },
  { id: "fp-property-sheet", artifactType: "property_sheet", label: "Property fact sheet", description: "A header band, the photo, a fact table bound to the listing, a features list and your contact block.", size: "letter",
    pages: (t, z) => [page("Sheet", [
      shp("Header", "rect", 0, 0, 612, 96, "brand:primary"), fld("Address", "listing.address", 36, 26, 400, 30, 22, { bold: true, color: "white" }), fld("City", "listing.city_state", 36, 60, 400, 20, 12, { color: "white" }), logo(470, 22, 110, 52),
      photo("Photo", 36, 120, 540, 260),
      shp("Fact panel", "rect", 36, 396, 540, 64, "paper", { radius: 8 }),
      fld("Price", "listing.price", 52, 416, 150, 26, 18, { bold: true, color: "brand:primary" }), fld("Beds", "listing.beds", 214, 420, 110, 20, 13), fld("Baths", "listing.baths", 330, 420, 110, 20, 13), fld("Square feet", "listing.sqft", 446, 420, 120, 20, 13),
      eyebrow("Features", 36, 480, 300, 10), txt("Features", "• Feature one\n• Feature two\n• Feature three\n• Feature four", 36, 498, 300, 120, 11, { lineHeight: 1.6 }),
      ...contactBlock(360, 480, 216, 10), qr(486, 600, 80),
      pImprint(t.artifactType, z),
    ])] },
  { id: "fp-thumb-bold", artifactType: "thumbnail", label: "Bold video thumbnail", description: "A photo with a strong title block and your logo, legible at small sizes.", size: "thumb_1280x720",
    pages: (t, z) => [page("Thumbnail", [photo("Photo", 0, 0, 1280, 720), shp("Title block", "rect", 0, 420, 900, 300, "brand:primary", { opacity: 0.92 }), txt("Title", "Three things to know", 56, 452, 800, 150, 64, { bold: true, color: "white" }), logo(1040, 40, 200, 80), imprint(t.artifactType, 56, 640, 820, 60, 14, "white")])] },
  { id: "fp-lead-magnet-guide", artifactType: "lead_magnet", label: "Checklist guide", description: "A cover, an icon-row checklist page and a next-step page with a QR.", size: "letter",
    pages: (t, z) => {
      const im = () => pImprint(t.artifactType, z)
      return [
        page("Cover", [shp("Top", "rect", 0, 0, 612, 430, "brand:primary"), logo(36, 36, 140, 60), eyebrow("Free guide", 36, 150, 400, 12, "white"), txt("Title", "The before-you-move checklist", 36, 176, 540, 120, 40, { bold: true, color: "white" }), shp("Band", "band", 0, 380, 612, 110, "brand:accent"), txt("Subtitle", "Practical steps, in order, with nothing to buy.", 36, 520, 540, 40, 16, { color: "muted" }), im()]),
        page("Checklist", [eyebrow("Step by step", 36, 40, 400, 10), txt("Heading", "Work through these in order", 36, 58, 540, 40, 26, { bold: true, color: "brand:primary" }), ...iconRows([["calendar", "Pick your window", "Decide the months that work for you."], ["box", "Sort and pack", "Start with rooms you use least."], ["tools", "Small fixes", "Note what needs a repair before photos."], ["camera", "Photo-ready", "Clear surfaces and open the blinds."], ["key", "Hand-over", "List keys, codes and manuals to pass on."]], 36, 120, 540, 96, 52), im()]),
        page("Next step", [eyebrow("Your next step", 36, 40, 400, 10), txt("Heading", "Talk it through with a person", 36, 58, 540, 40, 26, { bold: true, color: "brand:primary" }), ...contactBlock(36, 130, 300, 13), qr(420, 130, 150), im()]),
      ]
    } },
  { id: "fp-open-house-sign", artifactType: "open_house_sign", label: "Open-house sign", description: "A large OPEN HOUSE headline, the day and time, the address and your logo — readable from the street.", size: "sign_18x24",
    pages: (t, z) => [page("Sign", [shp("Top band", "rect", 0, 0, 1296, 520, "brand:primary"), txt("Headline", "OPEN HOUSE", 80, 150, 1136, 220, 180, { bold: true, color: "white", align: "center" }), txt("When", "Saturday 1–4 pm", 80, 620, 1136, 140, 110, { bold: true, color: "brand:primary", align: "center" }), fld("Address", "listing.address", 80, 820, 1136, 120, 80, { align: "center" }), shp("Arrow band", "band", 0, 1040, 1296, 260, "brand:accent"), logo(448, 1310, 400, 160), imprint(t.artifactType, 80, 1520, 1136, 150, 22)])] },
  { id: "fp-cma-slides", artifactType: "cma_slides", label: "Market analysis slides", description: "Title, recent sales and the range slides — the CMA disclaimer rides every slide's imprint.", size: "slide_16x9",
    pages: (t, z) => {
      const im = () => imprint(t.artifactType, 48, 630, 1184, 74, 14)
      return [
        page("Title", [shp("Band", "rect", 0, 0, 1280, 300, "brand:primary"), eyebrow("Market analysis", 72, 96, 600, 20, "white"), fld("Address", "listing.address", 72, 130, 1100, 80, 52, { bold: true, color: "white" }), fld("Prepared by", "agent.name", 72, 360, 800, 40, 28), logo(1000, 340, 200, 80), im()]),
        page("Recent sales", [eyebrow("Recent nearby sales", 72, 64, 800, 18), txt("Heading", "Sales like yours", 72, 96, 1000, 70, 44, { bold: true, color: "brand:primary" }), txt("Sales", "Address · sold date · price · beds/baths · source\nAddress · sold date · price · beds/baths · source\nAddress · sold date · price · beds/baths · source", 72, 200, 1136, 300, 24, { lineHeight: 1.8 }), im()]),
        page("Range", [eyebrow("What it suggests", 72, 64, 800, 18), txt("Heading", "A range to discuss together", 72, 96, 1000, 70, 44, { bold: true, color: "brand:primary" }), txt("Range note", "State the range only from the analysis, with its date and sources. Discuss it in person.", 72, 200, 1000, 160, 26, { color: "muted" }), im()]),
      ]
    } },
  { id: "fp-buyer-consult", artifactType: "buyer_presentation", label: "Buyer consultation slides", description: "Welcome, how the search works, what to have ready — buyer content only, no seller pricing.", size: "slide_16x9",
    pages: (t, z) => {
      const im = () => imprint(t.artifactType, 48, 652, 1184, 52, 14)
      return [
        page("Welcome", [photo("Photo", 640, 0, 640, 720), eyebrow("Buyer consultation", 72, 120, 520, 18), txt("Title", "Finding the right home, step by step", 72, 156, 520, 220, 50, { bold: true, color: "brand:primary" }), fld("Agent", "agent.name", 72, 420, 520, 40, 26), im()]),
        page("How it works", [eyebrow("How the search works", 72, 64, 800, 18), ...iconRows([["pin", "Where", "The areas you are open to."], ["tag", "Budget", "Set with your lender, not by us."], ["calendar", "Timing", "When you need to move."]], 72, 140, 1100, 140, 90), im()]),
        page("Ready", [eyebrow("Have these ready", 72, 64, 800, 18), ...iconRows([["mail", "Pre-approval letter", "From the lender you choose."], ["check", "Must-haves list", "What you cannot do without."]], 72, 140, 1100, 160, 90), ...contactBlock(820, 420, 400, 18), im()]),
      ]
    } },
  { id: "fp-infographic-glance", artifactType: "infographic", label: "At-a-glance infographic", description: "Four stat tiles with a source line each, sized for a portrait social post.", size: "portrait_1080x1350",
    pages: (t, z) => [page("Infographic", [
      shp("Header", "rect", 0, 0, 1080, 300, "brand:primary"), eyebrow("This month", 64, 80, 800, 30, "white"), txt("Title", "Your area at a glance", 64, 124, 952, 120, 68, { bold: true, color: "white" }),
      ...[0, 1, 2, 3].flatMap((i) => { const x = 64 + (i % 2) * 488, y = 360 + Math.floor(i / 2) * 340; return [shp(`Tile ${i + 1}`, "rect", x, y, 464, 300, "paper", { radius: 18 }), txt(`Figure ${i + 1}`, "—", x + 32, y + 40, 400, 110, 90, { bold: true, color: "brand:primary" }), txt(`Label ${i + 1}`, "What the figure measures", x + 32, y + 170, 400, 50, 28), txt(`Source ${i + 1}`, "Source and date", x + 32, y + 230, 400, 40, 22, { color: "muted" })] }),
      logo(64, 1060, 220, 80), imprint(t.artifactType, 64, 1170, 952, 120, 18),
    ])] },
  { id: "fp-email-header", artifactType: "email_header", label: "Email header", description: "A brand header with your logo and name for the top of an email; the imprint sits on the band below.", size: "email_header_600x200",
    pages: (t, z) => [page("Header", [shp("Band", "rect", 0, 0, 600, 200, "brand:primary"), shp("Wave", "band", 0, 70, 600, 30, "brand:accent"), logo(24, 14, 120, 48), fld("Brand", "brand.display_name", 160, 22, 420, 30, 22, { bold: true, color: "white" }), imprint(t.artifactType, 16, 100, 568, 92, 14, "white")])] },
  // ── THE SELLER BOX KIT (OC-30) — seven pieces, each with a QR to the seller's digital kit ────────────────────────────────
  { id: "fp-box-pre-listing-presentation", artifactType: "pre_listing_presentation", label: "Pre-listing presentation", description: "Cover, welcome, meet your agent, the process, then pricing, preparation, marketing, showings, offers, closing and money explained one page at a time, a plan to fill in together and the QR to the digital kit.", size: "letter", author: DESIGN_TEMPLATE_AUTHOR_Y2,
    pages: (t, z) => {
      const im = () => pImprint(t.artifactType, z)
      const chapters = PRESENTATION_SECTION_KEYS.map((k, i) => teachPage(t, z, copyOf(k), i + 1))
      return [
        page("Cover", [logo(206, 60, 200, 80), txt("Title", "Your pre-listing plan", 36, 200, 540, 60, 40, { bold: true, color: "brand:primary" }), txt("Subtitle", "Built around your goals and your home", 36, 262, 540, 30, 16, { color: "brand:accent" }), photo("Agent or home photo", 166, 320, 280, 280, { mask: "circle" }), shp("Footer band", "rect", 0, 630, 612, 70, "brand:primary"), fld("Agent", "agent.name", 36, 650, 300, 30, 18, { color: "white" }), im()]),
        page("Welcome", [shp("Top bar", "rect", 0, 0, 612, 12, "brand:primary"), eyebrow("Welcome", 36, 48, 300, 10), txt("Heading", "We start with you", 36, 66, 540, 44, 30, { color: "brand:primary" }), txt("Subheading", "A plan, not a pitch.", 36, 116, 540, 24, 13, { color: "brand:accent" }), ...card("Your goals", "Timing, price expectations and what success means to you — in your words.", 36, 170, 540, 110, 12), ...card("Your options", "The choices in front of you and their trade-offs, before anything is signed.", 36, 300, 540, 110, 12), ...card("Your next step", "A short questionnaire so our meeting is about your home, not general talk.", 36, 430, 540, 110, 12), im()]),
        agentTeamFront(t, z),
        page("Process", [shp("Top bar", "rect", 0, 0, 612, 12, "brand:primary"), eyebrow("How it works", 36, 48, 300, 10), txt("Heading", "From today to the closing table", 36, 66, 540, 44, 28, { color: "brand:primary" }), ...iconRows([["home", "Understand the home", "Its story, its updates, what a buyer will ask."], ["tag", "Price it with evidence", "Recent nearby sales and today's competition."], ["camera", "Prepare and present", "Repairs, staging and photography."], ["calendar", "Market and show", "Launch, showings and feedback."], ["key", "Negotiate and close", "Offers, inspections and the hand-over."]], 36, 130, 540, 96, 50), im()]),
        ...chapters,
        page("Your plan", [shp("Top bar", "rect", 0, 0, 612, 12, "brand:primary"), eyebrow("Consultation", 36, 48, 300, 10), txt("Heading", "Your plan, filled in together", 36, 66, 540, 44, 28, { color: "brand:primary" }), txt("Subheading", "We complete this page at our meeting. Nothing on it is decided before then.", 36, 116, 540, 24, 13, { color: "brand:accent" }), ...writeIns(["Target date to list", "Price range we agree on", "Work to finish before photos", "Next actions, and who does each", "Questions to answer before you decide"], 36, 170, 540, 100), im()]),
        page("Next step", [shp("Top bar", "rect", 0, 0, 612, 12, "brand:primary"), eyebrow("Your next step", 36, 48, 300, 10), txt("Heading", "See your plan online", 36, 66, 540, 44, 28, { color: "brand:primary" }), txt("Body", "Scan the code to open the same plan as this box, with each short video and its words.", 36, 120, 300, 90, 13, { lineHeight: 1.45 }), qr(400, 110, 150), ...contactBlock(36, 260, 340, 13), im()]),
      ]
    } },
  { id: "fp-box-seller-discovery", artifactType: "seller_discovery", label: "Seller discovery", description: "A cover with a QR to answer online, and six pages of questions with write-in lines (goals, the home, systems, ownership, insurance and money, what stays and marketing), so the meeting starts from the seller's own answers.", size: "letter", author: DESIGN_TEMPLATE_AUTHOR_Y2,
    pages: (t, z) => {
      const im = () => pImprint(t.artifactType, z)
      const q = (label: string, y: number): L[] => [txt(`Question: ${label}`, label, 36, y, 540, 22, 13, { bold: true, color: "brand:primary" }), shp(`Line 1: ${label}`, "rule", 36, y + 46, 540, 0.8, "muted"), shp(`Line 2: ${label}`, "rule", 36, y + 76, 540, 0.8, "muted")]
      return [
        page("Cover", [shp("Band", "band", 0, 0, 612, 240, "brand:primary", { flip: true }), logo(36, 40, 150, 60), txt("Title", "Getting to know your home and your goals", 36, 290, 540, 100, 34, { bold: true, color: "brand:primary" }), txt("Prepared for", "Prepared for: ", 36, 410, 540, 26, 14), fld("Agent", "agent.name", 36, 460, 400, 26, 16, { color: "brand:accent" }), txt("QR caption", "Prefer to answer online? Scan the code. Your answers update your plan.", 36, 590, 400, 44, 13, { color: "muted", lineHeight: 1.3 }), qr(468, 560, 108), im()]),
        page("Your goals", [eyebrow("Your goals", 36, 40, 300, 10), ...q("What would make this sale a success for you?", 70), ...q("When would you ideally like to move?", 170), ...q("Have you found your next home?", 270), ...q("What concerns you most about selling?", 370), im()]),
        page("Your home", [eyebrow("Your home", 36, 40, 300, 10), ...q("What do you love most about the home?", 70), ...q("What has been updated, and roughly when?", 170), ...q("Is there anything a buyer should know?", 270), ...q("Pets, access or association rules to plan around?", 370), im()]),
        page("Systems", [eyebrow("Systems and condition", 36, 40, 300, 10), ...q("Roof: about what year, and is there a receipt?", 70), ...q("Heating and air, water heater: about what year?", 170), ...q("Known repairs, leaks or past water damage?", 270), ...q("Permits for past work?", 370), txt("Note", "This does not replace the disclosures your state requires.", 36, 480, 540, 20, 10, { color: "muted" }), im()]),
        page("Ownership", [eyebrow("Ownership and association", 36, 40, 300, 10), ...q("Everyone named on the deed", 70), ...q("Association name, contact and approval rules", 170), ...q("Leases, liens or equipment contracts (such as solar)", 270), ...q("Flood zone and insurance claims, if you know them", 370), im()]),
        page("Money", [eyebrow("Your financial picture", 36, 40, 300, 10), txt("Note", "Estimates only. Please do not write account numbers here.", 36, 56, 540, 20, 11, { color: "brand:accent" }), ...q("Lender for each loan on the home", 90), ...q("What do you need the sale to cover?", 190), ...q("Credits or repairs you would consider offering", 290), ...q("Your timing for the move", 390), im()]),
        page("Stays and marketing", [eyebrow("What stays, and how it is shown", 36, 40, 300, 10), ...q("Appliances and fixtures that stay", 70), ...q("Items you plan to take with you", 170), ...q("Rooms or items to keep out of photos", 270), ...q("Open houses: yes, no or ask me first", 370), im()]),
      ]
    } },
  { id: "fp-box-lid", artifactType: "vip_pre_listing_experience_lid", label: "Pre-listing box lid", description: "The box lid: your logo, a large title, who it is prepared for, the address and a QR to the digital kit.", size: "box_lid_12x9",
    pages: (t, z) => [page("Lid", [shp("Corner", "ellipse", 640, -160, 360, 360, "brand:secondary", { opacity: 0.45 }), shp("Top band", "rect", 0, 0, 864, 24, "brand:primary"), logo(332, 50, 200, 90), txt("Title", "Your home. Your next chapter.", 60, 190, 744, 70, 52, { color: "brand:primary" }), eyebrow("Your pre-listing experience", 60, 276, 744, 18), shp("Rule", "rule", 60, 330, 744, 2, "brand:accent"), txt("Prepared for", "Prepared for: ", 60, 350, 560, 34, 22), fld("Address", "listing.address", 60, 392, 560, 34, 22), qr(684, 360, 120), fld("Agent", "agent.name", 60, 470, 500, 26, 16, { color: "muted" }), imprint(t.artifactType, 60, 540, 744, 60, 9)])] },
  { id: "fp-box-home-description", artifactType: "home_description_brochure", label: "Home description brochure", description: "An eight-page booklet that tells the home's story: cover photo, the rooms, the facts from the listing, the updates, inside and outside, the area and a notes page.", size: "half_letter", author: DESIGN_TEMPLATE_AUTHOR_Y2,
    pages: (t, z) => {
      const im = () => pImprint(t.artifactType, z, 6)
      return [
        page("Cover", [photo("Cover photo", 0, 0, 396, 380), shp("Band", "band", 0, 320, 396, 100, "brand:primary"), fld("Address", "listing.address", 30, 430, 336, 50, 20, { bold: true, color: "brand:primary" }), fld("City", "listing.city_state", 30, 484, 336, 20, 11, { color: "muted" }), logo(30, 516, 110, 30), im()]),
        page("The rooms", [eyebrow("The rooms", 30, 36, 300, 9), txt("Heading", "How the home lives", 30, 52, 336, 34, 20, { bold: true, color: "brand:primary" }), photo("Room photo", 30, 96, 336, 190), txt("Body", "Walk the reader through the main rooms in the order a visitor sees them.", 30, 296, 336, 200, 11, { lineHeight: 1.5 }), im()]),
        page("Updates", [eyebrow("Updates", 30, 36, 300, 9), txt("Heading", "What has been done", 30, 52, 336, 34, 20, { bold: true, color: "brand:primary" }), ...iconRows([["tools", "Update", "What and when, as the seller recorded it."], ["tools", "Update", "What and when, as the seller recorded it."], ["tools", "Update", "What and when, as the seller recorded it."]], 30, 100, 336, 84, 40), im()]),
        page("Highlights", [eyebrow("Property highlights", 30, 36, 300, 9), txt("Heading", "The facts", 30, 52, 336, 34, 20, { bold: true, color: "brand:primary" }), ico("tag", 30, 104, 22), fld("Price", "listing.price", 62, 106, 300, 20, 14, { bold: true }), ico("home", 30, 140, 22), fld("Beds", "listing.beds", 62, 142, 300, 20, 13), ico("star", 30, 176, 22), fld("Baths", "listing.baths", 62, 178, 300, 20, 13), ico("box", 30, 212, 22), fld("Square feet", "listing.sqft", 62, 214, 300, 20, 13), photo("Feature photo", 30, 260, 336, 220), im()]),
        page("Inside", [eyebrow("Inside the home", 30, 36, 300, 9), txt("Heading", "Room by room", 30, 52, 336, 34, 20, { bold: true, color: "brand:primary" }), ...writeIns(["Kitchen and dining", "Primary bedroom and bath", "Other bedrooms and bathrooms", "Flooring and recent updates"], 30, 100, 336, 96, 11), im()]),
        page("Outside", [eyebrow("Outdoor living", 30, 36, 300, 9), txt("Heading", "Beyond the back door", 30, 52, 336, 34, 20, { bold: true, color: "brand:primary" }), ...writeIns(["Lot and landscaping", "Porch, patio or pool", "Parking and storage", "Other improvements"], 30, 100, 336, 96, 11), im()]),
        page("The area", [eyebrow("The area", 30, 36, 300, 9), txt("Heading", "Around the home", 30, 52, 336, 34, 20, { bold: true, color: "brand:primary" }), txt("Body", "Parks, shops and routes nearby, with distances a buyer can check.", 30, 96, 336, 200, 11, { lineHeight: 1.5 }), qr(138, 330, 120), im()]),
        page("Notes", [eyebrow("Your notes", 30, 36, 300, 9), txt("Heading", "For your walk-through", 30, 52, 336, 34, 20, { bold: true, color: "brand:primary" }), ...writeIns(["Favorite features", "Questions about the property", "Information to request"], 30, 100, 336, 110, 11), ...contactBlock(30, 440, 336, 9), im()]),
      ]
    } },
  { id: "fp-box-prep-trifold", artifactType: "prep_your_home_brochure", label: "Prep your home to sell", description: "A tri-fold: a cover with a curved band, a welcome and contact panel, and an icon-row checklist inside.", size: "trifold_letter",
    pages: (t, z) => [
      page("Outside", [
        shp("Left tint", "rect", 0, 0, 264, 612, "paper"), txt("Back panel", "Keep this guide handy as you get ready — each step makes the home easier for a buyer to picture as theirs.", 26, 80, 212, 140, 12, { lineHeight: 1.45 }), qr(62, 250, 140), txt("QR caption", "Scan for your full plan online", 26, 400, 212, 30, 10, { align: "center", color: "muted" }),
        logo(296, 40, 200, 70), eyebrow("Welcome", 290, 140, 212, 10), txt("Welcome", "Selling starts well before the sign goes up. This guide walks through the preparation that buyers notice most.", 290, 160, 212, 140, 12, { lineHeight: 1.45 }), ...contactBlock(290, 320, 212, 10),
        shp("Cover band top", "band", 528, 0, 264, 130, "brand:primary", { flip: true }), txt("Cover title", "Preparing your home to sell", 552, 160, 220, 110, 28, { bold: true, color: "brand:primary" }), shp("Cover ribbon", "rect", 540, 284, 252, 60, "brand:primary"), txt("Cover subtitle", "A step-by-step guide", 552, 300, 228, 30, 15, { color: "white" }), photo("Cover photo", 528, 360, 264, 252),
        imprint(t.artifactType, 18, 520, 228, 74, 6.5),
      ]),
      // THE INSIDE IS THREE PANELS (owner, 2026-12-11): each panel stands alone — its own label, heading and two steps — so no
      // word crosses a crease, and the fine print sits whole on the third panel (it once ran 756 pt across both folds).
      page("Inside", [
        ...([["Before we list", "Clear and clean", 0], ["Inside and out", "Fix and freshen", 1], ["Last steps", "Ready for buyers", 2]] as const).flatMap(([label, head, n]) => {
          const x = 22 + n * 264
          const icons = [["box", "sparkle"], ["home", "tools"], ["camera", "key"]] as const
          return [eyebrow(label, x, 36, 220, 11), txt(`Heading ${n + 1}`, head, x, 56, 220, 36, 22, { bold: true, color: "brand:primary" }),
            ...iconRows(PREP_STEPS.slice(n * 2, n * 2 + 2).map((st, i): [DesignIcon, string, string] => [icons[n][i], st.title, st.text]), x, 116, 220, 104, 44),
            shp(`Panel rule ${n + 1}`, "rule", x, 336, 60, 2, "brand:accent"),
            ...(n === 0 ? card("A box for each room", "Pack what can go early, so each room shows its size and a buyer can picture their own things in it.", x, 356, 220, 110, 12)
              : n === 1 ? card("Keep the receipts", "A short list of repairs and updates, with dates, helps a buyer trust what they see.", x, 356, 220, 110, 12)
              : [eyebrow("Questions along the way?", x, 352, 220, 10), ...contactBlock(x, 374, 220, 10)])]
        }),
        imprint(t.artifactType, 546, 520, 228, 74, 6.5)]),
    ] },
  { id: "fp-box-just-listed-postcard", artifactType: "just_listed_postcard", label: "Just listed postcard", description: "Front: photo, JUST LISTED and the address. Back: the facts from the listing, your contact block and a QR.", size: "postcard_6x9",
    pages: (t, z) => [
      page("Front", [photo("Photo", 0, 0, 648, 432), shp("Band", "band", 0, 280, 648, 152, "brand:primary"), eyebrow("Just listed", 30, 326, 400, 14, "white"), fld("Address", "listing.address", 30, 348, 588, 30, 24, { bold: true, color: "white" }), imprint(t.artifactType, 30, 386, 588, 36, 6, "white")]),
      page("Back", [fld("Price", "listing.price", 30, 30, 290, 30, 22, { bold: true, color: "brand:primary" }), fld("Beds", "listing.beds", 30, 70, 140, 18, 12), fld("Baths", "listing.baths", 30, 92, 140, 18, 12), fld("Square feet", "listing.sqft", 30, 114, 200, 18, 12), ...contactBlock(30, 150, 290, 10), txt("Neighbor note", "Curious what a new listing nearby means for your own home? Ask for a conversation. There is no obligation.", 30, 226, 300, 60, 10, { lineHeight: 1.35 }), qr(230, 30, 80), shp("Mailing panel", "rect", 360, 120, 270, 170, null, { stroke: "muted", strokeWidth: 0.8 }), txt("Mailing note", "Mailing panel — keep clear for the address and postage.", 370, 130, 250, 30, 8, { color: "muted" }), imprint(t.artifactType, 30, 330, 588, 72, 6.5)]),
    ] },
  { id: "fp-box-just-listed-sign", artifactType: "just_listed_sign", label: "Just listed sign", description: "A 24×18 in yard sign: JUST LISTED, your logo and phone, and a large QR to the listing.", size: "sign_24x18",
    pages: (t, z) => [page("Sign", [shp("Band", "rect", 0, 0, 1728, 420, "brand:primary"), txt("Headline", "JUST LISTED", 90, 110, 1548, 220, 190, { bold: true, color: "white", align: "center" }), logo(90, 520, 500, 200), fld("Phone", "agent.phone", 90, 780, 900, 120, 100, { bold: true, color: "brand:primary" }), fld("Agent", "agent.name", 90, 920, 900, 80, 60), qr(1240, 480, 400), imprint(t.artifactType, 90, 1110, 1548, 130, 20)])] },
  // ── ROUND Y (lane Y2; owner 2026-12-09 point 3) — the box inserts, the guides, the buyer's digital worksheet, the newsletter ──
  { id: "fp-box-welcome-note", artifactType: "welcome_note", label: "Welcome note", description: "A one-page letter for the top of the box: your logo, a note from you, what is inside and what happens at the meeting, your contact details and a QR to the digital kit.", size: "letter", author: DESIGN_TEMPLATE_AUTHOR_Y2,
    pages: (t, z) => [page("Note", [
      shp("Side rule", "rect", 0, 0, 14, 792, "brand:primary"), logo(36, 40, 160, 60),
      eyebrow("Welcome", 36, 128, 300, 11),
      fld("Heading", "agent.name", 36, 148, 540, 40, 28, { prefix: "A note from ", bold: true, color: "brand:primary" }),
      shp("Rule", "rule", 36, 196, 80, 2.5, "brand:accent"),
      txt("Letter", "Thank you for asking me to help you plan the sale of your home. Selling a home is a personal decision, and this plan starts from what you have told me so far.\n\nInside you will find your pre-listing presentation, a short questionnaire about the home, an introduction to who will work with you and a guide to preparing for photos. Read them when it suits you, and answer the questions only as far as you are comfortable.\n\nWhen we meet, we will go through your timing, the home itself, how buyers will find it and what selling could mean for you financially. Nothing is decided until you decide it.\n\nWith thanks,", 36, 220, 540, 300, 12.5, { lineHeight: 1.5 }),
      fld("Signature", "agent.name", 36, 540, 300, 30, 20, { bold: true, color: "brand:primary" }),
      fld("License", "agent.license", 36, 574, 300, 16, 10, { color: "muted" }),
      ico("phone", 36, 604, 16), fld("Phone", "agent.phone", 60, 605, 260, 16, 11),
      ico("globe", 36, 630, 16), fld("Website", "brand.website", 60, 631, 260, 16, 11),
      qr(470, 560, 100), txt("QR caption", "Scan to open your plan online", 440, 664, 150, 26, 9, { align: "center", color: "muted" }),
      pImprint(t.artifactType, z),
    ])] },
  { id: "fp-agent-team-brochure", artifactType: "agent_team_brochure", label: "Agent and team brochure", description: "Two pages for the box or the presentation folder: you, your License # and brokerage, how decisions are made, who does what, and what a client can expect — with a QR.", size: "letter", author: DESIGN_TEMPLATE_AUTHOR_Y2,
    pages: (t, z) => [agentTeamFront(t, z), agentTeamBack(t, z)] },
  { id: "fp-property-showcase", artifactType: "property_showcase", label: "Property showcase", description: "A one-page showcase: the address and price from the listing, a large photo, beds, baths and square feet, three highlights a buyer can verify, a short description, your contact block and a QR.", size: "letter", author: DESIGN_TEMPLATE_AUTHOR_Y2,
    pages: (t, z) => [page("Showcase", [
      eyebrow("Property showcase", 36, 32, 300, 10), txt("Kicker", "Just listed", 36, 48, 300, 40, 30, { bold: true, color: "brand:primary" }),
      fld("Address", "listing.address", 36, 92, 380, 26, 18, { bold: true }), fld("City", "listing.city_state", 36, 120, 380, 18, 11, { color: "muted" }),
      fld("Price", "listing.price", 376, 96, 200, 30, 22, { bold: true, color: "brand:primary", align: "right" }),
      photo("Lead photo", 36, 150, 540, 300),
      shp("Fact bar", "rect", 36, 462, 540, 44, "paper"),
      ico("home", 52, 473, 22), fld("Beds", "listing.beds", 80, 476, 120, 18, 12),
      ico("star", 230, 473, 22), fld("Baths", "listing.baths", 258, 476, 120, 18, 12),
      ico("tag", 400, 473, 22), fld("Square feet", "listing.sqft", 428, 476, 140, 18, 12),
      eyebrow("Three highlights", 36, 522, 300, 10),
      txt("Highlight 1", "A feature a buyer can see and verify, such as an updated kitchen, with its year.", 36, 540, 330, 30, 10.5, { lineHeight: 1.35 }),
      txt("Highlight 2", "A second feature, such as the lot, the layout or the light, in plain words.", 36, 574, 330, 30, 10.5, { lineHeight: 1.35 }),
      txt("Highlight 3", "A third feature, such as storage, parking or outdoor space.", 36, 608, 330, 30, 10.5, { lineHeight: 1.35 }),
      txt("Description", "Describe the home in two sentences a buyer can check against the photos and the facts above.", 36, 646, 330, 40, 10.5, { color: "muted", lineHeight: 1.35 }),
      ...contactBlock(390, 530, 186, 9), qr(476, 610, 90),
      pImprint(t.artifactType, z),
    ])] },
  { id: "fp-seller-guide", artifactType: "seller_guide", label: "Seller guide", description: "A 24-page guide for sellers: a cover, contents, nineteen one-page chapters from first goals to moving day, a prep checklist, a goals worksheet and a back page with your contact block and QR.", size: "letter", author: DESIGN_TEMPLATE_AUTHOR_Y2,
    pages: (t, z) => {
      const im = () => pImprint(t.artifactType, z)
      return [
        page("Cover", [shp("Cover field", "rect", 0, 0, 612, 470, "brand:primary"), logo(36, 36, 150, 60), eyebrow("Seller guide", 36, 186, 400, 12, "white"),
          txt("Title", "Selling your home, step by step", 36, 210, 540, 110, 40, { bold: true, color: "white", lineHeight: 1.1 }),
          shp("Cover band", "band", 0, 410, 612, 120, "brand:accent"),
          txt("Subtitle", "What happens, in what order, and what you decide at each step.", 36, 548, 540, 40, 15, { color: "muted" }),
          fld("Agent", "agent.name", 36, 620, 360, 26, 16, { bold: true, color: "brand:primary" }), fld("Brand", "brand.display_name", 36, 648, 360, 18, 11, { color: "muted" }), im()]),
        contentsPage(t, z, SELLER_SECTIONS, ["Your prep checklist", "Your goals worksheet"]),
        ...SELLER_SECTIONS.map((sec, i) => teachPage(t, z, sec, i + 1)),
        page("Prep checklist", [shp("Top bar", "rect", 0, 0, 612, 12, "brand:primary"), eyebrow("Worksheet", 36, 44, 300, 10), txt("Heading", "Your prep checklist", 36, 62, 540, 40, 28, { bold: true, color: "brand:primary" }),
          ...PREP_STEPS.flatMap((x, i) => [shp(`Box ${i + 1}`, "rect", 36, 130 + i * 84, 18, 18, null, { stroke: "brand:primary", strokeWidth: 1.2 }), txt(`Step ${i + 1}`, x.title, 66, 128 + i * 84, 500, 22, 14, { bold: true, color: "brand:primary" }), txt(`Detail ${i + 1}`, x.text, 66, 152 + i * 84, 500, 20, 11, { color: "muted" })]), im()]),
        page("Goals worksheet", [shp("Top bar", "rect", 0, 0, 612, 12, "brand:primary"), eyebrow("Worksheet", 36, 44, 300, 10), txt("Heading", "Your goals worksheet", 36, 62, 540, 40, 28, { bold: true, color: "brand:primary" }),
          ...writeIns(["When do you need to move?", "Is your next home secured?", "What must the sale cover?", "What would make this sale a success?", "What worries you most?", "Questions for your agent"], 36, 120, 540, 96), im()]),
        page("Back", [shp("Back field", "rect", 0, 0, 612, 300, "brand:primary"), txt("Back title", "Questions at any step? Ask a person.", 36, 110, 540, 80, 30, { bold: true, color: "white" }), ...contactBlock(36, 340, 330, 13), qr(420, 340, 150), fld("License", "agent.license", 36, 470, 330, 18, 10, { color: "muted" }), logo(36, 560, 160, 60), im()]),
      ]
    } },
  { id: "fp-buyer-guide", artifactType: "buyer_guide", label: "Buyer guide", description: "A guide for buyers: a cover, contents, sixteen one-page chapters from representation to the first months of owning, three worksheets (home search, budget, tour and compare) and a back page with your contact block and QR.", size: "letter", author: DESIGN_TEMPLATE_AUTHOR_Y2,
    pages: (t, z) => {
      const im = () => pImprint(t.artifactType, z)
      const cols = ["Home A", "Home B", "Home C"]
      return [
        page("Cover", [photo("Cover photo", 0, 0, 612, 420), shp("Cover band", "band", 0, 360, 612, 130, "brand:primary"), eyebrow("Buyer guide", 36, 400, 400, 12, "white"),
          txt("Title", "Buying a home, with a plan", 36, 500, 540, 90, 38, { bold: true, color: "brand:primary", lineHeight: 1.1 }),
          txt("Subtitle", "Representation, money, the search, the offer and closing, one step at a time.", 36, 596, 540, 40, 14, { color: "muted" }),
          fld("Agent", "agent.name", 36, 650, 300, 24, 15, { bold: true, color: "brand:primary" }), logo(430, 640, 146, 54), im()]),
        contentsPage(t, z, BUYER_SECTIONS, ["Your home search worksheet", "Your budget worksheet", "Tour and compare"]),
        ...BUYER_SECTIONS.map((sec, i) => teachPage(t, z, sec, i + 1)),
        page("Search worksheet", [shp("Top bar", "rect", 0, 0, 612, 12, "brand:primary"), eyebrow("Worksheet", 36, 44, 300, 10), txt("Heading", "Your home search worksheet", 36, 62, 540, 40, 28, { bold: true, color: "brand:primary" }), ...writeIns(BUYER_PLANNING_ROWS, 36, 120, 540, 110), im()]),
        page("Budget worksheet", [shp("Top bar", "rect", 0, 0, 612, 12, "brand:primary"), eyebrow("Worksheet", 36, 44, 300, 10), txt("Heading", "Your budget worksheet", 36, 62, 540, 40, 28, { bold: true, color: "brand:primary" }),
          txt("Note", "Fill this in with your lender. Your own comfort, not the approval amount, sets the number.", 36, 104, 540, 20, 11, { color: "brand:accent" }),
          ...writeIns(["Monthly payment you are comfortable with", "Property taxes, insurance and dues each month", "Cash for the down payment and closing costs", "Cash to keep in reserve after closing", "Lender and loan program"], 36, 140, 540, 104), im()]),
        page("Tour and compare", [shp("Top bar", "rect", 0, 0, 612, 12, "brand:primary"), eyebrow("Worksheet", 36, 44, 300, 10), txt("Heading", "Tour and compare", 36, 62, 540, 40, 28, { bold: true, color: "brand:primary" }),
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
        page("Title", [shp("Right field", "rect", 720, 0, 560, 720, "brand:primary"), photo("Agent photo", 860, 150, 280, 280, { mask: "circle" }), logo(880, 520, 240, 80),
          eyebrow("Buyer consultation", 72, 150, 600, 20), txt("Title", "Your home search, planned together", 72, 186, 600, 200, 52, { bold: true, color: "brand:primary", lineHeight: 1.1 }),
          shp("Rule", "rule", 72, 410, 120, 3, "brand:accent"), fld("Agent", "agent.name", 72, 436, 600, 40, 26), fld("License", "agent.license", 72, 480, 600, 24, 16, { color: "muted" }),
          imprint(t.artifactType, 48, 612, 640, 96, 14)]),
        page("Roadmap", [eyebrow("The roadmap", 72, 56, 800, 18), txt("Heading", "Five steps from today to the keys", 72, 84, 1100, 60, 40, { bold: true, color: "brand:primary" }),
          ...iconRows([["check", "Plan", "Your priorities, timing and representation, in writing."], ["tag", "Finance", "A budget you are comfortable with and a preapproval."], ["pin", "Search", "Saved searches, tours and an honest comparison."], ["mail", "Offer", "Price and terms built from evidence."], ["key", "Close", "Inspections, appraisal, title and the keys."]], 72, 160, 1100, 92, 64), im()]),
        ...BUYER_SECTIONS.map((sec, i) => slidePage(t, sec, i + 1)),
        page("Planning worksheet", [eyebrow("Planning worksheet", 72, 56, 800, 18), txt("Heading", "Your plan, in your words", 72, 84, 1100, 60, 40, { bold: true, color: "brand:primary" }), ...writeIns(BUYER_PLANNING_ROWS, 72, 170, 1136, 90, 22), im()]),
        page("Property comparison", [eyebrow("Property comparison", 72, 56, 800, 18), txt("Heading", "Comparing the homes you toured", 72, 84, 1100, 60, 40, { bold: true, color: "brand:primary" }),
          ...["Home A", "Home B", "Home C"].map((c, i) => txt(`Column ${c}`, c, 432 + i * 260, 160, 240, 30, 22, { bold: true, color: "brand:primary" })),
          ...BUYER_COMPARISON_ROWS.flatMap((r, i) => [txt(`Row ${i + 1}`, r, 72, 204 + i * 70, 340, 30, 18, { bold: true }), shp(`Row line ${i + 1}`, "rule", 72, 240 + i * 70, 1136, 1, "muted")]), im()]),
        page("Next step", [eyebrow("Your next step", 72, 56, 800, 18), txt("Heading", "Start your saved search today", 72, 84, 1100, 60, 40, { bold: true, color: "brand:primary" }), ...contactBlock(72, 200, 600, 22), qr(900, 180, 260), txt("QR caption", "Scan to start your search", 860, 450, 340, 30, 18, { align: "center", color: "muted" }), im()]),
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

/** A fresh empty layer of a kind, centred on the page (the editor's "Add" menu). */
export function newLayer(kind: "text" | "field" | "photo" | "shape" | "band" | "ellipse" | "icon" | "qr", size: DesignSize, existing: Set<string>): DesignLayer {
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
  }
}
