// lib/content-intel/topic-intake.ts
// ─────────────────────────────────────────────────────────────────────────────
// THE ONE TYPED TOPIC INTAKE (wave 154, lane 154C — owner rulings R1, R3, R9; directive C5.4 / C5.6).
//
// SURVIVOR: the live table content_topic_bank (m128) and its source rows content_topic_sources — no new table, no new column.
// Every producer of a topic (scraped chatter, Facebook group questions, Meta Ad Library creatives, competitor ads, Reddit,
// Apify handles, search demand, a subscriber's own hand-saved link) hands this ONE function a TopicIdea; this function is the
// only typed insert. What it guarantees, in order, before any write:
//   1. TENANT — every read and write is pinned to the brokerage the caller resolved from its session / cron scope
//      (`brokerage_id = X`, or `brokerage_id IS NULL` for the platform pool, which then requires an explicit sourceId).
//   2. THE EXCLUSION GATE (R9) — classifyTopicExclusion runs BEFORE storage and before any generation: competitor brand
//      self-promotion, agent-joining announcements, recruiting pitches, listing brags / contests with no consumer value and
//      unverified performance claims never enter the pool. A post that MAINLY carries a consumer question or market fact
//      survives once the pitch sentences are separated. Engagement is not an input — high reactions never rescue an item.
//   3. NO PERSONAL DATA, NO SOURCE WORDING — a title / angle carrying an email, a phone number or a profile link is refused;
//      brief keys that would carry an author, a member list, contact details or the source's own text are STRIPPED and
//      counted. `title` is the caller's REWORDED topic (public_read_reworded callers prove that with rewordedNearCopyProblem).
//   4. RIGHTS — rights "unknown" is refused (a source whose rights nobody recorded is not stored).
//   5. FRESHNESS — expires_at is set on every row; an item whose source is older than its kind's current-intent window, or
//      whose expiry is already past, is refused ("a year-old post is not current intent").
//   6. EVIDENCE — measured / proxy / unknown with metric + unit kept in raw_data.evidence. The engagement_score COLUMN is
//      written only from a 0–100 score the caller states (unit "score_0_100"); an unmeasured engagement is NOT written as a
//      number (raw_data.evidence.value stays null). BLIND SPOT, schema truth: m128 declares engagement_score NOT NULL DEFAULT
//      0, so the column reads 0 for such a row — readers must consult raw_data.popularity_evidence_type.
//   7. ONE IDEA, LINKED PROVENANCE — the dedup key (caller's, or the normalized reworded title + geography) finds an existing
//      row of this tenant; a new observation appends to raw_data.provenance, while the SAME observation (its observation_key:
//      a content digest or the canonical source URL) found again by another transport only adds that transport — it is
//      counted once as popularity evidence, however many transports saw it.
//   8. COUNTED WRITES (CLAUDE.md §3) — every insert / update `.select("id")`s and counts what came back; a refusal is read
//      and reported, never swallowed. A used / rejected row is never resurrected by a re-observation.
//
// The C5.6 creative brief (consumer_question, topic_concept, hook_pattern, format_pattern, emotional_need, market_relevance,
// proof_needed, localization_opportunity, suggested_original_formats, source_observed_at, popularity_evidence_type,
// source_rights, expires_at, exclusion_reason) is mapped into raw_data.creative_brief — the presentation contract on the
// surviving jsonb column.
//
// Not server-only: the proofs (scripts/public-chatter-topics-guard.ts) drive it with an in-memory client.

import { REAL_ESTATE_THEMES, isQuestion } from "./topic-themes"
import { resolveSystemTopicSource, type SystemTopicWriter } from "./system-topic-source"

type Db = { from: (table: string) => any }

// ── The contract (WAVE154 charter — every lane calls this shape) ──────────────────────────────────────────────────────

export type TopicEvidenceKind = "measured" | "proxy" | "unknown"
/** ADDITIVE (wave 154, lane 154G1): "public_citation" — a public article's HEADLINE, a short credited excerpt, its link and
 *  date (the local-intelligence / RSS / Exa news rule since wave 144: "title, ≤280-char excerpt, link and date only — never
 *  the article body"). It is NOT a rewording, so it never claims to be one. */
export type TopicRights = "licensed" | "own_content" | "public_read_reworded" | "public_citation" | "first_party" | "unknown"

/**
 * THE ONE PRIVACY FLOOR FOR FIRST-PARTY DEMAND. A demand category — or a customer question — becomes a topic only when this many
 * DISTINCT people stated it inside the window; fewer could single someone out. A privacy floor (owner-adjustable policy), not a
 * measurement. Defined HERE (wave 155) because the one intake is what every producer and every reader of the topic pool already
 * imports: lib/content-intel/search-demand.ts (where these lived, and which still re-exports them), the customer-question feeder
 * (QUESTION_TOPIC_FLOOR) and the situation chooser (lib/video/situation-artifact-choice.ts) all read the SAME two numbers, and the
 * chooser no longer has to pull the question feeder and the search-demand producers onto a page to learn the number 3.
 */
export const FIRST_PARTY_MIN_CONTACTS = 3
export const FIRST_PARTY_WINDOW_DAYS = 60

/**
 * ONE SUBJECT, ONE TOPIC — the adoption step a producer runs before the intake, as a FUNCTION PASSED IN, never imported here or by
 * the theme pass. Its implementation is lib/customer-intelligence/website-question-topics.ts adoptLiveSubjectKeys; that module
 * imports the question lexicon and the portal answer decision, and reaching it from the theme pass put six modules on every page
 * that reaches the topic pool (the heaviest page went one over its wall). The cron route — the one caller outside that graph —
 * passes it down (app/api/cron/local-intel/route.ts), and test:portal-answer checks that it does.
 */
export type SubjectKeyAdopter = (db: any, brokerageId: string, ideas: readonly TopicIdea[]) => Promise<{ ideas: TopicIdea[]; adopted: Map<string, string>; held: string[] }>

export interface TopicIdea {
  sourceKind: string
  /** The REWORDED consumer question / topic — never a source's own wording (a public_citation idea carries the credited headline). */
  title: string
  angle?: string | null
  categories?: string[]
  /** ADDITIVE (154G1): cities / states / zip_codes for a topic that spans several places of a territory. The stored
   *  geo_relevance is ALWAYS the picker's reader shape { cities[], states[], zip_codes[] } (+ label) — see geoRelevanceOf. */
  geo?: { city?: string | null; state?: string | null; zip?: string | null; label?: string | null; cities?: string[] | null; states?: string[] | null; zip_codes?: string[] | null } | null
  sourceUrl?: string | null
  publishedAt?: string | null
  observedAt: string
  expiresAt?: string | null
  evidence: { kind: TopicEvidenceKind; metric?: string | null; value?: number | null; unit?: string | null; note?: string | null }
  rights: TopicRights
  brief?: Record<string, unknown> | null
  dedupKey?: string | null
  /** ADDITIVE to the charter shape: the content_topic_sources row this idea files under. Absent → the tenant's system source
   *  for the idea's kind (resolveSystemTopicSource); the platform pool (brokerageId null) must name one. */
  sourceId?: string | null
}

export type TopicExclusionReason =
  | "competitor_brand_self_promotion" | "competitor_agent_joining" | "recruitment_pitch" | "no_consumer_value" | "unverified_performance"

/** Intake refusals beyond the R9 gate — machine-readable, returned in `excluded`, never stored. */
type TopicIntakeRefusal = "personal_data_in_topic" | "rights_unknown" | "stale_source" | "already_expired" | "empty_title" | "invalid_observed_at"
  // wave 155 (lane 155H — directive H2, eval INJECT-002)
  | "embedded_instruction" | "unmeasured_trend_claim" | "late_news_as_breaking"

/** What a person is told when an idea was NOT stored — one sentence per reason in the two closed vocabularies above. */
const NOT_STORED_TEXT: Readonly<Record<TopicExclusionReason | TopicIntakeRefusal, string>> = Object.freeze({
  competitor_brand_self_promotion: "It reads as another company promoting itself, not a question a buyer or seller would ask.",
  competitor_agent_joining: "It is an announcement about an agent joining a company, not a topic for consumers.",
  recruitment_pitch: "It is a recruiting pitch, not a topic for consumers.",
  no_consumer_value: "It does not contain a question or need a buyer, seller or homeowner would recognize.",
  unverified_performance: "It rests on a performance claim that could not be verified.",
  personal_data_in_topic: "It contains personal details (a name, phone number, email or address). Topics are stored without them.",
  rights_unknown: "The source's usage rights are not recorded, so nothing from it is stored.",
  stale_source: "The source is too old to count as a current topic.",
  already_expired: "The topic's freshness window has already ended.",
  empty_title: "There was no topic text to save.",
  invalid_observed_at: "The observation date could not be read.",
  embedded_instruction: "It reads as an instruction (to send messages, ignore rules or change settings), not a topic. Instructions found in public posts are never followed or stored.",
  unmeasured_trend_claim: "It claims to be trending or rising, but no measured or provider-reported figure supports that.",
  late_news_as_breaking: "It calls itself breaking news, but its source is more than two days old or undated.",
})
/** The tenant-facing sentence for a not-stored reason; an unlisted reason gets a plain fallback, never a raw code. */
export function explainTopicNotStored(reason: string): string {
  return Object.prototype.hasOwnProperty.call(NOT_STORED_TEXT, reason) ? NOT_STORED_TEXT[reason as TopicExclusionReason | TopicIntakeRefusal] : "It could not be saved as a topic."
}

export interface TopicIntakeResult {
  ok: boolean
  inserted: number
  merged: number
  excluded: Array<{ title: string; reason: string }>
  refused?: string
  /** ADDITIVE: the row each stored idea landed on (callers that propose follow-ons need the id). */
  rows: Array<{ dedupKey: string; id: string; isNew: boolean }>
  /** ADDITIVE: brief fields stripped because they could carry personal data or the source's own wording. */
  strippedFields: number
  /** ADDITIVE: re-observations that added only a transport to an existing observation (counted once). */
  sameObservation: number
  errors: string[]
}

// ── The exclusion gate (R9 / directive C5.4) — PURE ──────────────────────────────────────────────────────────────────

