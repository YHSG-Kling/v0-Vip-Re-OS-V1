/**
 * lib/kernel/newsletter/section-types.ts
 *
 * CANONICAL newsletter section taxonomy. This file is the single source of
 * truth for what section TYPES exist across the platform. The 4 historical
 * vocabularies (Track A, Insider Edit, Template Builder, Legacy AI Writer)
 * all map into this taxonomy:
 *
 *   Track A           "intro|market_update|tips|listings|community|cta"
 *   Insider Edit      "hook|events|civic|deal|eats"
 *   Template Builder  "real_estate_tip|market_update|local_news|agent_feature|property_highlight"
 *   Legacy AI Writer  "hero|featured_listings|market_update|tips|testimonial|cta|custom"
 *
 *   →                 "agent_intro|market_update|new_listings|property_highlight|
 *                      local_news|local_event|neighborhood_spotlight|mortgage_rates|
 *                      tips|testimonial|community_eats|cta|custom"
 *
 * Generators write the canonical key into newsletter_sections.section_type
 * (m117 added the column + check constraint). The assembler uses the type for
 * (a) default ordering when order_index is unset, (b) rendering hints, and
 * (c) display labels in the Marketing Studio newsletter tab.
 */

export type NewsletterSectionType =
  | "agent_intro"
  | "market_update"
  | "new_listings"
  | "property_highlight"
  | "local_news"
  | "local_event"
  | "neighborhood_spotlight"
  | "mortgage_rates"
  | "tips"
  | "testimonial"
  | "community_eats"
  | "cta"
  | "custom"

export interface NewsletterSectionTypeDef {
  /** Canonical snake_case key — written into newsletter_sections.section_type. */
  key:           NewsletterSectionType
  /** UI display label — shown in the Marketing Studio newsletter tab. */
  label:         string
  /** Short description for the section's purpose (helper text). */
  description:   string
  /** Default sort weight for assembly when order_index is NULL on a row.
   *  Lower number = higher up in the rendered newsletter. */
  defaultOrder:  number
  /** Aliases — older string keys the generators may still write. The publisher
   *  normalizes these to the canonical key before persisting. */
  aliases:       string[]
  /** When true, the generator should pass the contact's contact_persona to
   *  the AI prompt so the copy lands in-register. */
  personaAware:  boolean
}

export const NEWSLETTER_SECTION_TYPES: Record<NewsletterSectionType, NewsletterSectionTypeDef> = {
  agent_intro: {
    key:           "agent_intro",
    label:         "Agent Intro",
    description:   "Opening note from the agent — sets the tone, frames the issue.",
    defaultOrder:  10,
    aliases:       ["intro", "hero", "agent_feature", "hook"],
    personaAware:  true,
  },
  market_update: {
    key:           "market_update",
    label:         "Market Update",
    description:   "Local market trends, stats, and what they mean for the recipient.",
    defaultOrder:  20,
    aliases:       ["market_trends", "market_stats"],
    personaAware:  true,
  },
  new_listings: {
    key:           "new_listings",
    label:         "New Listings",
    description:   "New on-market properties this issue. Persona-filtered: investors see investment-friendly listings, first-time buyers see starter homes.",
    defaultOrder:  30,
    aliases:       ["listings", "featured_listings"],
    personaAware:  true,
  },
  property_highlight: {
    key:           "property_highlight",
    label:         "Property Highlight",
    description:   "Single featured property — usually a flagship listing or an off-market opportunity.",
    defaultOrder:  35,
    aliases:       ["deal", "property_feature"],
    personaAware:  false,
  },
  local_news: {
    key:           "local_news",
    label:         "Local News",
    description:   "Community / neighborhood news — schools, infrastructure, civic updates.",
    defaultOrder:  40,
    aliases:       ["community"],
    personaAware:  false,
  },
  local_event: {
    key:           "local_event",
    label:         "Local Events",
    description:   "Curated upcoming events — open houses, farmer's markets, civic meetings.",
    defaultOrder:  45,
    aliases:       ["events"],
    personaAware:  false,
  },
  neighborhood_spotlight: {
    key:           "neighborhood_spotlight",
    label:         "Neighborhood Spotlight",
    description:   "Deep-dive on one neighborhood — development watch, zoning, amenities, comps.",
    defaultOrder:  50,
    aliases:       ["civic", "development_watch"],
    personaAware:  false,
  },
  mortgage_rates: {
    key:           "mortgage_rates",
    label:         "Mortgage Rates",
    description:   "Current rate update + what it means for borrowing power. Carries TRID-aware language.",
    defaultOrder:  55,
    aliases:       ["rates", "interest_rate_update"],
    personaAware:  true,
  },
  tips: {
    key:           "tips",
    label:         "Tips",
    description:   "Actionable advice — buyer prep, seller prep, homeownership how-to.",
    defaultOrder:  60,
    aliases:       ["real_estate_tip", "tip"],
    personaAware:  true,
  },
  testimonial: {
    key:           "testimonial",
    label:         "Client Testimonial",
    description:   "Quote / story from a past client — third-party social proof.",
    defaultOrder:  70,
    aliases:       [],
    personaAware:  false,
  },
  community_eats: {
    key:           "community_eats",
    label:         "Community & Eats",
    description:   "Local restaurant or café recommendation — lifestyle anchor.",
    defaultOrder:  80,
    aliases:       ["eats"],
    personaAware:  false,
  },
  cta: {
    key:           "cta",
    label:         "Call to Action",
    description:   "Single clear ask — book a consult, request a CMA, schedule a tour.",
    defaultOrder:  90,
    aliases:       [],
    personaAware:  true,
  },
  custom: {
    key:           "custom",
    label:         "Custom",
    description:   "Free-form section the generator could not classify. Renders by order_index alone.",
    defaultOrder:  100,
    aliases:       [],
    personaAware:  false,
  },
}

