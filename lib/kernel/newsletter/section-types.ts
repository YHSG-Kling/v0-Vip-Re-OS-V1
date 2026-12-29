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

// ═════════════════════════════════════════════════════════════════════════════
// WAVE 159 (ZN follow-up): THE REVIEW AND THE HOLD IN PLAIN WORDS — what the agent reads on the newsletter screen when the
// writer keeps a draft for editing, refuses one, or a sender holds an issue. One mapping for every surface (the writer's
// refusal and hold, send-now's refusal, the campaign list's held badge); never a code, an underscore or an id.
// ═════════════════════════════════════════════════════════════════════════════

const MODULE_WORDS: Readonly<Record<string, string>> = {
  lead_feature: "lead story", agent_intro: "lead story", market_education: "market section", market_update: "market section",
  active_listing: "listing spotlight", property_highlight: "listing spotlight", community_value: "reader question section",
  evergreen_education: "explainer", tips: "explainer", next_action: "next step", cta: "next step", local_event: "event section", local_news: "local news section",
}
const DETAIL_WORDS: Readonly<Record<string, string>> = {
  email: "an email address", phone: "a phone number", handle: "a username", street_address: "a street address", name: "a person's name", verbatim_quote: "a long quotation",
}
const moduleWords = (m: string) => MODULE_WORDS[m] ?? m.replace(/_/g, " ")
/** "words:650000" → "$650,000 (written out in words)"; a digit figure is shown as it was written. */
function figureWords(f: string): string {
  const m = /^words:(-?[\d.]+)(%?)$/.exec(f.trim())
  if (!m) return f.trim()
  const n = Number(m[1])
  return `${m[2] ? `${n}%` : `$${n.toLocaleString("en-US")}`} (written out in words)`
}

/** PURE — each critical failure of an editorial review as one plain sentence: what is wrong and what to do about it. */
export function editorialReviewInWords(critical: ReadonlyArray<{ category: string; reason: string }>): string[] {
  const out: string[] = []
  for (const c of critical) {
    const [head, ...rest] = c.reason.split(":")
    const tail = rest.join(":")
    let s: string
    switch (head) {
      case "unsourced_figure": { const [mod, ...fig] = rest; const said = fig.join(":").trim(); s = `The ${mod ? moduleWords(mod) : "issue"} states a figure${said ? ` (${figureWords(said)})` : ""} that has no source. Take it out, or leave figures to the market section, which is backed by the reading.`; break }
      // WAVE 159 round QZ (lane FF): a reason recorded WITHOUT its figure printed "The market section states , which is not
      // in …" (a hole where the figure goes). With no figure the sentence names "a figure"; with one, it quotes it.
      case "figure_not_in_reading": s = tail.trim() ? `The market section states ${figureWords(tail)}, which is not in this month's market reading. Use the reading's figure or remove it.` : "The market section states a figure that is not in this month's market reading. Use the reading's figure or remove it."; break
      case "market_section_without_reading": s = "The market section states figures, but there is no current market reading behind them. Remove the figures, or wait for a fresh reading."; break
      case "figure_not_on_listing": s = tail.trim() ? `The listing spotlight states ${figureWords(tail)}, which is not the listing's current price. Use the listed price or remove it.` : "The listing spotlight states a price that is not the listing's current price. Use the listed price or remove it."; break
      case "event_card_unverified": s = "The event has no confirmed date, place or public source. Remove it or confirm the details."; break
      case "no_thesis": s = "The issue has no single idea it is built around. Re-draft it with the newsletter writer."; break
      case "off_thesis_module": s = `The ${moduleWords(tail)} does not serve this issue's idea. Remove it, or re-draft the issue.`; break
      case "no_lead_story": s = "The lead story is missing. Every issue needs one: add it, or re-draft the issue."; break
      case "maintenance_dump": s = "A section is mostly a home-maintenance checklist instead of its subject. Rewrite that section."; break
      case "fair_housing": s = `A passage raised a fair housing concern (${tail.replace(/_/g, " ")}). A person must review and reword it before it can go.`; break
      case "listing_without_representation": s = "The listing spotlight does not say who represents the listing, or its price. Add both, or remove the listing."; break
      case "identifiable_detail": s = `The reader question includes ${DETAIL_WORDS[tail] ?? "a personal detail"}, which identifies someone. Ask it without that detail, or leave the question out this month.`; break
      case "identifiable_detail_in_answer": s = `The answer to the reader question includes ${DETAIL_WORDS[tail] ?? "a personal detail"}, which identifies someone. Remove that detail.`; break
      case "no_sender_identity": s = "The sender could not be identified. Check who this issue is from."; break
      case "no_business_address": s = "No business mailing address is on file, and a marketing email must carry one. Add the brokerage address in settings."; break
      case "no_agent_identity": s = "The agent's name is missing from the sender details. Complete the agent's profile."; break
      case "image_without_alt": s = "The listing photo has no description for people using screen readers. Add one."; break
      case "masthead_contrast": s = "The brand color is too light for the header text to be readable. Choose a darker brand color."; break
      case "cross_tenant_brand": s = "The brand on this issue is not this brokerage's. It cannot be sent."; break
      case "no_brand_name": s = "No brand name is on file. Add the brokerage name in settings."; break
      case "no_brand_frame": s = "The brand details could not be loaded. Try again shortly."; break
      default: s = `A ${c.category.replace(/_/g, " ")} check did not pass. Open the issue and review it.`
    }
    if (!out.includes(s)) out.push(s)
  }
  return out
}