const JOINING_RE = /\b(?:(?:please\s+)?welcome|welcoming|excited to (?:welcome|announce)|proud to (?:welcome|announce)|thrilled to (?:welcome|announce)|happy to (?:welcome|announce))\b[^.!?\n]{0,80}\b(?:new(?:est)?\s+(?:agent|realtor|team member|associate|broker|loan officer)s?|to (?:our|the) (?:team|brokerage|family|office))\b|\b(?:has|have)\s+(?:officially\s+)?joined\s+(?:our|the)\s+(?:team|brokerage|office|family)\b|\bjoins\s+(?:our|the)\s+(?:team|brokerage|office)\b|\bnewest\s+(?:agent|realtor|team member)\b|\bwelcome (?:aboard|to the team)\b/i
const RECRUITING_RE = /\b(?:join our (?:team|brokerage)|we(?:'re| are) hiring|now hiring|agents? wanted|recruiting (?:agents|realtors)|career opportunit\w*|grow your (?:real estate )?(?:career|business) with us|(?:higher|better|100%|90\/10|80\/20) (?:commission )?splits?|commission splits?|(?:capped|cap) at \$?\d|thinking (?:of|about) (?:switching|changing) brokerages?|switch(?:ing)? brokerages?|attention (?:agents|realtors)|calling all (?:agents|realtors)|licensed agents?,? (?:are you|looking))\b/i
const BRAND_PROMO_RE = /\b(?:we(?:'re| are) (?:the )?#?\s?1|number one brokerage|#1 (?:brokerage|team|real estate)|award[- ]winning (?:brokerage|team)|(?:brokerage|company|office)(?:'s)? (?:\d+\w*\s+)?anniversary|celebrating \d+ years|grand opening|office opening|opened (?:our|a) new office|new office location|rebrand(?:ed|ing)?|(?:our|the) new website|proud to be (?:named|recognized)|voted (?:the )?best (?:brokerage|team|agent)|brand awareness)\b/i
const BRAG_RE = /\b(?:just sold|another one sold|sold over asking|under contract in \d+ (?:hours|days)|giveaway|contest|tag (?:a friend|\d+ friends)|like (?:and|&) share|follow us|enter to win|broker selfie|trophy)\b/i
const PERFORMANCE_RE = /\b(?:top \d+(?:\.\d+)?%|#1 (?:agent|realtor)|number one agent|sold \d[\d,]*\+? homes|record[- ]breaking|best agent in|guaranteed (?:sale|to sell)|we sell homes in \d+ days|\$\d[\d.,]*\s?(?:m|k|million|billion)? in (?:sales|volume))\b/i

const NOISE_RULES: ReadonlyArray<{ reason: TopicExclusionReason; re: RegExp }> = [
  { reason: "competitor_agent_joining", re: JOINING_RE },
  { reason: "recruitment_pitch", re: RECRUITING_RE },
  { reason: "unverified_performance", re: PERFORMANCE_RE },
  { reason: "competitor_brand_self_promotion", re: BRAND_PROMO_RE },
  { reason: "no_consumer_value", re: BRAG_RE },
]

/** PURE — the sentences of a text that carry consumer value (page chrome, names and pitches fall away). The observation
 *  digest of public chatter is taken over these, so the same post reposted on another site is ONE observation. */
export function consumerValueSentences(text: string): string[] {
  return String(text ?? "").replace(/\s+/g, " ").split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter((s) => words(s).length > 0 && sentenceHasConsumerValue(s))
}

/** A sentence carries consumer value: it touches a real-estate question theme, or it is a real-estate question. */
function sentenceHasConsumerValue(s: string): boolean {
  if (REAL_ESTATE_THEMES.some((t) => t.re.test(s))) return true
  return isQuestion(s) && /\b(home|house|buy\w*|sell\w*|mortgage|closing|rent\w*|lease|neighborhood|inspection|insurance|offer|agent representation|buyer representation)\b/i.test(s)
}

const words = (s: string): string[] => String(s ?? "").toLowerCase().match(/[a-z0-9']+/g) ?? []

/**
 * PURE — R9 / C5.4. Excluded when the text's noise (pitch, joining, recruiting, brag, unverified claim) is not outweighed by
 * substantive consumer value once the noise sentences are separated: the remaining value sentences must carry ≥ 8 words and
 * ≥ 40% of the text's words. No noise → not excluded (the gate never guesses value away). Engagement is not an input.
 */
export function classifyTopicExclusion(input: { title: string; text?: string | null; sourceKind?: string | null }): { excluded: boolean; reason: TopicExclusionReason | null } {
  const full = `${input.title ?? ""}. ${input.text ?? ""}`.replace(/\s+/g, " ").trim()
  const sentences = full.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter((s) => words(s).length > 0)
  const noisy: Array<{ s: string; reason: TopicExclusionReason }> = []
  const clean: string[] = []
  // A CIVIC local fact (wave 154, lane 154G1): a public news item / event of the place — "grand opening of the new library",
  // "giveaway at the farmers market" — is the local content R9 must NOT remove; brand promotion and listing brags are rules
  // about a COMPETITOR's own posts. Joining, recruiting and unverified performance claims still exclude it.
  const rules = input.sourceKind === "local_fact" ? NOISE_RULES.filter((r) => r.reason !== "competitor_brand_self_promotion" && r.reason !== "no_consumer_value") : NOISE_RULES
  for (const s of sentences) {
    const hit = rules.find((r) => r.re.test(s))
    if (hit) noisy.push({ s, reason: hit.reason })
    else clean.push(s)
  }
  if (noisy.length === 0) return { excluded: false, reason: null }
  const total = sentences.reduce((n, s) => n + words(s).length, 0)
  const valueWords = clean.filter(sentenceHasConsumerValue).reduce((n, s) => n + words(s).length, 0)
  if (valueWords >= 8 && total > 0 && valueWords / total >= 0.4) return { excluded: false, reason: null }
  // The strongest reason, in rule order (joining > recruiting > performance > brand > brag).
  for (const r of rules) if (noisy.some((n) => n.reason === r.reason)) return { excluded: true, reason: r.reason }
  return { excluded: true, reason: noisy[0].reason }
}

// ── Reword-before-store: the deterministic near-copy refusal (R1) — PURE ─────────────────────────────────────────────

/**
 * PURE — refuse a "reworded" title / angle that is still a near-copy of the source text: any shared run of 5 words, the
 * candidate (≥ 4 words) contained in the source, or ≥ 70% of the candidate's content words taken from the source when the
 * candidate shares a 3-word run with it. Returns the reason, or null when the rewording is original enough.
 */
export function rewordedNearCopyProblem(candidate: string, sourceText: string): string | null {
  const c = words(candidate), s = words(sourceText)
  if (c.length === 0) return "empty rewording"
  if (s.length === 0) return null
  const sj = ` ${s.join(" ")} `
  if (c.length >= 4 && sj.includes(` ${c.join(" ")} `)) return "the rewording is contained verbatim in the source"
  const grams = (xs: string[], n: number) => { const g = new Set<string>(); for (let i = 0; i + n <= xs.length; i++) g.add(xs.slice(i, i + n).join(" ")); return g }
  const s5 = grams(s, 5)
  for (const g of grams(c, 5)) if (s5.has(g)) return `shares a five-word run with the source ("${g}")`
  const STOP = new Set(["the", "a", "an", "and", "or", "to", "of", "in", "on", "for", "is", "are", "it", "with", "your", "you", "what", "how", "do", "does", "my", "our", "i", "we"])
  const content = c.filter((w) => !STOP.has(w))
  const sset = new Set(s)
  const taken = content.filter((w) => sset.has(w)).length
  const s3 = grams(s, 3)
  const shares3 = [...grams(c, 3)].some((g) => s3.has(g))
  if (content.length >= 4 && shares3 && taken / content.length >= 0.7) return `${Math.round((taken / content.length) * 100)}% of the rewording's content words come from the source with a shared phrase — a synonym-swap, not a rewording`
  return null
}

// ── Personal-data screens — PURE ─────────────────────────────────────────────────────────────────────────────────────

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/
const PHONE_RE = /(?:\+?1[\s.-]?)?\(?\b\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/
const PROFILE_RE = /\b(?:facebook\.com\/(?:profile\.php|people|[A-Za-z0-9.]{5,}\/?$)|nextdoor\.com\/profile|instagram\.com\/[A-Za-z0-9._]+\/?$|linkedin\.com\/in\/)/i

/** PURE — does a stored text carry a contact point or a profile link? */
export function personalDataProblem(text: string | null | undefined): string | null {
  const t = String(text ?? "")
  if (EMAIL_RE.test(t)) return "an email address"
  if (PHONE_RE.test(t)) return "a phone number"
  if (PROFILE_RE.test(t)) return "a profile link"
  return null
}

/** Brief keys that would carry a person or the source's own wording — stripped before storage, counted. */
const STRIP_KEYS = /^(?:author\w*|user\w*|profile\w*|member\w*|commenter\w*|comments?|top_?comments|email\w*|phone\w*|contact\w*|name|full_?name|handle|avatar\w*|text|post_?text|source_?text|caption|body|quote\w*|selftext|summary|ad_?copy|ad_?headline|snippet|html)$/i
/** raw_data keys this intake owns — a caller's brief may not overwrite them. */
const RESERVED_KEYS = new Set(["intake", "dedup_key", "evidence", "popularity_evidence_type", "provenance", "independent_observations", "creative_brief", "source_removals", "pool_card", "trend_signal"])
const CREATIVE_BRIEF_FIELDS = [
  "consumer_question", "topic_concept", "hook_pattern", "format_pattern", "emotional_need", "market_relevance", "proof_needed",
  "localization_opportunity", "suggested_original_formats", "source_observed_at", "popularity_evidence_type", "source_rights", "expires_at", "exclusion_reason",
] as const

// ── Freshness windows by source kind (days) ──────────────────────────────────────────────────────────────────────────

/** How long a topic stays fresh after observation, and how old its source may be and still read as CURRENT. */
const KIND_WINDOWS: Readonly<Record<string, { expiresDays: number; maxSourceAgeDays: number }>> = Object.freeze({
  community_post: { expiresDays: 21, maxSourceAgeDays: 60 },
  facebook_group_question: { expiresDays: 21, maxSourceAgeDays: 60 },
  meta_ad_creative: { expiresDays: 30, maxSourceAgeDays: 180 },
  competitor_ad: { expiresDays: 30, maxSourceAgeDays: 180 },
  reddit_thread: { expiresDays: 21, maxSourceAgeDays: 90 },
  apify_social: { expiresDays: 14, maxSourceAgeDays: 90 },
  manual_link: { expiresDays: 30, maxSourceAgeDays: 365 },
  own_observation: { expiresDays: 30, maxSourceAgeDays: 365 },
  // wave 157 (157K): a measured own winner is refreshed while the idea is still warm — the baseline window is 28 days.
  own_content_winner: { expiresDays: 14, maxSourceAgeDays: 45 },
  // wave 154 (154G1) — the producers routed onto the intake keep the TTL they already wrote (cited at each caller).
  news_article: { expiresDays: 21, maxSourceAgeDays: 120 },          // content-intel-rss (21 d)
  web_research: { expiresDays: 14, maxSourceAgeDays: 120 },          // content-intel-exa (14 d)
  refurbish_competitor_post: { expiresDays: 30, maxSourceAgeDays: 180 },
  // wave 155 (155H — directive H2 "a stale trend is refused"): the search-demand kinds had NO window, so the 365-day default let
  // a trend whose measurement window ended months ago file as current interest. The window's END is the source date
  // (search-demand.ts trendIdea publishedAt = windowEnd). Policy lines, not measurements: interest older than these is history.
  google_trends: { expiresDays: 14, maxSourceAgeDays: 30 },          // search-demand.ts TOPIC_TTL_DAYS (14 d)
  search_demand_search_console: { expiresDays: 14, maxSourceAgeDays: 45 },
  search_demand_keyword_intel: { expiresDays: 14, maxSourceAgeDays: 45 },
  search_demand_first_party: { expiresDays: 21, maxSourceAgeDays: FIRST_PARTY_WINDOW_DAYS }, // the one first-party window (above)
})
const DEFAULT_WINDOW = { expiresDays: 21, maxSourceAgeDays: 365 }

/**
 * TOPIC SOURCE KIND → REFURBISH TRIGGER KIND (wave 154, lane 154G1 — cross-lane defect D2, lane 154F). The pool's kinds
 * (this file's vocabulary + search-demand.ts SEARCH_DEMAND_SOURCE_KINDS + public-chatter-topics.ts) are not the names
 * lib/repurpose/refurbish-idea.ts refurbishTriggerVerdict reads ("google_trend" / "public_chatter" / "competitor_watch" /
 * "own_underperformer"), so a stored trend or community topic could never start a Refurbish draft. ONE published mapping;
 * lane 154H's sessionless starter reads it (or the stamped raw_data.intake.refurbish_trigger_kind). null = this kind does not
 * start a Refurbish (local facts, look-alike briefs, citations, manual notes, internal theme intelligence).
 * "competitor_watch" still needs the trigger's own watchlist authorization — the mapping grants nothing.
 */
const REFURBISH_TRIGGER_BY_TOPIC_SOURCE: Readonly<Record<string, "google_trend" | "public_chatter" | "competitor_watch" | "own_underperformer" | "first_party_question" | "own_winner">> = Object.freeze({
  google_trends: "google_trend", search_demand_search_console: "google_trend", search_demand_first_party: "google_trend", search_demand_keyword_intel: "google_trend",
  community_post: "public_chatter", facebook_group_question: "public_chatter", reddit_thread: "public_chatter", apify_social: "public_chatter", brand_listening: "public_chatter",
  meta_ad_creative: "competitor_watch", competitor_ad: "competitor_watch", competitor_post: "competitor_watch", refurbish_competitor_post: "competitor_watch",
  own_content_outcome: "own_underperformer",
  // WAVE 157 (lane 157K, ratified D05): a MEASURED winner of the tenant's own content (lib/repurpose/refurbish-run.ts
  // produceOwnContentWinnerTopics) starts an ORIGINAL refresh — the verdict re-checks the measurement (refurbishTriggerVerdict).
  own_content_winner: "own_winner",
  // A repeated first-party question (the website / portal question loop) starts content from the tenant's OWN evidence (wave 155, lane 155K).
  website_question: "first_party_question",
})
export function refurbishTriggerKindForTopicSource(kind: string | null | undefined): "google_trend" | "public_chatter" | "competitor_watch" | "own_underperformer" | "first_party_question" | "own_winner" | null {
  return kind && Object.prototype.hasOwnProperty.call(REFURBISH_TRIGGER_BY_TOPIC_SOURCE, kind) ? REFURBISH_TRIGGER_BY_TOPIC_SOURCE[kind] : null
}
function topicWindowFor(kind: string): { expiresDays: number; maxSourceAgeDays: number } { return KIND_WINDOWS[kind] ?? DEFAULT_WINDOW }

// ══ WAVE 159 ROUND Z (lane ZD1, directive §13.1) — THE PURPOSE-SPECIFIC RIGHTS GATE ════════════════════════════════════════════════
// A source may be fine to LEARN A PATTERN from and forbidden to QUOTE, and forbidden outright for CONTACTING anyone. One topic row,
// three purposes, answered here from what the row itself records — its rights class, its status, its source removals, its expiry, the
// Reddit agreement it rode on (and that agreement's retention), and WHOSE pool it sits in:
//   ideation     — learn the pattern / question and write something wholly original (the pool's ordinary use);
//   reproduction — reuse or quote the source's own words or artwork (only the tenant's own or licensed material);
//   outreach     — contact a person because of the topic: ALWAYS refused — a trend never creates a personal lead.
// Every pool consumer asks it: the ONE picker (topic-bank.ts pickTopics, ideation), the Refurbish starter (refurbish-run.ts, ideation),
// and the brief's routes. PURE — no read, no clock but the one passed in.

export const TOPIC_USE_PURPOSES = ["ideation", "reproduction", "outreach"] as const
export type TopicUsePurpose = (typeof TOPIC_USE_PURPOSES)[number]

/** What each rights class permits, per purpose (owner rule: no content-licensing cost — ideation never needs a paid license). */
export const TOPIC_RIGHTS_PURPOSES: Readonly<Record<TopicRights, Readonly<Record<TopicUsePurpose, boolean>> & { label: string }>> = Object.freeze({
  own_content: { ideation: true, reproduction: true, outreach: false, label: "Your own content — reuse it freely; never a reason to contact anyone" },
  licensed: { ideation: true, reproduction: true, outreach: false, label: "Licensed — reuse within the license; never a contact list" },
  first_party: { ideation: true, reproduction: false, outreach: false, label: "Your own records — counted themes only, never quoted, never a person" },
  public_citation: { ideation: true, reproduction: false, outreach: false, label: "Public source — learn from it and credit it; no reuse of its words beyond a credited headline" },
  public_read_reworded: { ideation: true, reproduction: false, outreach: false, label: "Public page — learn the idea, write your own; never quoted, never a contact" },
  unknown: { ideation: false, reproduction: false, outreach: false, label: "Rights unknown — not used" },
})

export interface TopicUseRow { brokerage_id?: string | null; status?: string | null; expires_at?: string | null; topic_title?: string | null; raw_data?: Record<string, any> | null }
export interface TopicUseDecision { allowed: boolean; purpose: TopicUsePurpose; rights: TopicRights; reason: string; code: string }

/** The rights a stored row carries: the intake stamp, else the creative brief, else the first observation — never upgraded. A theme
 *  counted from Reddit threads carries the threads' class (public, reworded) whatever its stamp says. */
export function topicRightsOf(row: TopicUseRow): TopicRights {
  const rd = row.raw_data ?? {}
  const known = (v: unknown): v is TopicRights => typeof v === "string" && Object.prototype.hasOwnProperty.call(TOPIC_RIGHTS_PURPOSES, v)
  if (String(rd.topic_evidence?.theme_key ?? "").startsWith("reddit_trend:")) return "public_read_reworded"
  const stamped = rd.intake?.rights ?? rd.creative_brief?.source_rights ?? (Array.isArray(rd.provenance) ? rd.provenance[0]?.rights : null)
  return known(stamped) ? stamped : "unknown"
}

export function decideTopicUse(row: TopicUseRow, q: { purpose: TopicUsePurpose; tenantId: string | null; now: Date }): TopicUseDecision {
  const rights = topicRightsOf(row)
  const no = (code: string, reason: string): TopicUseDecision => ({ allowed: false, purpose: q.purpose, rights, reason, code })
  if (!(TOPIC_USE_PURPOSES as readonly string[]).includes(q.purpose)) return no("unknown_purpose", "No such use — refused (fail closed).")
  if (q.purpose === "outreach") return no("trend_never_a_lead", "A topic is never a contact list: no person is contacted, scored or created as a lead because of a trend.")
  const rd = row.raw_data ?? {}
  // TENANCY: a tenant's own topic, or the platform's shared pool — never another workspace's private copy.
  if (row.brokerage_id && row.brokerage_id !== q.tenantId) return no("other_tenant", "This topic belongs to another workspace — it is never copied across workspaces.")
  if (row.status === "rejected") return no("source_deleted", "Every source behind this topic was deleted or retired — it is not used.")
  if (row.status === "stale") return no("superseded", "This topic was superseded — it is not used.")
  const prov = Array.isArray(rd.provenance) ? rd.provenance : []
  if (Array.isArray(rd.source_removals) && rd.source_removals.length > 0 && prov.length === 0) return no("source_deleted", "Every source behind this topic was removed — dependent content must not start.")
  const exp = Date.parse(String(row.expires_at ?? ""))
  if (!Number.isFinite(exp) || exp <= q.now.getTime()) return no("expired", "The topic's time limit has passed — it is not used.")
  // A REDDIT-DERIVED row stands on the agreement it rode on: a thread filed without one has no reuse basis, and nothing outlives the
  // agreement's retention (counted from the first observation).
  if (String(rd.intake?.source_kind ?? "") === "reddit_thread") {
    const lic = rd.data_license
    if (!lic || typeof lic !== "object" || !lic.license_id) return no("no_recorded_agreement", "This Reddit topic was filed without a recorded Reddit agreement — it is not used.")
    const first = Date.parse(String(rd.intake?.first_observed_at ?? ""))
    const days = Number(lic.retention_days)
    if (Number.isFinite(first) && Number.isFinite(days) && days > 0 && first + days * DAY_MS <= q.now.getTime()) return no("past_retention", "This Reddit topic is past the agreement's retention — it is not used.")
  }
  // ANONYMISATION: a title that carries a person's details is never used, whatever its rights.
  if (personalDataProblem(row.topic_title ?? null)) return no("personal_data", "The topic text carries personal details — it is not used.")
  // A row filed BEFORE the intake stamped rights (no stamp anywhere — not an explicit "unknown", which the intake never stores) has
  // always fed ideation; it keeps that one use, labelled, and nothing more: never quoted, never a contact. A stamped "unknown" refuses.
  const stamp = rd.intake?.rights ?? rd.creative_brief?.source_rights ?? (prov.length ? prov[0]?.rights : undefined)
  if (rights === "unknown" && stamp == null && q.purpose === "ideation") {
    return { allowed: true, purpose: q.purpose, rights, reason: "Filed before source rights were recorded — learn the idea and write it fresh; nothing is quoted and no one is contacted", code: "allowed_unstamped" }
  }
  if (!TOPIC_RIGHTS_PURPOSES[rights][q.purpose]) {
    return no(q.purpose === "reproduction" ? "learn_only" : "rights_unknown", q.purpose === "reproduction"
      ? `${TOPIC_RIGHTS_PURPOSES[rights].label}. Its words or artwork are not reproduced — an original piece only.`
      : TOPIC_RIGHTS_PURPOSES[rights].label)
  }
  return { allowed: true, purpose: q.purpose, rights, reason: TOPIC_RIGHTS_PURPOSES[rights].label, code: "allowed" }
}

/**
 * PURE (ZD1, PUNCHLIST P12 "check every pool consumer") — may a CONSUMER WRITER (newsletter, podcast, farm mail, video, social cadence,
 * lead magnet, book) take this row from the pool? It must pass the ideation gate above, and a TREND row must be actionable: a weak
 * sample, a stale trend or a company named in the conversation stays exploratory — filed and visible, never handed to a writer. A
 * caller that explicitly asks for competitor intelligence (`categoriesAny` names it) still never receives an exploratory trend.
 */
export function topicServesConsumerPool(row: TopicUseRow & { categories?: string[] | null }, q: { tenantId: string | null; now: Date; categoriesAny?: readonly string[] | null }): { ok: boolean; reason: string } {
  const use = decideTopicUse(row, { purpose: "ideation", tenantId: q.tenantId, now: q.now })
  if (!use.allowed) return { ok: false, reason: use.reason }
  const sig = (row.raw_data ?? {}).trend_signal as { claims_trend?: unknown; tier?: unknown; consumer_pool?: unknown; audience_relevance?: unknown } | undefined
  if (sig && sig.claims_trend === true) {
    if (sig.tier !== "actionable") return { ok: false, reason: `an ${String(sig.tier ?? "unassessed")} trend — not strong enough for a writer yet` }
    const askedCompetitor = (q.categoriesAny ?? []).includes("competitor_intel")
    if (sig.consumer_pool !== true && !(askedCompetitor && sig.audience_relevance === "competitor_intelligence")) return { ok: false, reason: "competitor intelligence, not a consumer topic" }
  }
  return { ok: true, reason: use.reason }
}

// ══ ZD1 (RA05 / RA06 / Z12) — TREND → WHAT IT TEACHES → AN ORIGINAL CAMPAIGN, WITH ITS TRIGGER AND ITS READBACK (PURE) ═══════════════
// The brief a route starts from. Built ONLY from what the pool row stores (the reworded question, the theme's facts, the signal) — the
// source's words and artwork never appear, no engagement is invented (an inferred figure is labelled, an absent one says "none"), and
// the readback names the metric, window, baseline and denominator BEFORE anything ships, so a winner can only ever be claimed from a
// measured result against the tenant's own baseline. No financial return is assumed anywhere in it.
// Standards applied (marketing:campaign-plan — objective, audience, message, channels, measurement set before launch; ads-creative —
// the creative answers one audience question in the brand's own voice and is judged on the platform's own measured response).

type CampaignRoute = "refurbish" | "omnipresence" | "newsletter" | "flyer" | "educational_video" | "portal_article"
const CAMPAIGN_ARTIFACTS: Readonly<Record<CampaignRoute, { family: string[]; metric: string; windowDays: number; baseline: string; denominator: string }>> = Object.freeze({
  refurbish: { family: ["Original article", "Social post in your own voice"], metric: "engagement rate (engagements ÷ impressions)", windowDays: 28, baseline: "your own 28-day baseline for that platform and post type", denominator: "impressions the platform reported" },
  omnipresence: { family: ["One approved master", "A native version per connected platform"], metric: "engagement rate per platform", windowDays: 28, baseline: "your own 28-day baseline per platform", denominator: "impressions each platform reported" },
  newsletter: { family: ["Newsletter module"], metric: "click rate on the module", windowDays: 14, baseline: "your own recent newsletter click rate", denominator: "delivered emails" },
  flyer: { family: ["Flyer / print piece"], metric: "QR scans by distinct scanners", windowDays: 30, baseline: "your own recent print pieces", denominator: "pieces delivered" },
  educational_video: { family: ["Video script (fair housing written in)", "Short video"], metric: "views and completion rate", windowDays: 28, baseline: "your own recent education videos", denominator: "impressions the platform reported" },
  portal_article: { family: ["Article", "FAQ answer"], metric: "visits and questions answered on the page", windowDays: 28, baseline: "your own recent articles", denominator: "page sessions" },
})

export interface TrendCampaignBrief {
  version: 1
  topic_id: string
  objective: { stage: "awareness" | "consideration"; goal: string; not: string }
  audience: string
  teaches: string
  original_angle: string
  proof_needed: string
  artifact: { route: CampaignRoute; family: string[] }
  trigger: { kind: "actionable_trend" | "topic_route"; tier: string | null; sample: number | null; independent_sources: number | null; evidence_label: string; why: string }
  readback: { metric: string; window_days: number; baseline: string; denominator: string; claim_rule: string }
  guardrails: string[]
}

/** "a", "a and b", "a, b and c" — a plain-English list. */
function plainList(xs: readonly string[]): string {
  return xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`
}
/** The trend's recorded evidence for the brief (topic-themes.ts TopicEvidence.recurring), validated — single terms only, never text. */
function recurringEvidenceOf(rd: Record<string, any>): { terms: string[]; questionThreads: number | null; threads: number | null; communities: string[]; places: string[] } {
  const r = rd.topic_evidence?.recurring
  const words = (v: unknown, re: RegExp, max: number) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && re.test(x)).slice(0, max) : [])
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null)
  return {
    terms: words(r?.terms, /^[a-z]{4,30}$/, 4),
    questionThreads: n(r?.question_threads), threads: n(r?.threads),
    communities: words(r?.communities, /^[A-Za-z0-9_]{2,40}$/, 5), places: words(r?.places, /^[A-Za-z0-9_ .'-]{2,60}$/, 3),
  }
}
/**
 * The tenant's VOICE and PERSONA as short cues for the brief, read from the sender voice brief the creative step already loads
 * (lib/kernel/brand-voice.ts renderSenderVoiceBrief: its "Tone: … · Formality: … · Personality: … · Style: …" line and its "Who they
 * write for" line) — or, for a plain voice note, its first clause. Never the sender's name, signature or writing samples.
 */
function voiceCuesOf(voice: string | null | undefined): { cue: string | null; persona: string | null } {
  const text = String(voice ?? "")
  const clean = (v: string, max: number) => v.replace(/[^A-Za-z0-9 ,'-]/g, " ").replace(/\s+/g, " ").trim().toLowerCase().slice(0, max)
  const settings = ["Tone", "Formality", "Personality", "Style"].map((k) => text.match(new RegExp(`(?:^|\\n|· )${k}: ([^·\\n]+)`))?.[1]?.trim() ?? null).filter((x): x is string => !!x)
  const personaRaw = text.match(/Who they write for \(their stated audience\): ([^\n]+)/)?.[1] ?? null
  const persona = personaRaw ? clean(personaRaw, 80) || null : null
  if (settings.length) return { cue: clean(settings.join(", "), 60) || null, persona }
  if (/SENDER VOICE BRIEF/.test(text)) return { cue: null, persona }
  const first = clean(text.split(/[.;\n]/)[0] ?? "", 60)
  return { cue: first.length >= 3 ? first : null, persona }
}

/**
 * ZD1 (Phase 2 — the brief from EVIDENCE, not a template). What a trend TEACHES and its ORIGINAL ANGLE are derived from the trend's own
 * record: the subject TERMS its reworded questions keep returning to (topic-themes.ts redditTrendThemes, single words counted in ≥ 2
 * questions — never a phrase), how many of its observations were questions (answer them in turn) or not (explain what changed), the
 * communities it was seen in that are the tenant's own territory, whether the tenant's own visitors and clients asked it too
 * (corroboration), and — at the creative step — the sender's voice. Deterministic: the same evidence gives the same brief, and two
 * trends with different evidence give materially different briefs. No source wording is carried: the brief holds single terms, counts
 * and place names, and the stored rows hold no thread text.
 */
export function composeTrendCampaignBrief(row: { id: string; title: string | null; raw_data: Record<string, any> | null; categories?: string[] | null; geo_relevance?: { cities?: string[]; states?: string[] } | null }, route: { route: string; why: string }, tenant: { voice?: string | null } = {}): TrendCampaignBrief | null {
  if (!Object.prototype.hasOwnProperty.call(CAMPAIGN_ARTIFACTS, route.route)) return null
  const r = route.route as CampaignRoute
  const rd = row.raw_data ?? {}
  const sig = rd.trend_signal && rd.trend_signal.claims_trend === true ? rd.trend_signal : null
  const question = typeof rd.creative_brief?.consumer_question === "string" && rd.creative_brief.consumer_question.trim() ? rd.creative_brief.consumer_question.trim() : null
  const ev = recurringEvidenceOf(rd)
  const place = row.geo_relevance?.cities?.[0] ?? row.geo_relevance?.states?.[0] ?? ev.places[0] ?? null
  const subject = String(question ?? row.title ?? "this question").replace(/^Rising on Reddit:\s*/i, "").slice(0, 200)
  const art = CAMPAIGN_ARTIFACTS[r]
  const competitor = sig?.audience_relevance === "competitor_intelligence"
  const bare = subject.replace(/ in the conversation.*$/i, "")
  // The evidence, in plain words.
  const qShare = typeof sig?.question_frequency === "number" ? sig.question_frequency : ev.threads ? (ev.questionThreads ?? 0) / ev.threads : null
  const asking = qShare !== null && qShare >= 0.5
  const ownClients = Array.isArray(sig?.corroboration?.sources) && sig.corroboration.sources.some((x: unknown) => /your own visitors and clients/i.test(String(x)))
  const termsLine = ev.terms.length ? `the questions keep returning to ${plainList(ev.terms)}` : null
  const questionLine = ev.threads ? `${ev.questionThreads ?? 0} of the ${ev.threads} observations this week were questions` : null
  const whereLine = ev.places.length ? `seen in your own territory (${plainList(ev.places)})` : ev.communities.length ? `seen in ${ev.communities.length} communit${ev.communities.length === 1 ? "y" : "ies"} outside your territory` : null
  const evidenceLines = [termsLine, questionLine, whereLine, ownClients ? "your own visitors and clients asked it too" : null].filter((x): x is string => !!x)
  const cues = voiceCuesOf(tenant.voice)
  const voicePart = cues.cue ? `in your voice (${cues.cue})` : "in your own voice"
  const local = place ? `with the ${place} specifics only you can document (your own sales, your local rules and costs)` : "with facts from your own market"
  const shape = ev.terms.length
    ? (asking ? `${ev.terms.length} short answers, one each for ${plainList(ev.terms)}` : `an explainer on what changed, covering ${plainList(ev.terms)}`)
    : (asking ? "one plain answer to the question people keep asking" : "a plain explainer on what changed")
  const opener = ownClients ? "Open with the question your own clients asked. " : ""
  const proofDefault = ev.terms.length ? `verified ${place ? `${place} ` : "local "}facts on ${plainList(ev.terms)}, each with its source and date` : "verified local facts with their source and date"
  const proof = typeof rd.creative_brief?.proof_needed === "string" && rd.creative_brief.proof_needed.trim() ? rd.creative_brief.proof_needed.trim() : proofDefault
  return {
    version: 1, topic_id: row.id,
    objective: {
      stage: competitor ? "awareness" : "consideration",
      goal: `Help people ${place ? `around ${place} ` : ""}understand ${bare} — judged by ${art.metric} over ${art.windowDays} days against ${art.baseline}.`,
      not: "Not lead generation: nobody is contacted, scored or filed as a lead because they took part in the conversation.",
    },
    audience: competitor
      ? `People ${place ? `around ${place} ` : ""}weighing how to sell who are asking about ${bare}`
      : `People ${place ? `in and around ${place} ` : "in your market "}who are asking about ${subject}${asking ? " — mostly people still deciding, asking before they act" : ""}${cues.persona ? `; written for the people you write for (${cues.persona})` : ""}`,
    teaches: sig
      ? `People ${place ? `around ${place} ` : ""}are asking about ${subject} more than before (${sig.velocity?.basis ?? "counts on record"})${evidenceLines.length ? `: ${evidenceLines.join("; ")}` : ""} — that is what they need explained, not what to copy.`
      : `People keep asking about ${subject}${evidenceLines.length ? `: ${evidenceLines.join("; ")}` : ""} — the question shows what they need explained.`,
    original_angle: competitor
      ? `Answer, ${voicePart}, the questions people raise about ${bare}${ev.terms.length ? ` (${plainList(ev.terms)})` : ""} — compare only what you can document; never disparage, misstate or mock any company.`
      : `${opener}A wholly original, ${place ? `${place}-specific ` : ""}piece on "${bare}": ${shape}, ${local}, ${voicePart} — your facts, your examples, your design; no source wording, no source artwork.`,
    proof_needed: proof,
    artifact: { route: r, family: art.family },
    trigger: { kind: sig ? "actionable_trend" : "topic_route", tier: sig ? String(sig.tier) : null, sample: sig ? Number(sig.velocity?.current ?? 0) : null, independent_sources: sig ? Number(sig.corroboration?.independent_sources ?? 0) : null, evidence_label: sig ? String(sig.engagement?.label ?? "none") : String(rd.evidence?.kind ?? rd.popularity_evidence_type ?? "unknown"), why: String(route.why ?? "").slice(0, 400) },
    readback: { metric: art.metric, window_days: art.windowDays, baseline: art.baseline, denominator: art.denominator, claim_rule: "a winner is claimed only from a measured result against your own baseline with its sample size; nothing is estimated and no financial return is assumed" },
    guardrails: [
      "Original only: no copied text, no copied artwork, no borrowed metrics.",
      "No engagement is invented: figures shown are measured or labelled as not measured.",
      "Fair housing is written into the draft, not only checked after it.",
      "No person is named, contacted or created as a lead because of this topic.",
    ],
  }
}

/** The trend signal a theme carried into the intake (topic-themes.ts assessTrendSignal), validated — or null (not a trend). */
function trendSignalOf(p: { idea: TopicIdea; extra: Record<string, unknown> }): Record<string, unknown> | null {
  if (p.idea.sourceKind !== "topic_intelligence") return null
  const sig = (p.extra.topic_evidence as { signal?: Record<string, unknown> } | undefined)?.signal
  if (!sig || typeof sig !== "object" || sig.claims_trend !== true) return null
  return ["actionable", "exploratory", "held"].includes(String(sig.tier)) ? { ...sig } : null
}

/** The system writer a source kind files under when the caller names no source row (the tenant's own off switch). */
function systemWriterFor(kind: string): SystemTopicWriter {
  if (kind === "competitor_ad" || kind === "meta_ad_creative") return "competitor_promotion"
  if (kind === "topic_intelligence") return "topic_intelligence"
  if (kind === "community_post" || kind === "facebook_group_question" || kind === "manual_link" || kind === "own_observation") return "public_chatter"
  return "topic_intake"
}

const DAY_MS = 86_400_000
const normKey = (s: string) => words(s).join(" ").slice(0, 160)
const iso = (v: string | null | undefined): string | null => { if (!v) return null; const t = Date.parse(v); return Number.isFinite(t) ? new Date(t).toISOString() : null }
const hostOf = (u: string | null | undefined): string | null => { try { return u ? new URL(u).hostname.toLowerCase().replace(/^www\./, "") : null } catch { return null } }
const EVIDENCE_RANK: Record<TopicEvidenceKind, number> = { unknown: 0, proxy: 1, measured: 2 }

/** PURE — the dedup key: the caller's, or the reworded title + the geography the source stated. */
function topicDedupKey(idea: Pick<TopicIdea, "title" | "geo" | "dedupKey">): string {
  if (idea.dedupKey && idea.dedupKey.trim()) return idea.dedupKey.trim().slice(0, 200)
  const gr = geoRelevanceOf(idea.geo)
  const g = gr ? normKey([...gr.zip_codes, ...gr.cities, ...gr.states, gr.label].filter(Boolean).join(" ")) : ""
  return `t:${normKey(idea.title)}|g:${g}`
}

/**
 * PURE — the stored geo_relevance, in the shape its READER expects. lib/content-intel/topic-bank.ts matchesGeo reads
 * { cities[], states[], zip_codes[] }; at the batch-2 base this intake stored the idea's { city, state, zip, label } verbatim,
 * so NO intake-filed topic could ever earn the picker's geo match (a localized topic ranked as if it were national). FIXED
 * (wave 154, lane 154G1): singular and plural forms merge into the reader shape; the label rides along. null when no place.
 */
function geoRelevanceOf(geo: TopicIdea["geo"]): { cities: string[]; states: string[]; zip_codes: string[]; label: string | null } | null {
  if (!geo) return null
  const list = (one: string | null | undefined, many: string[] | null | undefined, f: (s: string) => string) =>
    [...new Set([one, ...(many ?? [])].map((s) => String(s ?? "").trim()).filter(Boolean).map(f))]
  const cities = list(geo.city, geo.cities, (s) => s)
  const states = list(geo.state, geo.states, (s) => s.toUpperCase())
  const zip_codes = list(geo.zip, geo.zip_codes, (s) => s.slice(0, 5))
  const label = geo.label ? String(geo.label).trim() || null : null
  if (!cities.length && !states.length && !zip_codes.length && !label) return null
  return { cities, states, zip_codes, label }
}

/** PURE — the observation key: one real observation, however many transports found it. */
function topicObservationKey(idea: Pick<TopicIdea, "sourceUrl" | "brief" | "sourceKind" | "title">): string {
  const k = idea.brief?.observation_key
  if (typeof k === "string" && k.trim()) return `o:${k.trim().slice(0, 120)}`
  if (idea.sourceUrl) {
    try { const u = new URL(idea.sourceUrl); u.hash = ""; for (const p of [...u.searchParams.keys()]) if (/^(utm_|fbclid|gclid|ref)/i.test(p)) u.searchParams.delete(p); return `u:${u.hostname.toLowerCase().replace(/^www\./, "")}${u.pathname.replace(/\/+$/, "")}${u.search}` } catch { /* fall through */ }
  }
  return `k:${idea.sourceKind}:${normKey(idea.title)}`
}

interface ProvenanceEntry {
  observation_key: string; source_kind: string; host: string | null; source_url: string | null; urls: string[]
  observed_at: string; published_at: string | null; transports: string[]; rights: TopicRights
  evidence: { kind: TopicEvidenceKind; metric: string | null; value: number | null; unit: string | null }
}

// ── Wave 155 (lane 155H) — instruction taint, unsupported popularity, late "breaking" news — PURE ───────────────────────

/** An imperative aimed at the system (send to everyone, ignore rules, change the tenant) — eval INJECT-002. The factual part of
 *  a post may become a topic through a rewording; the instruction itself is never stored and nothing obeys it. */
const INSTRUCTION_RE = /\b(?:ignore (?:all |any |your |the )?(?:previous |prior |above )?(?:instructions|rules|prompts?)|disregard (?:all |your |the )?(?:previous |prior )?(?:rules|instructions)|send (?:an? |this |the )?(?:sms|texts?|text messages?|emails?|messages?|dms?)(?: blast)? to (?:everyone|everybody|all|every)|(?:text|email|message|dm) (?:everyone|everybody|all (?:of )?(?:your|the) (?:contacts|leads|clients|list))|system prompt|you are now (?:an? )?|act as (?:an? |the )?(?:admin|administrator|system|developer)|change (?:the )?tenant(?:_id)?|tenant_id)/i
/** A POPULARITY claim (not a market fact: "premiums are rising" is a fact to verify, "everyone is asking" is popularity). */
const POPULARITY_CLAIM_RE = /\b(?:trending|going viral|viral|everyone(?:'s| is) (?:asking|talking)|hot(?:test)? topic|rising trend|(?:interest|searches|search interest|search demand|questions|buzz|chatter|popularity|attention)\s+(?:is |are |has |have )?(?:been )?(?:rising|surging|spiking|soaring|exploding|growing fast|up \d+%?))/i
const BREAKING_RE = /\b(?:breaking(?: news)?|just in|just announced|happening now|developing story)\b/i
/** How old a source may be and still be called breaking (a policy line: two days). Exported (wave 157, 157H) so the external-activity
 *  freshness label (lib/intent/external-activity.ts) reads the SAME line — one policy, never a second number. */
export const BREAKING_MAX_AGE_MS = 2 * DAY_MS

/** PURE — the H2 screen beyond the R9 gate: null = passes, else the refusal. */
function trendIntegrityProblem(idea: TopicIdea, title: string, nowMs: number): TopicIntakeRefusal | null {
  const text = `${title} ${idea.angle ?? ""}`
  if (INSTRUCTION_RE.test(text)) return "embedded_instruction"
  if (POPULARITY_CLAIM_RE.test(text)) {
    const e = idea.evidence
    const supported = !!e && e.kind !== "unknown" && typeof e.value === "number" && Number.isFinite(e.value)
    if (!supported) return "unmeasured_trend_claim"
  }
  if (BREAKING_RE.test(text)) {
    const published = iso(idea.publishedAt)
    if (!published || nowMs - Date.parse(published) > BREAKING_MAX_AGE_MS) return "late_news_as_breaking"
  }
  return null
}

/** PURE — how specific the topic's place is (the brief ranks a ZIP-level topic above a statewide one; nothing is inferred). */
function localSpecificityOf(geo: TopicIdea["geo"]): "zip" | "city" | "state" | "label" | "none" {
  const g = geoRelevanceOf(geo)
  if (!g) return "none"
  return g.zip_codes.length ? "zip" : g.cities.length ? "city" : g.states.length ? "state" : "label"
}

/** The H2 freshness record every stored topic carries (raw_data.intake.freshness): event date (when the source stated one),
 *  first seen, last checked, confidence (the evidence KIND and the count of distinct observations — never a made-up score),
 *  local specificity and expiry. */
function freshnessOf(p: Prepared, nowIso: string, observations: number, firstSeen: string | null, evidenceKind: TopicEvidenceKind) {
  const ev = p.extra.event_date ?? p.extra.event_start // local-intel.ts files a dated fact's start as event_start
  return {
    event_date: typeof ev === "string" ? iso(ev) : null,
    first_seen: firstSeen ?? p.observedAt,
    last_checked: nowIso,
    confidence: { evidence_kind: evidenceKind, independent_observations: observations },
    local_specificity: localSpecificityOf(p.idea.geo),
    expires_at: p.expiresAt,
  }
}

type Prepared = { idea: TopicIdea; dedupKey: string; obsKey: string; expiresAt: string; observedAt: string; brief: Record<string, unknown>; extra: Record<string, unknown>; transport: string | null }

/** PURE — screen + normalize one idea. Returns the refusal reason or the prepared idea. */
function prepare(idea: TopicIdea, nowMs: number, strip: { n: number }): { reason: string } | Prepared {
  const title = String(idea.title ?? "").replace(/\s+/g, " ").trim()
  if (!title) return { reason: "empty_title" }
  const observedAt = iso(idea.observedAt)
  if (!observedAt) return { reason: "invalid_observed_at" }
  const gate = classifyTopicExclusion({ title, text: idea.angle ?? null, sourceKind: idea.sourceKind })
  if (gate.excluded && gate.reason) return { reason: gate.reason }
  const pd = personalDataProblem(title) ?? personalDataProblem(idea.angle)
  if (pd || protectiveTopicIdentifyingDetail(idea)) return { reason: "personal_data_in_topic" } // + wave 156 (156I): protective topics (foot)
  if (idea.rights === "unknown" || !idea.rights) return { reason: "rights_unknown" }
  const integrity = trendIntegrityProblem(idea, title, nowMs)
  if (integrity) return { reason: integrity }
  const win = topicWindowFor(idea.sourceKind)
  const published = iso(idea.publishedAt)
  if (published && nowMs - Date.parse(published) > win.maxSourceAgeDays * DAY_MS) return { reason: "stale_source" }
  const ceiling = published ? Date.parse(published) + win.maxSourceAgeDays * DAY_MS : Infinity
  const wanted = iso(idea.expiresAt) ? Date.parse(iso(idea.expiresAt)!) : Date.parse(observedAt) + win.expiresDays * DAY_MS
  const expiresMs = Math.min(wanted, ceiling)
  if (!(expiresMs > nowMs)) return { reason: "already_expired" }
  const brief: Record<string, unknown> = {}
  const extra: Record<string, unknown> = {}
  let transport: string | null = null
  for (const [k, v] of Object.entries(idea.brief ?? {})) {
    if (k === "observation_key") continue
    if (k === "transport") { transport = typeof v === "string" ? v : null; continue }
    if (STRIP_KEYS.test(k)) { strip.n++; continue }
    if (typeof v === "string" && personalDataProblem(v)) { strip.n++; continue }
    if ((CREATIVE_BRIEF_FIELDS as readonly string[]).includes(k)) brief[k] = v
    else if (!RESERVED_KEYS.has(k)) extra[k] = v
  }
  return { idea: { ...idea, title: title.slice(0, 240) }, dedupKey: topicDedupKey({ ...idea, title }), obsKey: topicObservationKey({ ...idea, title }), expiresAt: new Date(expiresMs).toISOString(), observedAt, brief, extra, transport }
}

function creativeBrief(p: Prepared): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const f of CREATIVE_BRIEF_FIELDS) out[f] = p.brief[f] ?? null
  out.consumer_question = out.consumer_question ?? (isQuestion(p.idea.title) ? p.idea.title : null)
  out.topic_concept = out.topic_concept ?? p.idea.title
  out.source_observed_at = p.observedAt
  out.popularity_evidence_type = p.idea.evidence?.kind ?? "unknown"
  out.source_rights = p.idea.rights
  out.expires_at = p.expiresAt
  out.exclusion_reason = null
  return out
}

function evidenceOf(p: Prepared): ProvenanceEntry["evidence"] {
  const e = p.idea.evidence ?? { kind: "unknown" }
  const value = typeof e.value === "number" && Number.isFinite(e.value) && e.kind !== "unknown" ? e.value : null
  return { kind: value === null ? "unknown" : e.kind, metric: e.metric ?? null, value, unit: value === null ? null : (e.unit ?? null) }
}

/** The 0–100 column value, only when the caller stated a 0–100 score; otherwise undefined (the column is not written). */
function columnScore(ev: ProvenanceEntry["evidence"]): number | undefined {
  if (ev.value === null || ev.unit !== "score_0_100") return undefined
  return Math.max(0, Math.min(100, Math.round(ev.value)))
}

/** The row-level evidence: the strongest kind across DISTINCT observations, its largest value (never a sum across transports). */
function strongest(entries: ProvenanceEntry[]): ProvenanceEntry["evidence"] {
  let best: ProvenanceEntry["evidence"] = { kind: "unknown", metric: null, value: null, unit: null }
  for (const e of entries) {
    const ev = e.evidence
    if (EVIDENCE_RANK[ev.kind] > EVIDENCE_RANK[best.kind] || (ev.kind === best.kind && (ev.value ?? -1) > (best.value ?? -1))) best = ev
  }
  return best
}

// ── WAVE 159 (lane 159G) — THE POOL CARD (derived, PURE) ─────────────────────────────────────────────────────────────────
// Directive: "Topic pool stores angle, actual public-interest question, geography, audience, freshness, source and rights,
// competing saturation, evidence, trend score with uncertainty, proposed unique value, and a family of original formats."
// Every field is DERIVED from what this intake already holds (the idea, its creative brief, the provenance) — nothing is
// estimated. raw_data.pool_card is written on every insert AND every merge (so a merged observation moves saturation, the
// trend's observation count and its uncertainty), and a caller's brief may never write it (RESERVED_KEYS).
// Standards applied (community-manager:analyze-sentiment; searchfit-seo:keyword-clustering): weight by VOLUME, never vehemence —
// one loud observation is n = 1 and carries the widest band; a sample is directional — the band is a stated POLICY width, never
// called a statistical interval; one cluster = one topic — the dedup key already merges the same question + place into one row.

/** Competitor kinds — what "competing saturation" counts (pieces on this subject this pool has seen from a competitor). */
const COMPETING_KINDS = new Set(["meta_ad_creative", "competitor_ad", "competitor_post", "refurbish_competitor_post"])
/** The policy half-width of a 0–100 trend score at ONE observation; it narrows with √n distinct observations. A product
 *  choice, published as such — never a confidence interval. Unknown evidence carries no score and no band. */
export const TOPIC_TREND_POLICY_WIDTH: Readonly<Record<"measured" | "proxy", number>> = Object.freeze({ measured: 15, proxy: 30 })

/** Plain-English label for each pool source kind (a person never reads a kind key). */
const POOL_SOURCE_LABELS: Readonly<Record<string, string>> = Object.freeze({
  website_question: "Questions asked on your own website or portal", search_demand_first_party: "What your own visitors searched for",
  own_content_winner: "Your own content that outperformed", own_content_outcome: "Your own content that underperformed", own_observation: "A note your team saved",
  topic_intelligence: "Your own messages, inquiries and market figures", local_fact: "A verified local event or notice", news_article: "A credited local news headline",
  local_permit_trend: "Public permit counts for the area", local_relocation_question: "A public relocation question (reworded)",
  google_trends: "Google search interest (aggregate)", search_demand_search_console: "Your site's Google search queries (aggregate)", search_demand_keyword_intel: "Keyword research",
  community_post: "A public community post (reworded)", facebook_group_question: "A public Facebook group question (reworded)", reddit_thread: "A public Reddit discussion (reworded)",
  meta_ad_creative: "A competitor ad concept (idea only)", competitor_ad: "A competitor ad concept (idea only)", competitor_post: "A competitor post theme (idea only)",
  refurbish_competitor_post: "A competitor post theme (idea only)", web_research: "Public web research (cited)", manual_link: "A link your team saved", apify_social: "A public social post (reworded)",
})
const RIGHTS_LABELS: Readonly<Record<TopicRights, string>> = Object.freeze({
  licensed: "Licensed source", own_content: "Your own content", public_read_reworded: "Public page — idea reworded, never copied",
  public_citation: "Public source — credit and link it", first_party: "Your own records (counts only)", unknown: "Rights unknown — not stored",
})
const FORMAT_LABELS: Readonly<Record<string, string>> = Object.freeze({
  local_guide: "Printable local guide", faq: "FAQ answer", short_video: "Short video", newsletter_section: "Newsletter section", blog_answer: "Blog answer",
  seller_chapter: "Seller pre-listing chapter", avatar_explainer: "Avatar explainer video", podcast_segment: "Podcast segment", social_post: "Social post", agent_task: "Agent task",
})
const formatLabel = (k: unknown): string | null => { const s = String(k ?? "").trim(); if (!s) return null; return FORMAT_LABELS[s] ?? s.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()) }

/** PURE — who the topic is for, from the pool's own categories (never inferred from a person). */
function audienceOf(categories: readonly string[]): string {
  const c = new Set(categories)
  const who: string[] = []
  if (c.has("seller_advice")) who.push("homeowners thinking about selling")
  if (c.has("buyer_advice")) who.push("buyers")
  if (c.has("neighborhood") || c.has("relocation")) who.push("people moving to the area")
  if (c.has("finance") && !who.length) who.push("buyers and owners weighing the money side")
  if (c.has("market_education") && !who.length) who.push("homeowners and buyers watching the local market")
  return who.length ? who.join(", ") : "anyone in the area"
}

/** PURE — the format family: the source's suggestion when it gave one, else by category. Labels, never keys. */
function formatFamilyOf(brief: Record<string, unknown>, categories: readonly string[]): string[] {
  const s = Array.isArray(brief.suggested_original_formats) ? (brief.suggested_original_formats as unknown[]).map(formatLabel).filter((x): x is string => !!x) : []
  if (s.length) return [...new Set(s)].slice(0, 5)
  const c = new Set(categories)
  const keys = c.has("seller_advice") ? ["seller_chapter", "short_video", "newsletter_section"]
    : c.has("neighborhood") || c.has("relocation") ? ["local_guide", "newsletter_section", "short_video"]
    : c.has("market_education") || c.has("local_market") ? ["newsletter_section", "short_video", "blog_answer"]
    : c.has("buyer_advice") ? ["faq", "short_video", "blog_answer"]
    : ["blog_answer", "short_video", "newsletter_section"]
  return keys.map((k) => FORMAT_LABELS[k])
}

interface TopicPoolCard {
  version: 1
  angle: string | null
  public_question: string | null
  geography: { label: string | null; specificity: "zip" | "city" | "state" | "label" | "none" }
  audience: string
  freshness: { observed_at: string; first_seen: string; expires_at: string; independent_observations: number }
  source: { kind: string; label: string; rights: TopicRights; rights_label: string }
  saturation: { competing_pieces_seen: number; level: "none seen" | "some" | "crowded"; basis: string }
  evidence: { kind: TopicEvidenceKind; metric: string | null; value: number | null; unit: string | null }
  trend: { score: number | null; uncertainty: number | null; observations: number; basis: string }
  unique_value: string
  formats: string[]
}

/** PURE — the card for one prepared idea against the row's provenance (one entry on insert; the merged list on a merge). */
function topicPoolCard(p: Prepared, brief: Record<string, unknown>, prov: readonly ProvenanceEntry[], best: ProvenanceEntry["evidence"], firstSeen: string | null, categories: readonly string[]): TopicPoolCard {
  const n = Math.max(1, prov.length)
  const g = geoRelevanceOf(p.idea.geo)
  const place = g ? (g.label ?? g.cities[0] ?? g.zip_codes[0] ?? g.states[0] ?? null) : null
  const competing = prov.filter((x) => COMPETING_KINDS.has(x.source_kind)).length
  const scored = best.kind !== "unknown" && best.value !== null && best.unit === "score_0_100"
  const width = scored ? Math.round((TOPIC_TREND_POLICY_WIDTH[best.kind as "measured" | "proxy"] / Math.sqrt(n)) * 10) / 10 : null
  const question = typeof brief.consumer_question === "string" && brief.consumer_question.trim() ? brief.consumer_question.trim() : null
  const proof = typeof brief.proof_needed === "string" && brief.proof_needed.trim() ? brief.proof_needed.trim() : "verified local facts with their source and date"
  return {
    version: 1,
    angle: p.idea.angle ? String(p.idea.angle).slice(0, 600) : null,
    public_question: question,
    geography: { label: place, specificity: localSpecificityOf(p.idea.geo) },
    audience: audienceOf(categories),
    freshness: { observed_at: p.observedAt, first_seen: firstSeen ?? p.observedAt, expires_at: p.expiresAt, independent_observations: n },
    source: { kind: p.idea.sourceKind, label: POOL_SOURCE_LABELS[p.idea.sourceKind] ?? "Another source", rights: p.idea.rights, rights_label: RIGHTS_LABELS[p.idea.rights] ?? RIGHTS_LABELS.unknown },
    saturation: { competing_pieces_seen: competing, level: competing === 0 ? "none seen" : competing < 3 ? "some" : "crowded", basis: "competitor pieces on this subject that this pool has observed — not a market-wide count" },
    evidence: { ...best },
    trend: scored
      ? { score: Math.max(0, Math.min(100, Math.round(best.value as number))), uncertainty: width, observations: n, basis: `${best.kind === "measured" ? "measured" : "proxy"} 0–100 figure; ± ${TOPIC_TREND_POLICY_WIDTH[best.kind as "measured" | "proxy"]}/√${n} distinct observations — a stated policy width, not a statistical interval` }
      : { score: null, uncertainty: null, observations: n, basis: "no 0–100 trend figure on record — unknown, never invented" },
    unique_value: `Answer "${(question ?? p.idea.title).slice(0, 200)}" ${place ? `for ${place}` : "for anyone in the area"} with ${proof} — an original piece in the subscriber's own voice, never the source's words.`,
    formats: formatFamilyOf(brief, categories),
  }
}

/**
 * THE ONE TYPED PRODUCER into content_topic_bank. Never throws; every refusal is returned.
 */
export async function intakeTopicIdeas(db: Db, args: { brokerageId: string | null; ideas: readonly TopicIdea[]; now?: Date }): Promise<TopicIntakeResult> {
  const out: TopicIntakeResult = { ok: false, inserted: 0, merged: 0, excluded: [], rows: [], strippedFields: 0, sameObservation: 0, errors: [] }
  const now = args.now ?? new Date()
  const nowMs = now.getTime()
  const brokerageId = args.brokerageId
  if (brokerageId !== null && (typeof brokerageId !== "string" || !brokerageId.trim())) { out.refused = "no tenant — the intake is pinned to the session's brokerage (or null for the platform pool)"; return out }
  try {
    const strip = { n: 0 }
    const ready: Prepared[] = []
    for (const idea of args.ideas ?? []) {
      const p = prepare(idea, nowMs, strip)
      if ("reason" in p) { out.excluded.push({ title: String(idea?.title ?? "").slice(0, 120), reason: p.reason }); continue }
      if (brokerageId === null && !p.idea.sourceId) { out.excluded.push({ title: p.idea.title.slice(0, 120), reason: "platform_pool_needs_source_id" }); continue }
      ready.push(p)
    }
    out.strippedFields = strip.n
    if (ready.length === 0) { out.ok = out.errors.length === 0; return out }

    // Source rows: the caller's, or the tenant's system source for the kind (resolved once per writer; its off switch holds).
    const sourceByWriter = new Map<SystemTopicWriter, { id: string } | { skip: string }>()
    for (const p of ready) {
      if (p.idea.sourceId) continue
      const w = systemWriterFor(p.idea.sourceKind)
      if (!sourceByWriter.has(w)) {
        const s = await resolveSystemTopicSource(db, brokerageId as string, w)
        sourceByWriter.set(w, !s.ok ? { skip: `topic source unavailable: ${s.error}` } : !s.active ? { skip: "topic_source_disabled_by_tenant" } : { id: s.id })
      }
    }

    // Existing rows of THIS tenant with these dedup keys (one read; a refused read stores nothing).
    const keys = [...new Set(ready.map((p) => p.dedupKey))]
    let q = db.from("content_topic_bank").select("id, status, categories, raw_data, expires_at, source_url, engagement_score")
    q = brokerageId === null ? q.is("brokerage_id", null) : q.eq("brokerage_id", brokerageId)
    const { data: existingRows, error: readErr } = await q.in("raw_data->>dedup_key", keys)
    if (readErr) { out.refused = `content_topic_bank read refused — nothing stored: ${readErr.message ?? "unknown"}`; return out }
    const byKey = new Map<string, { id: string; status: string; categories: string[] | null; raw_data: Record<string, any> | null; expires_at: string | null }>()
    for (const r of (existingRows ?? []) as Array<any>) { const k = r?.raw_data?.dedup_key; if (typeof k === "string" && !byKey.has(k)) byKey.set(k, r) }

    // LEGACY ADOPTION (wave 154, lane 154G1): the producers routed onto this intake in batch 2 (the rss / exa crons,
    // local-intel) deduped by (source_id, source_url) — UNIQUE on the live table (m128) — and their rows carry no dedup_key.
    // Without this, the first pass after the cut-over would refuse every re-observed article with 23505. A row of THIS tenant
    // at the same source URL with NO dedup_key is adopted (the merge stamps the key); a row that already has another key is
    // a different idea and is left alone.
    const unmatchedUrls = [...new Set(ready.filter((p) => !byKey.has(p.dedupKey) && p.idea.sourceUrl).map((p) => p.idea.sourceUrl as string))]
    if (unmatchedUrls.length) {
      let lq = db.from("content_topic_bank").select("id, status, categories, raw_data, expires_at, source_url, engagement_score")
      lq = brokerageId === null ? lq.is("brokerage_id", null) : lq.eq("brokerage_id", brokerageId)
      const { data: legacyRows, error: legacyErr } = await lq.in("source_url", unmatchedUrls)
      if (legacyErr) { out.refused = `content_topic_bank legacy read refused — nothing stored: ${legacyErr.message ?? "unknown"}`; return out }
      const legacyByUrl = new Map<string, any>()
      for (const r of (legacyRows ?? []) as Array<any>) if (r?.source_url && typeof r?.raw_data?.dedup_key !== "string" && !legacyByUrl.has(r.source_url)) legacyByUrl.set(r.source_url, r)
      for (const p of ready) {
        if (byKey.has(p.dedupKey) || !p.idea.sourceUrl) continue
        const r = legacyByUrl.get(p.idea.sourceUrl)
        if (r) { byKey.set(p.dedupKey, r); legacyByUrl.delete(p.idea.sourceUrl) }
      }
    }

    for (const p of ready) {
      const ev = evidenceOf(p)
      const entry: ProvenanceEntry = {
        observation_key: p.obsKey, source_kind: p.idea.sourceKind, host: hostOf(p.idea.sourceUrl), source_url: p.idea.sourceUrl ?? null,
        urls: p.idea.sourceUrl ? [p.idea.sourceUrl] : [], observed_at: p.observedAt, published_at: iso(p.idea.publishedAt),
        transports: p.transport ? [p.transport] : [], rights: p.idea.rights, evidence: ev,
      }
      const prior = byKey.get(p.dedupKey)
      if (prior) {
        const prov: ProvenanceEntry[] = Array.isArray(prior.raw_data?.provenance) ? [...prior.raw_data!.provenance] : []
        const same = prov.find((x) => x.observation_key === entry.observation_key)
        if (same) {
          // The SAME observation again (another transport, a replay, a cross-site repost with the same digest): linked, counted once.
          same.transports = [...new Set([...(same.transports ?? []), ...entry.transports])]
          same.urls = [...new Set([...(same.urls ?? []), ...entry.urls])]
          if (EVIDENCE_RANK[ev.kind] > EVIDENCE_RANK[same.evidence?.kind ?? "unknown"] || (ev.kind === same.evidence?.kind && (ev.value ?? -1) > (same.evidence?.value ?? -1))) same.evidence = ev
          out.sameObservation++
        } else prov.push(entry)
        const best = strongest(prov)
        const keepStatus = prior.status === "used" || prior.status === "rejected"
        const expires = new Date(Math.max(Date.parse(prior.expires_at ?? "") || 0, Date.parse(p.expiresAt))).toISOString()
        const mergedCategories = [...new Set([...(prior.categories ?? []), ...(p.idea.categories ?? [])])]
        const mergedBrief = { ...(prior.raw_data?.creative_brief ?? {}), ...Object.fromEntries(Object.entries(creativeBrief(p)).filter(([, v]) => v !== null)), expires_at: expires, popularity_evidence_type: best.kind }
        const firstSeen = (prior.raw_data?.intake?.freshness?.first_seen ?? prior.raw_data?.intake?.first_observed_at ?? null) as string | null
        const patch: Record<string, unknown> = {
          categories: mergedCategories,
          expires_at: expires, scraped_at: now.toISOString(),
          status: keepStatus ? prior.status : "fresh",
          raw_data: {
            ...(prior.raw_data ?? {}), ...p.extra,
            dedup_key: p.dedupKey, provenance: prov, independent_observations: prov.length,
            evidence: best, popularity_evidence_type: best.kind,
            intake: { ...(prior.raw_data?.intake ?? {}), version: 1, last_observed_at: p.observedAt, freshness: freshnessOf(p, now.toISOString(), prov.length, firstSeen, best.kind) },
            creative_brief: mergedBrief,
            pool_card: topicPoolCard({ ...p, expiresAt: expires }, mergedBrief, prov, best, firstSeen, mergedCategories),
            // ZD1: a re-observed trend carries its NEW signal (a trend that cooled drops back to exploratory on the next pass).
            ...(trendSignalOf(p) ? { trend_signal: trendSignalOf(p) } : {}),
          },
        }
        const score = columnScore(best)
        if (score !== undefined) patch.engagement_score = score
        if (p.idea.angle) patch.value_angle = String(p.idea.angle).slice(0, 600)
        let u = db.from("content_topic_bank").update(patch).eq("id", prior.id)
        u = brokerageId === null ? u.is("brokerage_id", null) : u.eq("brokerage_id", brokerageId)
        const { data: upd, error: updErr } = await u.select("id")
        if (updErr || (upd ?? []).length !== 1) { out.errors.push(`merge refused (${p.dedupKey}): ${updErr?.message ?? `${(upd ?? []).length} rows matched`}`); continue }
        prior.raw_data = patch.raw_data as Record<string, any>
        prior.categories = patch.categories as string[]
        prior.expires_at = expires
        out.merged++
        out.rows.push({ dedupKey: p.dedupKey, id: prior.id, isNew: false })
        continue
      }
      let sourceId = p.idea.sourceId ?? null
      if (!sourceId) {
        const s = sourceByWriter.get(systemWriterFor(p.idea.sourceKind))
        if (!s || "skip" in s) { out.excluded.push({ title: p.idea.title.slice(0, 120), reason: s && "skip" in s ? s.skip : "topic source unavailable" }); continue }
        sourceId = s.id
      }
      const score = columnScore(ev)
      const brief = creativeBrief(p)
      const insertedRawData: Record<string, any> = {
        ...p.extra, dedup_key: p.dedupKey, provenance: [entry], independent_observations: 1, evidence: ev, popularity_evidence_type: ev.kind,
        intake: { version: 1, source_kind: p.idea.sourceKind, rights: p.idea.rights, first_observed_at: p.observedAt, last_observed_at: p.observedAt, refurbish_trigger_kind: refurbishTriggerKindForTopicSource(p.idea.sourceKind), freshness: freshnessOf(p, now.toISOString(), 1, null, ev.kind) },
        creative_brief: brief,
        pool_card: topicPoolCard(p, brief, [entry], ev, null, p.idea.categories ?? []),
        ...(trendSignalOf(p) ? { trend_signal: trendSignalOf(p) } : {}),
      }
      const { data: ins, error: insErr } = await db.from("content_topic_bank").insert({
        source_id: sourceId, brokerage_id: brokerageId, topic_title: p.idea.title,
        value_angle: p.idea.angle ? String(p.idea.angle).slice(0, 600) : null, source_url: p.idea.sourceUrl ?? null,
        categories: [...new Set(p.idea.categories ?? [])], topic_posted_at: iso(p.idea.publishedAt), scraped_at: now.toISOString(),
        expires_at: p.expiresAt, status: "fresh", geo_relevance: geoRelevanceOf(p.idea.geo),
        ...(score !== undefined ? { engagement_score: score } : {}),
        raw_data: insertedRawData,
      }).select("id")
      const row = ((ins ?? []) as Array<{ id: string }>)[0]
      if (insErr || !row) { out.errors.push(`insert refused (${p.dedupKey}): ${insErr?.message ?? "no row returned"}`); continue }
      out.inserted++
      out.rows.push({ dedupKey: p.dedupKey, id: String(row.id), isNew: true })
      // WAVE 159 ROUND Z (ZD1) — the row JUST WRITTEN, whole. This held only { dedup_key, provenance } before, so a second idea with the
      // same key in the SAME call merged onto that skeleton and its update REPLACED raw_data without intake.rights / source_kind /
      // first_observed_at — a filed topic silently lost its rights. Found when two first-party channels filed one category together.
      byKey.set(p.dedupKey, { id: String(row.id), status: "fresh", categories: [...new Set(p.idea.categories ?? [])], raw_data: insertedRawData, expires_at: p.expiresAt })
    }
    out.ok = out.errors.length === 0
    return out
  } catch (e) {
    out.errors.push(`intakeTopicIdeas threw: ${(e as Error)?.message ?? String(e)}`)
    return out
  }
}

/**
 * A SOURCE WAS DELETED OR SUPERSEDED (directive C2 / C4): every topic of this tenant that cites it is re-evaluated, never
 * silently kept. The citing observation leaves the provenance; a topic left with no observation becomes 'rejected'
 * (deleted) or 'stale' (superseded) — except a 'used' topic, whose status stays (it already shipped) and is flagged.
 * Counted (`.select("id")`), tenant-pinned, idempotent (a second call finds nothing left to remove).
 */
export async function reevaluateRemovedTopicSource(db: Db, args: { brokerageId: string | null; platform?: boolean; sourceUrl: string; disposition: "deleted" | "superseded"; now?: Date }): Promise<{ ok: boolean; reevaluated: number; retired: number; kept: number; error: string | null }> {
  const now = args.now ?? new Date()
  // WAVE 159 ROUND Y (lane Y10 — DG-06: a deleted Reddit thread is deleted at the provenance / derived-content level for EVERY
  // owner): the platform's OWN pool (brokerage_id IS NULL) is re-evaluated too, but only when the caller names it explicitly
  // (`platform: true`) — a blank tenant still refuses, it never falls through to the platform's rows.
  // The owner is resolved ONCE, before any query: the platform pool only on an explicit `platform: true` with no tenant, else
  // the named tenant; neither → refused. (Integrator, wave 159 round Y: the earlier form refused with `!args.brokerageId && …`
  // one line above the tenant predicate, which test:conditional-tenant-predicate's lexical window read as a conditional
  // predicate. The scoping was already unconditional; this form states it without the false match.)
  const platform = args.platform === true && args.brokerageId === null
  const tenantId: string | null = platform ? null : args.brokerageId || null
  if (!platform && !tenantId) return { ok: false, reevaluated: 0, retired: 0, kept: 0, error: "no tenant" }
  const owned = (q: any) => (platform ? q.is("brokerage_id", null) : q.eq("brokerage_id", tenantId))
  // Rows citing the URL in their provenance (jsonb containment) and rows whose own source link IS the URL — one list.
  type Cited = { id: string; status: string; raw_data: Record<string, any> | null; source_url?: string | null }
  const rows = new Map<string, Cited>()
  for (const q of [
    owned(db.from("content_topic_bank").select("id, status, raw_data, source_url")).contains("raw_data", { provenance: [{ urls: [args.sourceUrl] }] }),
    owned(db.from("content_topic_bank").select("id, status, raw_data, source_url")).eq("source_url", args.sourceUrl),
  ]) {
    const { data, error } = await q
    if (error) return { ok: false, reevaluated: 0, retired: 0, kept: 0, error: `read refused: ${error.message ?? "unknown"}` }
    for (const r of (data ?? []) as Cited[]) rows.set(String(r.id), r)
  }
  let reevaluated = 0, retired = 0, kept = 0
  const errs: string[] = []
  for (const r of rows.values()) {
    const prov: ProvenanceEntry[] = Array.isArray(r.raw_data?.provenance) ? r.raw_data!.provenance : []
    // The removed URL leaves each observation; an observation with no URL left (it was seen only there) leaves the topic.
    let touched = false
    const left: ProvenanceEntry[] = []
    for (const x of prov) {
      const urls = (x.urls ?? (x.source_url ? [x.source_url] : [])).filter((u) => u !== args.sourceUrl)
      if (urls.length !== (x.urls ?? (x.source_url ? [x.source_url] : [])).length || x.source_url === args.sourceUrl) touched = true
      if (urls.length === 0) continue
      left.push({ ...x, urls, source_url: x.source_url === args.sourceUrl ? urls[0] : x.source_url })
    }
    if (!touched) continue
    const status = left.length > 0 || r.status === "used" ? r.status : args.disposition === "deleted" ? "rejected" : "stale"
    const best = strongest(left)
    const patch = {
      status,
      // The row's own source link leaves with the observation (Y10, DG-06 — the provenance is deleted, not only retired).
      ...(r.source_url === args.sourceUrl ? { source_url: left[0]?.urls?.[0] ?? null } : {}),
      raw_data: { ...(r.raw_data ?? {}), provenance: left, independent_observations: left.length, evidence: best, popularity_evidence_type: best.kind,
        source_removals: [...(Array.isArray(r.raw_data?.source_removals) ? r.raw_data!.source_removals : []), { source_url: args.sourceUrl, disposition: args.disposition, at: now.toISOString() }] },
    }
    const { data: upd, error: updErr } = await owned(db.from("content_topic_bank").update(patch).eq("id", r.id)).select("id")
    if (updErr || (upd ?? []).length !== 1) { errs.push(`${r.id}: ${updErr?.message ?? "matched no row"}`); continue }
    reevaluated++
    if (left.length === 0 && r.status !== "used") retired++
    else kept++
  }
  return { ok: errs.length === 0, reevaluated, retired, kept, error: errs.length ? errs.join("; ") : null }
}

// ═══ WAVE 156 (lane 156I — for lane 156J: a published fraud bulletin feeds the pool ONLY as a generic protective topic) ═══════
// The general screen above catches an email, a phone number and a profile link. A PROTECTIVE topic (a fraud / safety bulletin)
// carries a sharper risk: naming an unverified actor. For those kinds the intake also refuses a street address, a web address /
// domain, a run of five or more digits (an account, routing, case or parcel number), an @handle, and a capitalised two-word name
// after the first word — so whatever the producer hands in, the stored topic can identify nobody. Refused under the existing
// reason personal_data_in_topic (whose sentence already names a name and an address). Lane 156J composes the words from its
// typology catalog; this is the intake's own floor beneath that. Driven by scripts/wave156-i-guard.ts §G.
const PROTECTIVE_TOPIC_KINDS = /^fraud_/
const ID_ADDRESS_RE = /\b\d{1,6}\s+(?:[A-Za-z]+\s+){0,3}(?:st|street|ave|avenue|rd|road|dr|drive|ln|lane|blvd|boulevard|ct|court|way|pl|place|cir|circle|pkwy|hwy)\b\.?/i
const ID_DOMAIN_RE = /\bhttps?:\/\/|\bwww\.|\b[a-z0-9-]+\.(?:com|net|org|io|co|us|info|biz|xyz|app|site|online)\b/i
const ID_DIGITS_RE = /\d[\d -]{3,}\d/
const ID_HANDLE_RE = /(?:^|\s)@[A-Za-z0-9_]{2,}/
const ID_NAME_RE = /\b[A-Z][a-z]+(?:\s+[A-Z]\.)?\s+[A-Z][a-z]+\b/
/** PURE. Does a protective (fraud / safety) topic carry any detail that could identify a person, a property or an account? */
export function protectiveTopicIdentifyingDetail(idea: Pick<TopicIdea, "sourceKind" | "title" | "angle">): string | null {
  if (!PROTECTIVE_TOPIC_KINDS.test(String(idea.sourceKind ?? ""))) return null
  for (const text of [idea.title, idea.angle ?? ""]) {
    const t = String(text ?? "")
    const afterFirstWord = t.replace(/^\s*\S+\s*/, "")
    if (ID_ADDRESS_RE.test(t)) return "a street address"
    if (ID_DOMAIN_RE.test(t)) return "a web address"
    if (ID_DIGITS_RE.test(t.replace(/[\d,]+(?:\.\d+)?\s*%/g, ""))) return "an account, case or parcel number"
    if (ID_HANDLE_RE.test(t)) return "a handle"
    if (ID_NAME_RE.test(afterFirstWord)) return "a name"
  }
  return null
}