export const ALL_SECTION_TYPES: NewsletterSectionTypeDef[] =
  Object.values(NEWSLETTER_SECTION_TYPES)

/**
 * Normalize any historical / alias key to the canonical NewsletterSectionType.
 * Returns "custom" for unrecognized input — never throws, since the publisher
 * is best-effort and an unknown section type shouldn't block a send.
 */
export function normalizeSectionType(input: string | null | undefined): NewsletterSectionType {
  if (!input) return "custom"
  const lower = input.toLowerCase().trim()
  if (lower in NEWSLETTER_SECTION_TYPES) return lower as NewsletterSectionType
  for (const def of ALL_SECTION_TYPES) {
    if (def.aliases.includes(lower)) return def.key
  }
  return "custom"
}

export function defaultOrderFor(type: string | null | undefined): number {
  return NEWSLETTER_SECTION_TYPES[normalizeSectionType(type)].defaultOrder
}

// TOMBSTONE (orphan tranche 4): displayLabelFor deleted. Its whole body was
// `NEWSLETTER_SECTION_TYPES[normalizeSectionType(type)].label` — both halves are
// live survivors in this file (normalizeSectionType is wired via assemble.ts and
// template-blueprint.ts, and the template builder reads each def's .label off
// ALL_SECTION_TYPES directly).

// ═════════════════════════════════════════════════════════════════════════════
// WAVE 159 (round Z, lane ZN — gates Z07 / Z08 / Z17): THE EDITORIAL RECORD a stored issue carries.
//
// The PRODUCER is lib/kernel/newsletter/section-planner.ts (chooseIssueThesis, marketPulseFrom, the event / listing / Q&A
// cards — all from verified rows, stamped server-side by the creator; a browser's copy never supplies one). The CONSUMER is
// lib/kernel/newsletter/assemble.ts (the editorial layout). The shapes live HERE, beside the taxonomy both already import, so
// the assembler takes on no new module edge. Every figure is a structured value with its window and source — the layout
// renders figures from THIS record, never from model prose.
// ═════════════════════════════════════════════════════════════════════════════

export const EDITORIAL_RECORD_FORMAT = "newsletter_editorial_v1" as const

export type EditorialThesisKey =
  | "supply_shift" | "pricing_questions" | "reading_pending" | "buying_power" | "equity_without_a_number"
  | "sequence_sell_buy" | "first_home_path" | "community_question" | "investor_numbers" | "approved_educational"

export interface PulseFigure {
  key: "median_sale_price" | "sold_30d" | "active" | "new_30d" | "dom" | "moi" | "price_12m" | "list_to_sale"
  label: string
  /** The figure as a reader sees it ("$615,000", "4.6", "+2.1%"). */
  value: string
  raw: number
  /** The TRUE window the source measured it over ("30 days to 2026-12-10", "snapshot on 2026-12-10"). */
  window: string
}