/** PURE — why a newsletter was HELD (newsletter_campaigns.defer_reason, or a sender's refusal reason), in plain words with
 *  the next step. Null for no reason. */
export function newsletterHoldInWords(reason: string | null | undefined): string | null {
  const r = String(reason ?? "").trim()
  if (!r) return null
  if (r === "editorial_review:record_missing") return "This issue was written under the editorial review, but the record the review needs is missing. Re-draft it with the newsletter writer."
  if (r.startsWith("editorial_review:")) {
    const critical = r.slice("editorial_review:".length).split("|").filter(Boolean).map((p) => { const i = p.indexOf(":"); return i < 0 ? { category: p, reason: p } : { category: p.slice(0, i), reason: p.slice(i + 1) } })
    return `The editorial review held this issue, and it is back in review. ${editorialReviewInWords(critical).join(" ")}`
  }
  const [head, ...rest] = r.split(":")
  const tail = rest.join(":")
  switch (head) {
    case "sender_identity_unresolved":
      if (tail.startsWith("agent_not_in_tenant")) return "The agent this issue is signed by is not on this brokerage's roster, so it was not sent. Check who the issue is from, then schedule it again."
      if (tail.startsWith("agent_has_no_user")) return "The agent this issue is signed by has no login on file, so it could not be signed. Finish setting up that agent, then schedule it again."
      if (tail.startsWith("agent_unreadable")) return "The signing agent's record could not be read when the issue was due. Nothing was mailed. Schedule it again shortly."
      return "The sender's brand and business identity could not be confirmed, so nothing was mailed. Check the brokerage address and brand settings, then schedule it again."
    case "brokerage_edition":
      if (tail.startsWith("creator_not_tenant_staff")) return "A brokerage edition must be created by a broker or a brokerage admin, and this one was not, so it was not sent."
      if (tail.startsWith("no_creator")) return "This brokerage edition has no recorded creator, so nobody can sign it. Create it again from a broker's account."
      if (tail.startsWith("no_office_scope")) return "The person who created this brokerage edition is not assigned to an office, so it has no audience. Assign them an office, then schedule it again."
      // WAVE 159 round QZ (lane QN): the held compliance-written edition now has a way out that keeps who wrote it — the TAKEOVER
      // (app/actions/ai-newsletter.ts takeOverNewsletterEdition). TOMBSTONE: "Have a broker or the owner create it from their own
      // account" (re-creating lost the creator and the review). SURVIVOR: take it over, then approve that exact revision.
      if (tail.startsWith("compliance_creator_unowned:takeover_not_recordable")) return "This brokerage edition was written from a compliance account, so it is held until a broker, the owner, an active agent or a campaign delegate takes it over. Taking over is not recorded in this workspace yet (owner action pending), so for now it stays held."
      if (tail.startsWith("compliance_creator_unowned")) return "This brokerage edition was written from a compliance account, so it is held and is not sent by anyone or on a schedule. A broker or the owner can take it over as the brokerage edition, an active agent as their own edition, or a campaign delegate for the brokerage; the writer stays on record, and the taken-over version goes back for approval."
      if (tail.startsWith("takeover_revision_changed")) return "This edition was changed after it was taken over, so the approved version is not the one on file. Take it over again to bind this version, and send it for approval."
      if (tail.startsWith("takeover_delegation_ended")) return "The campaign delegate who took this edition over no longer holds a marketing delegation for the brokerage, so it was not sent. Another authorized seat can take it over."
      if (tail.startsWith("takeover_owner_not_staff")) return "The seat that took this edition over is no longer a brokerage staff seat, so it was not sent. Another authorized seat can take it over."
      if (tail.startsWith("takeover_record_invalid")) return "The record of who took this edition over does not match the edition, so it was not sent. Take it over again from an authorized seat."
      if (tail.startsWith("takeover_unreadable")) return "Who took this edition over could not be read when it was due, so nothing was mailed. It is tried again on the next send run."
      if (tail.startsWith("team_lead_leads_no_team")) return "The team lead who created this brokerage edition does not lead a team right now, so it has no audience and nothing was mailed. Anchor them to their team, or create it from a broker's account, then schedule it again."
      return "The audience for this brokerage edition could not be worked out, so nothing was mailed. Schedule it again shortly."
    case "sections_unreadable": return "The issue's content could not be read when it was due to send. Nothing was mailed. Schedule it again shortly."
    case "sections_missing": return "The issue has no content to send. Add sections, then schedule it again."
    case "provenance_invalid": return "Something this issue states changed after it was approved: a listing sold, an event moved, or the market reading went out of date. Revise it and send it for review again."
    case "provenance_unverifiable": return "A fact in this issue could not be re-checked when it was due to send, so nothing was mailed. Schedule it again shortly."
    case "final_compliance": return "The final compliance check stopped this issue. Open it, review the wording, and send it for review again."
    case "sender_unset": return "Newsletter sending is not set up yet (there is no sending address). Ask your administrator to finish email setup."
    case "seo_score_low": return `The issue scored ${tail || "below 70"} out of 100 on the readability and search check, under the 70 it needs to send. Improve it, then schedule it again.`
    case "broadcast_cap": return "Sending now would go over the brokerage's broadcast limit, so the issue was held. It can be scheduled for later."
    case "send_now":
      if (tail === "not_your_edition") return "Only the agent this issue is signed by, or a broker whose offices include that agent, can send it now. A team lead can send the issues of agents on a team they lead."
      if (tail === "compliance_approves") return "A compliance officer approves a newsletter in the approval queue, where the decision is recorded, and it then goes out from its own sender on its schedule. It is not sent from a compliance account."
      if (tail === "reach_unreadable") return "Who may send this issue could not be confirmed just now, so nothing was mailed. Try again shortly."
      return "This issue cannot be sent from your account."
    case "subscribers_unreadable": return "The subscriber list could not be read when the issue was due, so nothing was mailed. It stays scheduled and is tried again on the next send run."
    default: return head.startsWith("video_") ? "The video in this issue was not ready when it was due to send. Schedule it again once the video is ready." : "This issue was held before sending. Open it to review what needs to change."
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// MOVED FROM app/newsletters/newsletter-view.ts (wave 159 QZ lane FK, import budget) — the newsletter screen's pure words
// and shapes (lane FF): the screen's one name, the send clause's tense, a held issue's stored sections, the writer's typed
// "AI writing unavailable" words and the Step-3 completeness rule. Byte-for-byte below. The screen
// (app/newsletters/newsletters-client.tsx) already imported this file for newsletterHoldInWords, so these sit beside it.
// Its one import (date-fns format, for campaignTimingLine) is declared here beside the code it serves — ESM hoists it.
/**
 * (was) app/newsletters/newsletter-view.ts — pure words and shapes for the newsletter screen (wave 159 round QZ, lane FF).
 *
 * Nothing here reads a session, a tenant or the database. The screen (app/newsletters/newsletters-client.tsx) calls these
 * so that what it SAYS about an issue follows from the issue's own fields:
 *   · campaignTimingLine — a sent issue says "Sent <date>", never the future tense "Sends <date>";
 *   · storedIssueSections — the held issue's stored sections, opened for fixing (or a plain refusal, never an empty editor);
 *   · aiWritingUnavailableWords — the writer's typed "unavailable" result, in the server's words, so the wizard can say
 *     what happened and what the agent can do instead of a generic "problem on our side, try again".
 */
import { format } from "date-fns"

/** The one name of this screen — in the H1 and on the nav entry for /newsletters (app/config/navigation-config.ts). */
export const NEWSLETTERS_NAME = "Newsletters"

/** What a newsletter section carries on this screen (the writer's section shape, as the wizard edits it). */
export interface IssueSection {
  type: string
  title: string
  content: string
  ctaText?: string
  ctaUrl?: string
}

/**
 * The send clause of a campaign row, in the right tense: "Sent Dec 5, 2026 at 10:00 AM" for a sent issue, "Sends …" for
 * one still due, "Was due …" for one whose time has passed without a send. Null when no send time is recorded.
 */
export function campaignTimingLine(
  campaign: { status: string; send_date: string | null | undefined },
  now: Date = new Date(),
): string | null {
  if (!campaign.send_date) return null
  const at = new Date(campaign.send_date)
  if (Number.isNaN(at.getTime())) return null
  const when = format(at, "MMM d, yyyy 'at' h:mm a")
  if (campaign.status === "sent") return `Sent ${when}`
  return at.getTime() > now.getTime() ? `Sends ${when}` : `Was due ${when}`
}

/**
 * The sections of a STORED issue (newsletter_campaigns.content — the writer stores the section list as JSON), for the
 * "Open issue to fix" path. FAIL CLOSED: content that is not a readable section list is refused in words, so the editor
 * never opens empty over an issue that has content.
 */
export function storedIssueSections(content: unknown): { ok: true; sections: IssueSection[] } | { ok: false; reason: string } {
  let value: unknown = content
  if (typeof value === "string") {
    const text = value.trim()
    if (!text) return { ok: false, reason: "This issue has no stored content to open." }
    try {
      value = JSON.parse(text)
    } catch {
      return { ok: false, reason: "This issue's content is not stored as sections, so it cannot be opened for editing here." }
    }
  }
  const list = Array.isArray(value)
    ? value
    : value && typeof value === "object" && Array.isArray((value as { sections?: unknown }).sections)
      ? (value as { sections: unknown[] }).sections
      : null
  if (!list) return { ok: false, reason: "This issue's content is not stored as sections, so it cannot be opened for editing here." }
  const sections: IssueSection[] = []
  for (const raw of list) {
    if (!raw || typeof raw !== "object") continue
    const r = raw as Record<string, unknown>
    const str = (v: unknown) => (typeof v === "string" ? v : "")
    const type = str(r.type) || str(r.section_type) || "Section"
    const section: IssueSection = { type, title: str(r.title), content: str(r.content) }
    if (str(r.ctaText)) section.ctaText = str(r.ctaText)
    if (str(r.ctaUrl)) section.ctaUrl = str(r.ctaUrl)
    sections.push(section)
  }
  if (sections.length === 0) return { ok: false, reason: "This issue has no sections stored, so there is nothing to open." }
  return { ok: true, sections }
}

/** Stored copy as plain words: paragraph and line breaks kept, markup tags dropped, the common entities written out. */
function readingProse(text: string): string {
  return text
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\/\s*(p|div|h[1-6]|li|tr)\s*>/gi, "\n\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#39;/g, "'").replace(/&amp;/g, "&")
    .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim()
}

/** The most of a newsletter's readable text an approver is shown (≈8,000 words). Past it the issue is not approved unread. */
export const NEWSLETTER_READING_CAP = 50_000

/**
 * NOTHING IS APPROVED UNREAD — ONE rule (wave 159 round QZ pass 11, lane YF — owner ruling OI-P7-9: "The approve action itself
 * refuses a newsletter whose readable body is empty or past the reading cap, through the same rule the card uses (one rule, not a
 * copy)"). PURE and client-safe. `text` is the body the reader is shown and `whole` whether all of it was: no readable body →
 * "no_body"; not all of it → "past_reading_cap"; else null. Asked by the Command Center card (command-center-client.tsx
 * newsletterUnseenReason — its words) and by the approve transition every door shares (lib/kernel/approval-queue-aggregator.ts
 * applyMarketingAssetApproval — the console, the Approvals page and the Command Center), over newsletterReadableBody below.
 */
export function newsletterUnreadHold(body: { text: string; whole: boolean }): "no_body" | "past_reading_cap" | null {
  if (!String(body.text ?? "").trim()) return "no_body"
  if (!body.whole) return "past_reading_cap"
  return null
}

/** The body an approver is shown of an issue's reading text (newsletterReadingText above): up to the cap, and whether that is all
 *  of it. The ONE place the reading cap is applied — the card's body (approval-sources.ts) and the approve transition's hold
 *  (approval-queue-aggregator.ts) both pass the reading text through it. */
export function newsletterReadableBody(reading: string): { text: string; whole: boolean } {
  const all = String(reading ?? "")
  return { text: all.slice(0, NEWSLETTER_READING_CAP), whole: all.length <= NEWSLETTER_READING_CAP }
}

/**
 * THE ISSUE AS A PERSON READS IT — the words an approver must read before releasing it to subscribers (wave 159 round QZ pass
 * 8, lane VE — the review: the Command Center's newsletter card asked the approver to "review the subject + body" beside a live
 * Approve button and showed only the subject). A stored section list (the writer's JSON — storedIssueSections above) reads as
 * each section's title and words, then its call to action and link; any other stored text reads as itself with markup tags
 * dropped. Empty when nothing readable is stored: the card then says so and holds Approve — nothing is approved unread.
 */
export function newsletterReadingText(content: unknown): string {
  if (content === null || content === undefined) return ""
  const text = typeof content === "string" ? content : null
  let parsed: unknown = content
  if (text !== null && /^[[{]/.test(text.trim())) {
    try { parsed = JSON.parse(text) } catch { parsed = undefined }
  }
  // A section list — stored as JSON text or handed over parsed — reads section by section; an empty one reads as nothing.
  const isList = Array.isArray(parsed) || (!!parsed && typeof parsed === "object" && Array.isArray((parsed as { sections?: unknown }).sections))
  if (text === null || isList) {
    const stored = storedIssueSections(isList ? parsed : content)
    if (stored.ok) {
      return stored.sections
        .map((s) => [
          s.title.trim(),
          readingProse(s.content),
          s.ctaText?.trim() ? `${s.ctaText.trim()}${s.ctaUrl?.trim() ? ` — ${s.ctaUrl.trim()}` : ""}` : "",
        ].filter(Boolean).join("\n"))
        .filter(Boolean)
        .join("\n\n")
    }
    return ""
  }
  return readingProse(text)
}

/**
 * The writer's typed "AI writing is unavailable" result (app/actions/ai-newsletter.ts aiWriteNewsletterContent), as the
 * words to show. Null for any other result — including a success, which is never mistaken for this.
 */
export function aiWritingUnavailableWords(result: unknown): string | null {
  if (!result || typeof result !== "object") return null
  const r = result as { success?: unknown; unavailable?: unknown; error?: unknown }
  if (r.success !== false || r.unavailable !== true) return null
  return typeof r.error === "string" && r.error.trim()
    ? r.error
    : "AI writing isn't available on this workspace right now. Write the sections yourself, or try again later."
}

/** Sections the agent writes by hand, one per section picked in Step 2 — empty, so nothing pretends to be written. */
export function handWrittenSectionSeeds(sectionNames: readonly string[]): IssueSection[] {
  return sectionNames.map((name) => ({ type: name, title: name, content: "" }))
}

/** Step 3 is complete when every section has words in it and a subject line is set (a blank section is never sent). */
export function contentStepComplete(sections: readonly IssueSection[], subjectLine: string): boolean {
  return sections.length > 0 && sections.every((s) => s.content.trim().length > 0) && subjectLine.trim().length > 0
}