export interface MarketPulseRecord {
  rowId: string
  area: string
  /** A reader-facing source name (never a vendor key). */
  source: string
  /** market_data.data_date — the day the reading describes. */
  asOf: string
  /** market_data.updated_at — when the row was last written; null when unrecorded. */
  updatedAt: string | null
  figures: PulseFigure[]
  /** A market-type label ONLY when supply was measured; null otherwise (said in uncertainty). */
  stance: { label: string; basis: string } | null
  uncertainty: string[]
}

export interface HeldModuleRecord {
  module: string
  /** Reader-facing name of the module ("Market pulse", "Local event"). */
  label: string
  /** Machine reason (stale:72d, thin:1, no_source, …) — never shown to a person. */
  reason: string
  /** The sentence the held band shows. */
  sentence: string
}

export interface EventCardRecord {
  topicId: string
  title: string
  /** YYYY-MM-DD — an exact date, never a season. */
  date: string
  endDate: string | null
  place: string
  sourceName: string
  sourceUrl: string
  confidence: number
}

export interface SpotlightRecord {
  listingId: string
  address: string
  cityLine: string
  price: string
  specs: string
  /** "Listed by <brokerage>" — the brokerage's representation, stated. */
  representation: string
  /** Only a photo with recorded rights (an attested owner upload, or a vendor delivery with its booking). */
  photo: { url: string; alt: string; credit: string } | null
  photoHeld: string | null
}

export interface QaCardRecord {
  topicId: string
  /** first_party = this tenant's own customers' recurring question (de-identified); public = public conversation counted by
   *  label (not this tenant's customers); guide = a sourced public resource. Labelled DISTINCTLY to the reader. */
  source: "first_party" | "public" | "guide"
  label: string
  question: string
  sourceUrl: string | null
}

export interface IssueEditorialRecord {
  format: typeof EDITORIAL_RECORD_FORMAT
  edition: "agent" | "brokerage"
  thesis: {
    key: EditorialThesisKey
    title: string
    angle: string
    cta: { label: string; outcome: string }
    /** Persona variants of the lead (a recipient's persona picks theirs; everyone else reads the primary). */
    variants: Array<{ persona: string; key: EditorialThesisKey; title: string; angle: string; cta?: { label: string; outcome: string } }>
  }
  pulse: MarketPulseRecord | null
  held: HeldModuleRecord[]
  event: EventCardRecord | null
  spotlight: SpotlightRecord | null
  qa: QaCardRecord | null
}

/** The frame the layout signs the issue with — the CAMPAIGN's tenant brand (resolved by the sender, tenant-pinned). */
export interface NewsletterBrandFrame {
  tenantId: string
  brandName: string
  brokerageName: string | null
  officeName: string | null
  agentName: string | null
  licenseLine: string | null
  brokerageLicenseLine: string | null
  phone: string | null
  /** The brokerage's real business address (the commercial-email postal address). */
  postalAddress: string | null
  primaryColor: string | null
  accentColor: string | null
  logoUrl: string | null
  fairHousingShort: string | null
  /** The public origin the listing link and the reply page use. */
  origin: string | null
}

/** PURE — WCAG relative-luminance contrast between two #rrggbb colours (1..21); null when either is not a hex colour.
 *  Shared by the layout (which picks the masthead's ink) and the editorial review (which scores accessibility). */
export function contrastRatio(a: string | null | undefined, b: string | null | undefined): number | null {
  const lum = (h: string | null | undefined) => {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(h ?? "").trim())
    if (!m) return null
    const ch = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2]
  }
  const x = lum(a), y = lum(b)
  if (x === null || y === null) return null
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

/** The neutral the layout uses when a tenant has recorded no brand colour — deliberately NOT a platform token. */
export const NEUTRAL_MASTHEAD = "#2b2f33"

/** PURE — the masthead's background (the tenant's primary colour, or the neutral) and the ink with the higher contrast. */
export function mastheadPalette(primary: string | null | undefined): { bg: string; ink: string; contrast: number } {
  const bg = /^#[0-9a-f]{6}$/i.test(String(primary ?? "").trim()) ? String(primary).trim() : NEUTRAL_MASTHEAD
  const light = "#ffffff", dark = "#16191c"
  const cl = contrastRatio(bg, light) ?? 1, cd = contrastRatio(bg, dark) ?? 1
  return cl >= cd ? { bg, ink: light, contrast: cl } : { bg, ink: dark, contrast: cd }
}
