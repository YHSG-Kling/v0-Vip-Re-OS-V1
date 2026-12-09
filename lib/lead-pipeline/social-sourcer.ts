// lib/lead-pipeline/social-sourcer.ts
// COLLECT layer for the social / forum / search sources, routed per the
// SOURCE_VENDOR contract (Apify owns Facebook / Instagram / Craigslist / Reddit /
// Google; ZenRows is reserved for the real-estate sites + Nextdoor). Each source
// has a pure normalizer (vendor post JSON -> canonical NormalizedScrapedRecord)
// so the intent-detection logic is unit-testable without the network, and a thin
// async wrapper that calls the real Apify client and returns viable records.
//
// Both-intent sources (Instagram, Google, Nextdoor) resolve buyer-vs-seller per
// post via detectIntent(); single-intent sources keep their source default.

import {
  scrapeRedditPosts,
  // WAVE 158 (158B follow-up): restored behind THE source-rights gate (sourceRightsDecision, lib/intent/movement-source-registry.ts).
  scrapeFacebookGroupPosts,
  scrapeInstagramPosts,
  scrapeCraigslistPosts,
  scrapeGoogleSearchResults,
  scrapeLinkedInPosts,
  scrapeFacebookMarketplaceListings,
  scrapeFsboSiteListings,
} from "@/lib/external/apify-client"
import { isViableRecord, stableContentDigest, type NormalizedScrapedRecord } from "./raw-record-types"
import { parseCraigslistHtml, buildRealtySiteChatterUrl, parseContactAgentChatter, parseSellerChatter } from "./scraper-parsers"
// Lane 83A — the ONE intent lexicon (scrape-keywords.ts): every social normalizer adds the canonical
// relocation / realtor-seeking / investor signals a post's text evidences, so a population the
// coverage registry claims is one the classifier actually produces.
import { intentSignalsFromText, distressSignalsFromText, intentTypeFromText, matchResolvedKeyword, type ResolvedKeywords } from "./scrape-keywords"
import { buildAgentSeekingPhrases, buildNewConstructionPhrases } from "./source-intent-map"
import { sourceRightsDecision, type SourceAuthorization, type SourceRightsRefusalCode, type SourceVisibility } from "@/lib/intent/movement-source-registry"

export interface SocialMarket {
  city: string | null
  state: string | null
}

const SELLER_TERMS = [
  "selling my", "sell my house", "sell my home", "fsbo", "for sale by owner",
  "listing my", "list my home", "thinking of selling", "need to sell", "downsizing",
]
const BUYER_TERMS = [
  "looking to buy", "house hunting", "first home", "first-time buyer", "pre-approved",
  "preapproved", "buying a house", "relocating to", "moving to", "house shopping",
]

/** Classify free-text social/search content into buyer / seller / unknown intent. */
export function detectIntent(text: string): "buyer" | "seller" | "unknown" {
  const t = (text ?? "").toLowerCase()
  const seller = SELLER_TERMS.some((s) => t.includes(s))
  const buyer = BUYER_TERMS.some((b) => t.includes(b))
  if (seller && !buyer) return "seller"
  if (buyer && !seller) return "buyer"
  // Lane 83A — the wider lexicon (relocation / investor read as buyers) settles what the two short
  // term lists leave open; ambiguous or both stays unknown, resolved later at enrichment.
  return seller && buyer ? "unknown" : intentTypeFromText(text)
}

/** Lane 83A — a normalizer's own signals plus the lexicon's canonical ones, de-duplicated.
 *  Lane 88G — plus the lexicon's DISTRESS signals (price cut, must sell, divorce, probate, eviction,
 *  bankruptcy …) so the dead `price_reduced`/`must_sell` boosts fire and a post can stack. */
function withTextSignals(own: string[], text: string): string[] {
  return Array.from(new Set([...own, ...intentSignalsFromText(text), ...distressSignalsFromText(text)]))
}

// Real-estate INVESTOR signals — investors are buyers acquiring income/flip
// property; tagged as buyer intent with an "investor" marker for routing.
const INVESTOR_TERMS = [
  "investment property", "rental property", "income property", "looking to invest",
  "1031 exchange", "cash buyer", "fix and flip", "fix-and-flip", "buy and hold",
  "rental portfolio", "cap rate", "cash flow property", "multifamily", "investor looking",
]

/** True if the text expresses real-estate INVESTOR (acquisition) intent. */
export function isInvestor(text: string): boolean {
  const t = (text ?? "").toLowerCase()
  return INVESTOR_TERMS.some((term) => t.includes(term))
}

function nameFromHandle(handle: unknown): { firstName: string | null; lastName: string | null } {
  const parts = String(handle ?? "").trim().split(/\s+/).filter(Boolean)
  if (parts.length >= 2) return { firstName: parts[0], lastName: parts.slice(1).join(" ") }
  return { firstName: null, lastName: null }
}

// ─── Pure normalizers (testable) ──────────────────────────────────────────────

/**
 * WAVE 159 ROUND Y (lane Y10 — owner ruling DG-06; the integrator: "ZERO automated Reddit calls and no handle→person
 * resolution", superseding the 2026-12-07 "keep Reddit for … users" ruling): a Reddit post's AUTHOR is never kept. Every author
 * field the actor returns is dropped before the record exists, so no handle reaches raw_scraped_leads, an identity lookup
 * (lib/lead-pipeline/social-identity-resolve.ts builds no Reddit profile URL) or a person. What a kept post IS: an ANONYMOUS
 * housing-need observation (subject kind anonymous_question, its thread link as proof) — viable as evidence, never Lead-capable
 * (raw-record-types.ts LEAD_CAPABLE_SUBJECT_KINDS), so it can never become an identifiable outbound lead.
 */
export function withoutRedditAuthor(post: Record<string, any> | null | undefined): Record<string, any> {
  const out: Record<string, any> = {}
  for (const [k, v] of Object.entries(post ?? {})) if (!/^(?:author\w*|username|user|user_?name|profile\w*|avatar\w*)$/i.test(k)) out[k] = v
  return out
}
/** The anonymous-evidence envelope every Reddit record carries (see above). */
const redditEvidenceEnvelope = (url: string | null): NonNullable<NormalizedScrapedRecord["envelope"]> => ({ subjectKind: "anonymous_question", proofUrls: url ? [url] : [] })

export function normalizeRedditPost(post: Record<string, any>, market: SocialMarket): NormalizedScrapedRecord {
  // 159F5: the Apify Reddit actor names the post body `selftext` (the manual door and the content cron both read it) — it was
  // missing here, so a post's own words never reached the intent read or the first-person check below.
  const text = `${post.title ?? ""} ${post.body ?? post.text ?? post.selftext ?? ""}`
  const intent = detectIntent(text)
  const url = post.url ?? post.permalink ?? null
  return {
    sourceRecordId: `reddit-${post.id ?? post.post_id ?? post.url ?? `dig-${stableContentDigest(post)}`}`,
    source: "reddit_intent",
    behaviorType: "social_intent",
    intentType: intent, // buyer ("looking to buy") OR seller ("selling my home"), per post
    intentSignals: withTextSignals(intent === "seller" ? ["selling"] : intent === "buyer" ? ["looking_to_buy"] : [], text),
    city: market.city,
    state: market.state,
    // Y10: no `username` — a handle is never kept (see withoutRedditAuthor).
    sourceUrl: url,
    motivationScore: 40,
    rawPayload: withoutRedditAuthor(post),
    envelope: redditEvidenceEnvelope(url),
  }
}

export function normalizeFacebookPost(post: Record<string, any>, market: SocialMarket): NormalizedScrapedRecord {
  const text = `${post.text ?? post.message ?? post.content ?? ""}`
  const intent = detectIntent(text)
  const { firstName, lastName } = nameFromHandle(post.authorName ?? post.user?.name)
  return {
    sourceRecordId: `fb-${post.postId ?? post.id ?? post.url ?? `dig-${stableContentDigest(post)}`}`,
    source: "facebook_group",
    behaviorType: "social_intent",
    intentType: intent, // buyer + seller both captured; classified per post
    intentSignals: withTextSignals(intent === "buyer" ? ["looking_to_buy"] : intent === "seller" ? ["selling"] : [], text),
    firstName,
    lastName,
    city: market.city,
    state: market.state,
    sourceUrl: post.url ?? null,
    motivationScore: 38,
    rawPayload: post,
  }
}

export function normalizeInstagramPost(post: Record<string, any>, market: SocialMarket): NormalizedScrapedRecord {
  const text = `${post.caption ?? post.text ?? ""} ${(post.hashtags ?? []).join(" ")}`
  const { firstName, lastName } = nameFromHandle(post.ownerFullName ?? post.fullName)
  return {
    sourceRecordId: `ig-${post.id ?? post.shortCode ?? post.url ?? `dig-${stableContentDigest(post)}`}`,
    source: "instagram_intent",
    behaviorType: "social_intent",
    intentType: detectIntent(text), // both buyer + seller; resolved per caption
    intentSignals: withTextSignals([detectIntent(text) === "seller" ? "selling" : "house_hunting"], text),
    firstName,
    lastName,
    username: post.ownerUsername ?? post.username ?? undefined,
    city: market.city,
    state: market.state,
    sourceUrl: post.url ?? null,
    motivationScore: 36,
    rawPayload: post,
  }
}

// Lane 83A — + cash buyers (an investor's "cash buyer, any condition" post is a BUYER in the wanted section).
const CL_WANTED = /\b(wanted|iso|in search of|looking (to|for)|need(ed)? to (buy|rent)|cash buyers?)\b/i

export function normalizeCraigslistItem(item: Record<string, any>, market: SocialMarket): NormalizedScrapedRecord {
  const title = `${item.title ?? item.name ?? ""}`
  const isFsbo = /\b(by owner|fsbo|for sale by owner)\b/i.test(title)
  // Housing-wanted / "ISO" posts are BUYER intent; for-sale-by-owner is SELLER.
  // The SHORT buyer list only (never the wider lexicon): in the for-sale section an "investment
  // property" title is a SELLER listing an income property, not an investor buying one.
  const lowTitle = title.toLowerCase()
  const isBuyer = CL_WANTED.test(title) || (BUYER_TERMS.some((b) => lowTitle.includes(b)) && !SELLER_TERMS.some((s) => lowTitle.includes(s)))
  const intentType: "buyer" | "seller" = isBuyer ? "buyer" : "seller"
  return {
    sourceRecordId: `cl-${item.id ?? item.pid ?? item.url ?? `dig-${stableContentDigest(item)}`}`,
    source: "craigslist_fsbo",
    behaviorType: intentType === "buyer" ? "social_intent" : isFsbo ? "fsbo_listing" : "property_listing",
    intentType,
    intentSignals: withTextSignals(intentType === "buyer" ? ["looking_to_buy"] : isFsbo ? ["fsbo", "by_owner"] : ["craigslist_listing"], `${title} ${item.description ?? item.body ?? ""}`),
    // A buyer "wanted" post has no property to sell — don't store its title as a property address.
    propertyAddress: intentType === "seller" ? title.slice(0, 100) || null : null,
    // Craigslist posts carry an (often anonymized) reply email/handle — the viability
    // anchor for buyer "wanted" posts that have no address.
    email: item.email ?? item.contactEmail ?? item.replyEmail ?? undefined,
    username: item.author ?? item.posterId ?? undefined,
    city: market.city,
    state: market.state,
    sourceUrl: item.url ?? null,
    motivationScore: isFsbo ? 75 : 45,
    rawPayload: item,
  }
}

export function normalizeGoogleResult(result: Record<string, any>, market: SocialMarket): NormalizedScrapedRecord {
  const text = `${result.title ?? ""} ${result.description ?? result.snippet ?? ""}`
  return {
    sourceRecordId: `google-${Buffer.from(String(result.url ?? result.link ?? text)).toString("base64").slice(0, 40)}`,
    source: "google_phrase_intent",
    behaviorType: "search_signal",
    intentType: detectIntent(text), // searches span buyer ("homes for sale") + seller ("sell my house fast")
    intentSignals: [detectIntent(text) === "seller" ? "selling" : "search_intent"],
    city: market.city,
    state: market.state,
    sourceUrl: result.url ?? result.link ?? null,
    motivationScore: 38,
    rawPayload: result,
  }
}

// ─── Thin fetch wrappers (real Apify) ──────────────────────────────────────────

// ── WAVE 159 (lane 159F5 — R2D-03): REDDIT THROUGH THE ONE SOURCE-RIGHTS GATE ──────────────────────────────────────────────────
// The owner: "reddit needs to be kept for scraping both content and users." It stays — on the same terms as every other community
// source. Each subreddit is a TARGET (https://www.reddit.com/r/<name>) asked of sourceRightsDecision (lib/intent/movement-source-
// registry.ts, THE ONE GATE) under its acquisition key (reddit_intent / reddit_relocation); only the subreddits it allows reach the
// scraper, every refusal is named, and no rights at all means NO call. What comes back is read by THE one public-statement reader
// (lib/acquisition-plays/public-statement.ts readPublicStatement): an author who says they are under 18 is dropped and names no
// one; a post that is not a first-person housing need is a TOPIC signal and names no one. A kept post is a RAW LEAD for the
// brokerage (the raw-lead pipeline's own identity / consent gates still decide any outreach) — never a Contact.
// Before this both Reddit sourcers called the scraper straight through: no rights, no minor or first-person check.

/** Apify bills a STARTED run at a flat figure (lib/external/apify-client.ts) — the pre-flight estimate a spend ceiling checks. */
export const REDDIT_RUN_ESTIMATE_USD = 0.5

/** PURE. The gate's target for a subreddit name ("r/Pensacola", "pensacola" → https://www.reddit.com/r/pensacola); null when unusable. */
export function redditTarget(subreddit: string): string | null {
  const name = String(subreddit ?? "").trim().replace(/^\/?r\//i, "").replace(/\/+$/, "")
  return /^[A-Za-z0-9_]{2,40}$/.test(name) ? `https://www.reddit.com/r/${name.toLowerCase()}` : null
}

/** `platform_unauthorized` — refused by the PLATFORM's Reddit authorization (Y10, DG-06), before the workspace's own gate. */
export interface RedditRefusal { subreddit: string; code: SourceRightsRefusalCode | "platform_unauthorized"; reason: string; ownerMustRecord: string | null }
export interface RedditSourceResult { records: NormalizedScrapedRecord[]; cost: number; refused: RedditRefusal[]; topicSignals: number; minorsDropped: number; called: boolean }

/** PURE. Which subreddits the gate allows (with the authorization each rides on), and each refusal in words. */
export function gateSubreddits(sourceKey: "reddit_intent" | "reddit_relocation", subreddits: readonly string[], rights?: SourceRightsInput): { allowed: Array<{ subreddit: string; authorizationId: string }>; refused: RedditRefusal[] } {
  const allowed: Array<{ subreddit: string; authorizationId: string }> = []
  const refused: RedditRefusal[] = []
  for (const sub of Array.from(new Set(subreddits.map((x) => String(x ?? "").trim()).filter(Boolean)))) {
    const target = redditTarget(sub)
    const d = sourceRightsDecision({ sourceKey, target: target ?? sub, visibility: rights?.visibility ?? null, authorizations: rights?.authorizations ?? [], now: rights?.now ?? new Date() })
    if (d.allowed && target) allowed.push({ subreddit: target.split("/r/")[1], authorizationId: d.authorization.id })
    else if (!d.allowed) refused.push({ subreddit: sub, code: d.code, reason: d.reason, ownerMustRecord: d.ownerMustRecord })
  }
  return { allowed, refused }
}

/**
 * Y10 (DG-06) — THE PLATFORM'S REDDIT AUTHORIZATION, asked BEFORE the workspace's own gate (lib/content-intel/reddit-scraper.ts
 * decideRedditAccess — the one platform gate). A workspace's recorded moderator permission (basis group_admin_written_permission)
 * never opens it: it is named in the refusal as supplementary. No platform agreement covering the post search for housing-need
 * signals = every subreddit refused = ZERO calls. A record that cannot be read refuses (fail closed).
 */
export async function redditPlatformGate(subreddits: readonly string[], rights?: SourceRightsInput): Promise<{ covered: Set<string>; refused: RedditRefusal[] }> {
  const covered = new Set<string>()
  const refused: RedditRefusal[] = []
  const names = Array.from(new Set(subreddits.map((x) => String(x ?? "").trim()).filter(Boolean)))
  let mod: typeof import("@/lib/content-intel/reddit-scraper") | null = null
  try { mod = await import("@/lib/content-intel/reddit-scraper") } catch { mod = null }
  const state = mod ? (rights?.redditPlatform ?? await mod.loadRedditLicenseState()) : null
  const now = rights?.now ?? new Date()
  for (const sub of names) {
    const moderatorPermission = (rights?.authorizations ?? []).some((a) => a.basis === "group_admin_written_permission" && !a.revokedAt && String(a.scope ?? "").toLowerCase() === (redditTarget(sub) ?? ""))
    // Wave 159 round Y review (B3): through authorizeRedditCall - the one door - so the license AND the rate slot are both taken;
    // the pure decideRedditAccess alone never counted a request against the agreement's per-minute limit.
    const d = mod && state ? await mod.authorizeRedditCall({ state, now, endpoint: "subreddit_post_search", purpose: "lead_signal", subreddit: sub, moderatorPermission }) : null
    if (d?.allowed) { const t = redditTarget(sub); if (t) covered.add(t.split("/r/")[1]); continue }
    refused.push({ subreddit: sub, code: "platform_unauthorized", reason: d && !d.allowed ? d.reason : "The platform's Reddit authorization could not be checked, so nothing is collected from Reddit.", ownerMustRecord: "PENDING PLATFORM — the platform's data/licensing owner records Reddit's commercial data agreement (endpoints, purposes, rate limit, retention, deletion, AI use) and a second staff member co-signs it." })
  }
  return { covered, refused }
}

/** The post's own words as the Reddit actor returns them (title + selftext / body). */
export function redditPostText(post: Record<string, unknown> | null | undefined): string {
  const p = (post ?? {}) as Record<string, unknown>
  return `${String(p.title ?? "")}\n\n${String(p.selftext ?? p.body ?? p.text ?? "")}`.trim()
}

/** The first-person / minor filter over normalized Reddit records (readPublicStatement), stamping the authorization ridden on. */
async function keepFirstPersonNeeds(records: NormalizedScrapedRecord[], authBySub: Map<string, string>, fallbackAuth: string | null): Promise<{ records: NormalizedScrapedRecord[]; topicSignals: number; minorsDropped: number }> {
  const { readPublicStatement } = await import("@/lib/acquisition-plays/public-statement")
  const kept: NormalizedScrapedRecord[] = []
  let topicSignals = 0, minorsDropped = 0
  for (const rec of records) {
    const raw = (rec.rawPayload as Record<string, unknown> | null) ?? {}
    const reading = readPublicStatement(redditPostText(raw))
    if (reading.minorAuthor) { minorsDropped++; continue }
    if (!(reading.firstPerson && reading.statesHousingNeed)) { topicSignals++; continue }
    const sub = String(raw.subreddit ?? raw.parsedCommunityName ?? raw.communityName ?? "").replace(/^r\//i, "").toLowerCase()
    const authId = authBySub.get(sub) ?? fallbackAuth
    kept.push(authId ? stampAuthorization(rec, authId) : rec)
  }
  return { records: kept, topicSignals, minorsDropped }
}

export async function sourceReddit(subreddits: string[], keywords: string[], market: SocialMarket, rights?: SourceRightsInput): Promise<RedditSourceResult> {
  // Y10 (DG-06): the platform's agreement first — a subreddit it does not cover never reaches the workspace's gate or the scraper.
  const platform = await redditPlatformGate(subreddits, rights)
  if (platform.covered.size === 0) return { records: [], cost: 0, refused: platform.refused, topicSignals: 0, minorsDropped: 0, called: false }
  const tenant = gateSubreddits("reddit_intent", subreddits.filter((x) => platform.covered.has((redditTarget(x) ?? "").split("/r/")[1] ?? "")), rights)
  const gate = { allowed: tenant.allowed, refused: [...platform.refused, ...tenant.refused] }
  if (gate.allowed.length === 0) return { records: [], cost: 0, refused: gate.refused, topicSignals: 0, minorsDropped: 0, called: false }
  const r = await scrapeRedditPosts({ subreddits: gate.allowed.map((a) => a.subreddit), keywords, limit: 50 }).catch(() => ({ posts: [], cost: 0 }))
  const normalized = (r.posts ?? []).map((p) => normalizeRedditPost(p, market)).filter(isViableRecord)
  const kept = await keepFirstPersonNeeds(normalized, new Map(gate.allowed.map((a) => [a.subreddit, a.authorizationId])), gate.allowed.length === 1 ? gate.allowed[0].authorizationId : null)
  return { records: kept.records, cost: r.cost ?? 0, refused: gate.refused, topicSignals: kept.topicSignals, minorsDropped: kept.minorsDropped, called: true }
}

// ── WAVE 158 (lane 158B follow-up — decision W158-03): SOURCE RIGHTS, NOT PLATFORM NAMES ───────────────────────────────────────
// TOMBSTONE: `closedGroupSourceRefusal` (a blanket refusal of every Facebook group and every Nextdoor URL by HOST NAME) is deleted.
// It read the brief's "closed or login-gated groups (Facebook groups, Nextdoor)" as "every Facebook group", which the directive does
// not say (it names Facebook groups and Nextdoor as sources to use, and forbids CLOSED groups and UNAUTHORIZED collection).
// SURVIVOR: lib/intent/movement-source-registry.ts sourceRightsDecision — THE ONE GATE: a target is collected only when its
// visibility is proven public (logged out) AND a source authorization for exactly that target is recorded by a tenant admin or
// platform staff member from their session. Anything else is a typed refusal naming the failed condition, with ZERO provider calls.

/** What the caller hands a gated sourcer: the tenant's recorded authorizations (lib/intent/movement-signals.ts
 *  loadSourceAuthorizations) and, when the capture itself proved it (a sign-in wall seen), the visibility. Absent → refused. */
export interface SourceRightsInput {
  authorizations: readonly SourceAuthorization[]; now?: Date; visibility?: SourceVisibility | null
  /** Y10 (DG-06): the platform's Reddit authorization record, pre-read (lib/content-intel/reddit-scraper.ts loadRedditLicenseState);
   *  read on demand when absent. Structural here — that module is server-only and this one is not. */
  redditPlatform?: { licenses: any[]; readError: string | null }
}

/** A gated sourcer's refusal (records empty, cost zero — nothing was called), naming the condition and what the owner must record. */
export interface SourceRefused { records: NormalizedScrapedRecord[]; cost: number; refused: SourceRightsRefusalCode; reason: string; ownerMustRecord: string | null }

/** Stamp each record with the authorization it was collected under — a revocation withdraws exactly these (raw_data). */
const stampAuthorization = (r: NormalizedScrapedRecord, authorizationId: string): NormalizedScrapedRecord =>
  ({ ...r, rawPayload: { ...((r.rawPayload as Record<string, unknown> | null) ?? {}), source_authorization_id: authorizationId } }) as NormalizedScrapedRecord

export async function sourceFacebook(groupUrl: string, keywords: string[], market: SocialMarket, rights?: SourceRightsInput): Promise<{ records: NormalizedScrapedRecord[]; cost: number; authorizationId?: string; refused?: undefined } | SourceRefused> {
  const d = sourceRightsDecision({ sourceKey: "facebook_group", target: groupUrl, visibility: rights?.visibility ?? null, authorizations: rights?.authorizations ?? [], now: rights?.now ?? new Date() })
  if (!d.allowed) return { records: [], cost: 0, refused: d.code, reason: d.reason, ownerMustRecord: d.ownerMustRecord }
  const r = await scrapeFacebookGroupPosts({ groupUrl, keywords, limit: 100 }).catch(() => ({ posts: [], cost: 0 }))
  return { records: (r.posts ?? []).map((p) => normalizeFacebookPost(p, market)).filter(isViableRecord).map((x) => stampAuthorization(x, d.authorization.id)), cost: r.cost ?? 0, authorizationId: d.authorization.id }
}

export async function sourceInstagram(hashtags: string[], market: SocialMarket): Promise<{ records: NormalizedScrapedRecord[]; cost: number }> {
  const r = await scrapeInstagramPosts({ hashtags, limit: 100 }).catch(() => ({ posts: [], cost: 0 }))
  return { records: (r.posts ?? []).map((p) => normalizeInstagramPost(p, market)).filter(isViableRecord), cost: r.cost ?? 0 }
}

// ── Craigslist Apify-lane HTML fallback ───────────────────────────────────────
// Apify (lukaskrivka/craigslist-scraper via scrapeCraigslistPosts) is the PRIMARY
// collector (SOURCE_VENDOR contract above). When the actor errors OR returns zero
// items (actor down, selector drift, rate-limited), this falls back to fetching the
// same Craigslist search page's raw HTML through ZenRows and parsing it with the
// pure cheerio parser (scraper-parsers.ts::parseCraigslistHtml) — a distinct
// collection PATH for the SAME Craigslist capability, not a second source (owner
// ruling: keep each source distinct, but a fallback path for one source is not a
// second source). Never runs when Apify already produced records — no double spend.
function craigslistSearchUrl(city: string, query: string, section: string): string {
  return `https://${city.toLowerCase().replace(/ /g, "")}.craigslist.org/search/${section}?query=${encodeURIComponent(query)}`
}

/** The snapshot-checkpoint deps a page fetch needs (wave 153, lane 153G — row 55); the cron passes its own. */
interface PageFetchCheckpoint {
  ledgerClient: { from: (t: string) => any }
  scope: { brokerageId: string | null; marketId: string | null }
  spendGate: (estimateUsd: number) => { allowed: boolean; reason: string }
  tickBudget?: { fetchesLeft: number }
}
type CraigslistResult = { records: NormalizedScrapedRecord[]; cost: number; held: string | null; commit: (ok: boolean) => Promise<unknown> }
const NO_COMMIT = async () => ({ persisted: false })

// WAVE 153 (lane 153G, row 55): the ZenRows fallback rides the snapshot checkpoint (robots, terms, spend, backoff, digest)
// like every page fetch — never a bare transport call. Craigslist's terms of use prohibit automated collection, so the
// checkpoint HOLDS the host until a written agreement is recorded (lib/providers/scrape-checkpoint.ts SCRAPE_TARGET_AGREEMENTS);
// without the caller's checkpoint deps nothing is fetched. `commit` runs after the producer accepted the batch.
async function craigslistHtmlFallback(
  city: string, query: string, section: "rea" | "hhh", market: SocialMarket, checkpoint?: PageFetchCheckpoint,
): Promise<CraigslistResult> {
  if (!checkpoint) return { records: [], cost: 0, held: "no snapshot checkpoint supplied — the HTML fallback fetched nothing", commit: NO_COMMIT }
  try {
    const { fetchCheckpointedSnapshot } = await import("@/lib/providers/scrape-checkpoint")
    const snap = await fetchCheckpointedSnapshot(
      { url: craigslistSearchUrl(city, query, section), scope: { ...checkpoint.scope, purpose: section === "hhh" ? "real_estate_need_chatter" : "fsbo_listing", lane: `craigslist_${section}_fallback` }, jsRender: false, premiumProxy: true, maxPages: 1 },
      { ledgerClient: checkpoint.ledgerClient, spendGate: checkpoint.spendGate, tickBudget: checkpoint.tickBudget },
    )
    if (snap.status !== "fetched_changed") {
      const quiet = snap.status === "unchanged" || snap.status === "not_modified" || snap.status === "skipped_interval"
      return { records: [], cost: snap.costUsd, held: quiet ? null : `${snap.status} — ${snap.reason}`, commit: NO_COMMIT }
    }
    const parsed = snap.html.flatMap((html) => parseCraigslistHtml(html))
    // parseCraigslistHtml hardcodes seller intent (it parses the 'rea'/for-sale shape);
    // the 'hhh' housing-wanted section is buyer/ISO intent — remap here, same rule
    // normalizeCraigslistItem applies to the Apify path, so both paths agree.
    const records = section === "hhh"
      ? parsed.map((r) => ({
          ...r, intentType: "buyer" as const, behaviorType: "social_intent",
          intentSignals: ["looking_to_buy"], propertyAddress: null,
          city: market.city, state: market.state,
        }))
      : parsed.map((r) => ({ ...r, city: market.city, state: market.state }))
    const fresh = snap.selectNew(records.filter(isViableRecord)).records
    return { records: fresh, cost: snap.costUsd, held: null, commit: (ok: boolean) => snap.commit({ ok, forwarded: ok ? fresh : [] }) }
  } catch (e) {
    console.warn("[social-sourcer] craigslist HTML fallback failed:", e instanceof Error ? e.message : e)
    return { records: [], cost: 0, held: null, commit: NO_COMMIT }
  }
}

export async function sourceCraigslist(city: string, query: string, market: SocialMarket, checkpoint?: PageFetchCheckpoint): Promise<CraigslistResult> {
  const r = await scrapeCraigslistPosts({ city, query, limit: 100, section: "rea" }).catch(() => ({ posts: [], cost: 0 }))
  const records = (r.posts ?? []).map((p) => normalizeCraigslistItem(p, market)).filter(isViableRecord)
  if (records.length > 0) return { records, cost: r.cost ?? 0, held: null, commit: NO_COMMIT }
  const fallback = await craigslistHtmlFallback(city, query, "rea", market, checkpoint)
  return { ...fallback, cost: (r.cost ?? 0) + fallback.cost }
}

/**
 * Craigslist housing section — surfaces buyer "wanted"/ISO posts (buyer intent).
 * Lane 83A: the query is the territory's resolved craigslist_wanted keyword set rendered as a
 * Craigslist OR query (scrape-keywords.ts::renderKeywordQuery). The old fixed string ANDed eight
 * words ("wanted to buy ISO looking to buy home") and matched next to nothing; it stays only as
 * the fallback when a caller passes no query.
 */
export async function sourceCraigslistWanted(city: string, market: SocialMarket, query?: string, checkpoint?: PageFetchCheckpoint): Promise<CraigslistResult> {
  const wantedQuery = query?.trim() || '"wanted to buy" | "ISO house" | "looking for a house"'
  const r = await scrapeCraigslistPosts({ city, query: wantedQuery, limit: 100, section: "hhh" }).catch(() => ({ posts: [], cost: 0 }))
  // normalizeCraigslistItem classifies "wanted"/ISO titles as buyer intent.
  const records = (r.posts ?? []).map((p) => normalizeCraigslistItem(p, market)).filter(isViableRecord)
  if (records.length > 0) return { records, cost: r.cost ?? 0, held: null, commit: NO_COMMIT }
  const fallback = await craigslistHtmlFallback(city, wantedQuery, "hhh", market, checkpoint)
  return { ...fallback, cost: (r.cost ?? 0) + fallback.cost }
}

export async function sourceGoogle(queries: string[], market: SocialMarket): Promise<{ records: NormalizedScrapedRecord[]; cost: number }> {
  const r = await scrapeGoogleSearchResults({ queries, resultsPerQuery: 10 }).catch(() => ({ results: [], cost: 0 }))
  return { records: (r.results ?? []).map((x) => normalizeGoogleResult(x, market)).filter(isViableRecord), cost: r.cost ?? 0 }
}

// ── Facebook Marketplace (lane 82B FSBO sellers; lane 83A buyers / relocators / agent-seekers) ──
// The facebook_marketplace SourceKey (SOURCE_MAP: seller, property_required) existed with no
// collector. A Marketplace home listing is an owner (or an agent) listing a property; agent/
// brokerage posts are damped, never dropped here (the scorer's dampSignals decide). Identity:
// the seller's public display name + the listing's location — property_required, so a listing
// with no usable location text is not viable (isViableRecord).
const MARKETPLACE_AGENT = /\b(realtor|broker(age)?|real estate agent|listing agent|mls|realty)\b/i
const MARKETPLACE_RENTAL = /\b(for rent|rental|lease|per month|\/mo)\b/i
const MARKETPLACE_SEEKING = /\b(iso|in search of|wanted to (buy|purchase)|looking (to buy|for (a|an) (house|home|condo|townhouse|realtor|real estate agent|agent))|need (a|an) (good )?(realtor|agent|real estate agent)|relocating to|moving to)\b/i

export function normalizeFacebookMarketplaceListing(item: Record<string, any>, market: SocialMarket): NormalizedScrapedRecord {
  const title = `${item.marketplace_listing_title ?? item.title ?? ""}`
  const description = `${item.description ?? item.redacted_description?.text ?? ""}`
  const text = `${title} ${description}`
  const sellerName = item.marketplace_listing_seller?.name ?? item.seller?.name ?? null
  const { firstName, lastName } = nameFromHandle(sellerName)
  const geo = item.location?.reverse_geocode ?? {}
  // Lane 83A (owner verbatim: "facebook marketplace include intent buy, relocate, realtor seeking")
  // — a Marketplace post that SEEKS (ISO / wanted / "looking to buy" / relocating / "need a
  // realtor") is a person in the market, not a listing. It is classified per record and carries no
  // property address (there is no property yet); an owner listing stays a SELLER exactly as before.
  const seeking = MARKETPLACE_SEEKING.test(text) && !/\b(for sale by owner|fsbo|by owner)\b/i.test(text)
  if (seeking) {
    const seekerType = intentTypeFromText(text)
    return {
      sourceRecordId: `fbm-${item.id ?? item.listingUrl ?? item.url ?? `dig-${stableContentDigest(item)}`}`,
      source: "facebook_marketplace",
      behaviorType: "marketplace_seeking_post",
      intentType: seekerType === "seller" ? "unknown" : seekerType,
      intentSignals: withTextSignals(["iso"], text),
      firstName,
      lastName,
      username: item.marketplace_listing_seller?.id ?? item.seller?.profileId ?? undefined,
      propertyAddress: null,
      city: geo.city ?? item.city ?? market.city,
      state: geo.state ?? item.region ?? market.state,
      sourceUrl: item.listingUrl ?? item.url ?? null,
      motivationScore: 50,
      rawPayload: item,
    }
  }
  const agentPosted = MARKETPLACE_AGENT.test(text)
  const rental = MARKETPLACE_RENTAL.test(text) || item.listingIntent === "rent"
  const signals = [
    agentPosted ? "agent_listing" : "owner",
    ...(rental ? ["rental"] : []),
    ...(/\b(fsbo|by owner)\b/i.test(text) ? ["fsbo"] : []),
    ...(/\b(motivated|must sell|price (reduced|drop))\b/i.test(text) ? ["motivated"] : []),
  ]
  const price = Number(item.listing_price?.amount ?? item.final_price ?? NaN)
  return {
    sourceRecordId: `fbm-${item.id ?? item.listingUrl ?? item.url ?? `dig-${stableContentDigest(item)}`}`,
    source: "facebook_marketplace",
    behaviorType: "property_listing",
    intentType: "seller",
    intentSignals: signals,
    firstName,
    lastName,
    username: item.marketplace_listing_seller?.id ?? item.seller?.profileId ?? undefined,
    propertyAddress: `${item.address ?? title}`.slice(0, 120) || null,
    city: geo.city ?? item.city ?? market.city,
    state: geo.state ?? item.region ?? market.state,
    sourceUrl: item.listingUrl ?? item.url ?? null,
    motivationScore: agentPosted ? 40 : 60,
    rawPayload: { ...item, parsed_price: Number.isFinite(price) ? price : null },
  }
}

/**
 * Lane 83A — `queries` are the territory's resolved facebook_marketplace keywords (buyer / relocation
 * / realtor-seeking searches; scrape-keywords.ts). The property-for-sale category page still runs
 * for the FSBO sellers; each query adds one location-scoped Marketplace search URL to the SAME run.
 */
export async function sourceFacebookMarketplace(city: string, market: SocialMarket, queries: readonly string[] = []): Promise<{ records: NormalizedScrapedRecord[]; cost: number }> {
  const r = await scrapeFacebookMarketplaceListings({ city, queries, limit: 50 }).catch(() => ({ listings: [], cost: 0 }))
  return {
    records: (r.listings ?? []).map((x) => normalizeFacebookMarketplaceListing(x, market)).filter(isViableRecord),
    cost: r.cost ?? 0,
  }
}

// ── FSBO marketplace listing (forsalebyowner.com via Apify) → SELLER — lane 89B ─────────────
// The owner published a price on the dedicated FSBO site: a decided seller. The card carries the
// owner's name (memo23 `listedBy` / parseforge `ownerName` / `sellerName`) and often a phone; both
// are SCRAPED, never sold (paidPersonData stays false — PeopleData still enriches the row).

const FSBO_SITE_AGENT = /\b(realtor|broker(age)?|real estate agent|listing agent|mls|realty)\b/i
const FSBO_SITE_RENTAL = /\b(for rent|rental|lease|per month|\/mo)\b/i

export function normalizeFsboSiteListing(item: Record<string, any>, market: SocialMarket): NormalizedScrapedRecord {
  const title = `${item.title ?? item.headline ?? ""}`
  const description = `${item.description ?? item.summary ?? ""}`
  const text = `${title} ${description}`
  const ownerName = item.ownerName ?? item.sellerName ?? item.listedBy ?? item.owner?.name ?? item.contactName ?? null
  const { firstName, lastName } = nameFromHandle(ownerName)
  const status = String(item.status ?? item.listingStatus ?? "").toLowerCase()
  const agentPosted = FSBO_SITE_AGENT.test(`${ownerName ?? ""} ${text}`) || item.source === "mls" || item.source === "agent"
  const rental = FSBO_SITE_RENTAL.test(text) || status === "for_rent"
  const priceCut = typeof item.priceReduced === "boolean" ? item.priceReduced : /\b(price (reduced|drop(ped)?|cut)|reduced)\b/i.test(text)
  const signals = withTextSignals([
    agentPosted ? "agent_listing" : "owner",
    "fsbo", "by_owner",
    ...(rental ? ["rental"] : []),
    ...(status === "sold" ? ["sold"] : status === "pending" ? ["pending"] : []),
    ...(item.ownerFinancing === true ? ["owner_financing"] : []),
    ...(priceCut ? ["price_reduced"] : []),
  ], text)
  const street = item.addressLine1 ?? item.streetAddress ?? item.address?.street ?? (typeof item.address === "string" ? item.address : null)
  const price = Number(item.priceAmount ?? item.price ?? item.listPrice ?? NaN)
  const phone = item.ownerPhone ?? item.phone ?? item.contactPhone ?? item.owner?.phone ?? undefined
  return {
    sourceRecordId: `fsbo-site-${item.id ?? item.listingId ?? item.url ?? `dig-${stableContentDigest(item)}`}`,
    source: "fsbo_site_listing",
    behaviorType: "fsbo_listing",
    intentType: "seller",
    intentSignals: signals,
    firstName,
    lastName,
    phone: typeof phone === "string" && phone.replace(/\D/g, "").length >= 10 ? phone : undefined,
    email: typeof item.ownerEmail === "string" ? item.ownerEmail : typeof item.email === "string" ? item.email : undefined,
    propertyAddress: street ? String(street).slice(0, 120) : title.slice(0, 120) || null,
    city: item.city ?? item.address?.city ?? market.city,
    state: item.state ?? item.stateCode ?? item.address?.state ?? market.state,
    zip: item.zip ?? item.zipCode ?? item.postalCode ?? item.address?.zip ?? null,
    sourceUrl: item.url ?? item.detailUrl ?? item.listingUrl ?? null,
    motivationScore: agentPosted ? 45 : priceCut ? 80 : 72,
    rawPayload: { ...item, parsed_price: Number.isFinite(price) ? price : null },
  }
}

/**
 * Territory-honest: no city or state ⇒ no call, $0. Every row is the owner's own listing.
 *
 * Wave 93 (lane 93B, "one pull") — takes a LIST of territory locations and runs them in ONE actor
 * run (the actor's input is a list). It was one location per call, called once per territory by the
 * lead-scraping cron; the per-territory signature is MERGED into this one (a single location is
 * simply a list of one) — lib/lead-pipeline/pooled-pull.ts::runPooledFsboLane is its caller. Each
 * listing keeps its OWN city/state (normalizeFsboSiteListing reads them off the item) so the pool
 * can fan it back by containment; the location is a fallback only when the run carried exactly one
 * (a pooled listing that does not say where it is cannot be attributed and is counted, not guessed).
 */
export async function sourceFsboSiteListings(
  locations: ReadonlyArray<{ city: string; state: string; stateName?: string | null }>,
): Promise<{ records: NormalizedScrapedRecord[]; cost: number }> {
  const usable = locations.filter((l) => !!l.city && !!l.state)
  const [first, ...more] = usable
  if (!first) return { records: [], cost: 0 }
  const r = await scrapeFsboSiteListings({ ...first, more, limit: 100 * usable.length }).catch(() => ({ listings: [], cost: 0 }))
  const fallback: SocialMarket = usable.length === 1 ? { city: first.city, state: first.state } : { city: null, state: null }
  return {
    records: (r.listings ?? []).map((x) => normalizeFsboSiteListing(x, fallback)).filter(isViableRecord),
    cost: r.cost ?? 0,
  }
}

// ── Rental listings (Craigslist apartments) → landlord/investor SELLER ───────

export function normalizeRentalListing(item: Record<string, any>, market: SocialMarket): NormalizedScrapedRecord {
  const title = `${item.title ?? item.name ?? ""}`
  const byOwner = /\b(by owner|owner|private landlord)\b/i.test(title) && !/\b(property management|realty|broker|agent)\b/i.test(title)
  return {
    sourceRecordId: `rental-${item.id ?? item.pid ?? item.url ?? `dig-${stableContentDigest(item)}`}`,
    source: "rental_listing",
    behaviorType: "rental_listing",
    intentType: "seller", // landlords listing rentals are prospective sellers of the asset
    intentSignals: byOwner ? ["by_owner", "tired_landlord"] : ["rental_listing"],
    propertyAddress: title.slice(0, 100) || null,
    email: item.email ?? item.contactEmail ?? item.replyEmail ?? undefined,
    username: item.author ?? item.posterId ?? undefined,
    city: market.city,
    state: market.state,
    sourceUrl: item.url ?? null,
    motivationScore: byOwner ? 50 : 40,
    rawPayload: item,
  }
}

export async function sourceRentalListings(city: string, market: SocialMarket): Promise<{ records: NormalizedScrapedRecord[]; cost: number }> {
  // Craigslist 'apa' = apartments / housing for rent (landlord-posted).
  const r = await scrapeCraigslistPosts({ city, query: "house for rent by owner", limit: 100, section: "apa" }).catch(() => ({ posts: [], cost: 0 }))
  return { records: (r.posts ?? []).map((p) => normalizeRentalListing(p, market)).filter(isViableRecord), cost: r.cost ?? 0 }
}

// ── LinkedIn relocation posts → inbound BUYER ────────────────────────────────

export function normalizeLinkedInPost(post: Record<string, any>, market: SocialMarket): NormalizedScrapedRecord {
  const text = `${post.text ?? post.content ?? post.commentary ?? ""}`
  const { firstName, lastName } = nameFromHandle(post.authorName ?? post.author?.name ?? post.fullName)
  return {
    sourceRecordId: `li-${post.id ?? post.urn ?? post.url ?? `dig-${stableContentDigest(post)}`}`,
    source: "linkedin_relocation",
    behaviorType: "social_intent",
    intentType: "buyer", // relocation posts are inbound-buyer signals
    intentSignals: ["relocating", "new_job"],
    firstName,
    lastName,
    username: post.authorHeadline ? undefined : (post.authorPublicId ?? post.username ?? undefined),
    city: market.city,
    state: market.state,
    sourceUrl: post.url ?? null,
    motivationScore: 52,
    rawPayload: post,
  }
}

export async function sourceLinkedInRelocation(market: SocialMarket): Promise<{ records: NormalizedScrapedRecord[]; cost: number }> {
  const where = [market.city, market.state].filter(Boolean).join(" ")
  // Territory honesty: no territory geography → no scrape (never a global sweep).
  if (!where) return { records: [], cost: 0 }
  const r = await scrapeLinkedInPosts({
    keywords: ["excited to announce", "starting a new role", "relocating to", "moving to"].map((k) => `${k} ${where}`.trim()),
    location: where || undefined,
    limit: 50,
  }).catch(() => ({ posts: [], cost: 0 }))
  return { records: (r.posts ?? []).map((p) => normalizeLinkedInPost(p, market)).filter(isViableRecord), cost: r.cost ?? 0 }
}

// ═══════════════════════════════════════════════════════════════════════════════
// WAVE 65 LANES (owner ruling 2026-09-15) — each is a DISTINCT capability with its
// own territory-centric query builder + normalizer + sourceChannel. Never merged
// with the look-alike lanes above (facebook_group / reddit_intent / google_phrase_intent).
// ═══════════════════════════════════════════════════════════════════════════════

// ── Reddit relocation lane — "moving to <city>" / "looking for a realtor in <city>" ─────────

export function normalizeRedditRelocationPost(post: Record<string, any>, market: SocialMarket): NormalizedScrapedRecord {
  const text = `${post.title ?? ""} ${post.body ?? post.text ?? post.selftext ?? ""}`
  const url = post.url ?? post.permalink ?? null
  return {
    sourceRecordId: `reddit-reloc-${post.id ?? post.post_id ?? post.url ?? `dig-${stableContentDigest(post)}`}`,
    source: "reddit_relocation",
    behaviorType: "social_intent",
    intentType: "buyer", // relocation / "need a realtor" posts are inbound-buyer signals
    intentSignals: ["relocating", "looking_for_realtor"],
    city: market.city,
    state: market.state,
    // Y10: no `username` — a handle is never kept (see withoutRedditAuthor).
    sourceUrl: url,
    motivationScore: 54,
    rawPayload: withoutRedditAuthor(post),
    envelope: redditEvidenceEnvelope(url),
  }
}

/** Territory-centric relocation query — fixed phrase set, independent of configured keywords. */
export async function sourceRedditRelocation(market: SocialMarket, rights?: SourceRightsInput): Promise<RedditSourceResult> {
  const where = [market.city, market.state].filter(Boolean).join(", ")
  if (!where) return { records: [], cost: 0, refused: [], topicSignals: 0, minorsDropped: 0, called: false }
  const { phrases } = buildAgentSeekingPhrases(market)
  const keywords = [
    `moving to ${market.city ?? where}`,
    `relocating to ${market.city ?? where}`,
    ...phrases.slice(0, 2),
  ]
  // General relocation subreddits + a city-named community when one plausibly exists.
  const subreddits = ["moving", "relocating", "IWantOut", market.city ? `${market.city.toLowerCase().replace(/\s+/g, "")}` : undefined].filter(Boolean) as string[]
  // 159F5 (R2D-03): the same gate and the same first-person / minor read as sourceReddit (see above).
  // Y10 (DG-06): the platform's agreement first, exactly as sourceReddit.
  const platform = await redditPlatformGate(subreddits, rights)
  if (platform.covered.size === 0) return { records: [], cost: 0, refused: platform.refused, topicSignals: 0, minorsDropped: 0, called: false }
  const tenant = gateSubreddits("reddit_relocation", subreddits.filter((x) => platform.covered.has((redditTarget(x) ?? "").split("/r/")[1] ?? "")), rights)
  const gate = { allowed: tenant.allowed, refused: [...platform.refused, ...tenant.refused] }
  if (gate.allowed.length === 0) return { records: [], cost: 0, refused: gate.refused, topicSignals: 0, minorsDropped: 0, called: false }
  const r = await scrapeRedditPosts({ subreddits: gate.allowed.map((a) => a.subreddit), keywords, limit: 50 }).catch(() => ({ posts: [], cost: 0 }))
  const normalized = (r.posts ?? []).map((p) => normalizeRedditRelocationPost(p, market)).filter(isViableRecord)
  const kept = await keepFirstPersonNeeds(normalized, new Map(gate.allowed.map((a) => [a.subreddit, a.authorizationId])), gate.allowed.length === 1 ? gate.allowed[0].authorizationId : null)
  return { records: kept.records, cost: r.cost ?? 0, refused: gate.refused, topicSignals: kept.topicSignals, minorsDropped: kept.minorsDropped, called: true }
}

// ── Facebook "recommend a realtor" lane ───────────────────────────────────────────────────

export function normalizeFacebookRecommendRealtorPost(post: Record<string, any>, market: SocialMarket): NormalizedScrapedRecord {
  const { firstName, lastName } = nameFromHandle(post.authorName ?? post.user?.name)
  return {
    sourceRecordId: `fb-recrealtor-${post.postId ?? post.id ?? post.url ?? `dig-${stableContentDigest(post)}`}`,
    source: "facebook_recommend_realtor",
    behaviorType: "social_intent",
    intentType: "unknown", // a "recommend a realtor" thread may resolve buyer or seller at enrichment
    intentSignals: ["recommend_a_realtor", "agent_referral_request"],
    firstName,
    lastName,
    city: market.city,
    state: market.state,
    sourceUrl: post.url ?? null,
    motivationScore: 50,
    rawPayload: post,
  }
}

/** Territory-centric "recommend a realtor" query against the market's local FB groups — each group passes THE source-rights gate
 *  (sourceRightsDecision) first; a refused group makes no call and is named in `refused`. */
export async function sourceFacebookRecommendRealtor(
  groupUrls: string[], market: SocialMarket, rights?: SourceRightsInput,
): Promise<{ records: NormalizedScrapedRecord[]; cost: number; refused: Array<{ target: string; code: SourceRightsRefusalCode; reason: string; ownerMustRecord: string | null }> }> {
  const refused: Array<{ target: string; code: SourceRightsRefusalCode; reason: string; ownerMustRecord: string | null }> = []
  if (groupUrls.length === 0) return { records: [], cost: 0, refused }
  const keywords = ["recommend a realtor", "need an agent", "looking for a realtor", "recommend a real estate agent"]
  const all: NormalizedScrapedRecord[] = []
  let cost = 0
  for (const groupUrl of groupUrls) {
    const g = sourceRightsDecision({ sourceKey: "facebook_recommend_realtor", target: groupUrl, visibility: rights?.visibility ?? null, authorizations: rights?.authorizations ?? [], now: rights?.now ?? new Date() })
    if (!g.allowed) { refused.push({ target: groupUrl, code: g.code, reason: g.reason, ownerMustRecord: g.ownerMustRecord }); continue }
    const r = await scrapeFacebookGroupPosts({ groupUrl, keywords, limit: 50 }).catch(() => ({ posts: [], cost: 0 }))
    cost += r.cost ?? 0
    all.push(...(r.posts ?? []).map((p) => normalizeFacebookRecommendRealtorPost(p, market)).filter(isViableRecord).map((x) => stampAuthorization(x, g.authorization.id)))
  }
  return { records: all, cost, refused }
}

// ── Agent-seeking phrase intent — cross-source (Google/Apify today) ──────────────────────────

export function normalizeAgentSeekingResult(result: Record<string, any>, market: SocialMarket): NormalizedScrapedRecord {
  return {
    sourceRecordId: `agent-seeking-${Buffer.from(String(result.url ?? result.link ?? result.title ?? Date.now())).toString("base64").slice(0, 40)}`,
    source: "agent_seeking_phrase_intent",
    behaviorType: "search_signal",
    intentType: "unknown",
    intentSignals: ["agent_referral_request", "looking_for_realtor"],
    city: market.city,
    state: market.state,
    sourceUrl: result.url ?? result.link ?? null,
    motivationScore: 42,
    rawPayload: result,
  }
}

/** "Looking for a real estate agent/realtor" phrase intent — territory-centric, cross-source. */
export async function sourceAgentSeekingPhraseIntent(market: SocialMarket): Promise<{ records: NormalizedScrapedRecord[]; cost: number }> {
  const { phrases } = buildAgentSeekingPhrases(market)
  if (phrases.length === 0) return { records: [], cost: 0 }
  const r = await scrapeGoogleSearchResults({ queries: phrases.slice(0, 5), resultsPerQuery: 10 }).catch(() => ({ results: [], cost: 0 }))
  return { records: (r.results ?? []).map((x) => normalizeAgentSeekingResult(x, market)).filter(isViableRecord), cost: r.cost ?? 0 }
}

// ── New-construction / builder intent — cross-source (Google/Apify today) — lane 72C ─────────
// docs/lead-acquisition-coverage-2026-09.md item #23, "new-construction/builder lists": the next
// coverage lane after site_visitor_intent (wave 70) and email_engagement_intent (lane 71C). Reuses
// the ALREADY-REGISTERED Apify 'google' task (no new vendor relationship, no new actor id to
// verify) — same shape as sourceAgentSeekingPhraseIntent immediately above, DISTINCT population
// (new-construction shoppers, not people shopping for an agent).

export function normalizeNewConstructionResult(result: Record<string, any>, market: SocialMarket): NormalizedScrapedRecord {
  const text = `${result.title ?? ""} ${result.description ?? result.snippet ?? ""}`.toLowerCase()
  const intentSignals = ["new_construction"]
  if (/incentive/.test(text)) intentSignals.push("builder_incentive")
  if (/move[- ]in ready/.test(text)) intentSignals.push("move_in_ready")
  if (/communit/.test(text)) intentSignals.push("new_home_community")
  return {
    sourceRecordId: `new-construction-${Buffer.from(String(result.url ?? result.link ?? result.title ?? Date.now())).toString("base64").slice(0, 40)}`,
    source: "new_construction_intent",
    behaviorType: "search_signal",
    intentType: "buyer", // a new-construction search is definitionally a buyer signal
    intentSignals,
    city: market.city,
    state: market.state,
    sourceUrl: result.url ?? result.link ?? null,
    motivationScore: 40,
    rawPayload: result,
  }
}

/** New-construction / builder-shopper phrase intent — territory-centric, cross-source. */
export async function sourceNewConstructionIntent(market: SocialMarket): Promise<{ records: NormalizedScrapedRecord[]; cost: number }> {
  const { phrases } = buildNewConstructionPhrases(market)
  if (phrases.length === 0) return { records: [], cost: 0 }
  const r = await scrapeGoogleSearchResults({ queries: phrases.slice(0, 5), resultsPerQuery: 10 }).catch(() => ({ results: [], cost: 0 }))
  return { records: (r.results ?? []).map((x) => normalizeNewConstructionResult(x, market)).filter(isViableRecord), cost: r.cost ?? 0 }
}

// ── Zillow/Realtor/Homes.com saved-search + "contact agent" chatter (ZenRows/Zyte) ──────────
// DISTINCT from the zillow_behavior FSBO/saved-search block in the cron (which parses per-listing
// cards). This targets the general market page's saved-search + contact-agent CTA chatter, with
// Homes.com as NEW coverage — reuses the SAME parseBuyerSavedSearches signal plus the new
// parseContactAgentChatter DOM reader, over whichever provider is configured (ZenRows primary,
// Zyte fallback — lib/external/zenrows-client.ts::scrapeSiteWithBestProvider).
//
// WAVE 153 (lane 153G, row 55): the fetch rides the REPLAY-SAFE SNAPSHOT CHECKPOINT (lib/providers/scrape-checkpoint.ts
// fetchCheckpointedSnapshot — robots + terms + spend + backoff + the content digest against the processed watermark).
// Without the caller's checkpoint deps NOTHING is fetched (a page fetch with no checkpoint could re-buy the same page every
// tick). Only records not committed inside the rescan window come back, and `commit` — called by the caller AFTER the
// producer accepted them — moves the processed watermark. `held` names a hold / refusal (robots, terms, budget, backoff).
export async function sourceRealtySiteChatter(
  site: "zillow" | "realtor" | "homes", market: { city: string; state: string },
  checkpoint?: {
    ledgerClient: { from: (t: string) => any }
    scope: { brokerageId: string | null; marketId: string | null }
    spendGate: (estimateUsd: number) => { allowed: boolean; reason: string }
    tickBudget?: { fetchesLeft: number }
  },
): Promise<{
  records: NormalizedScrapedRecord[]; cost: number; provider: "zenrows" | "zyte" | null
  held: string | null
  commit: (ok: boolean) => Promise<{ persisted: boolean; error: string | null }>
}> {
  const noCommit = async () => ({ persisted: false, error: "nothing to commit" })
  if (!market.city || !market.state) return { records: [], cost: 0, provider: null, held: null, commit: noCommit }
  if (!checkpoint) return { records: [], cost: 0, provider: null, held: "no snapshot checkpoint supplied — nothing fetched", commit: noCommit }
  const { fetchCheckpointedSnapshot } = await import("@/lib/providers/scrape-checkpoint")
  const url = buildRealtySiteChatterUrl(site, market)
  const snap = await fetchCheckpointedSnapshot(
    { url, scope: { ...checkpoint.scope, purpose: "real_estate_need_chatter", lane: `${site}_chatter` }, jsRender: true, premiumProxy: true, maxPages: 1 },
    { ledgerClient: checkpoint.ledgerClient, spendGate: checkpoint.spendGate, tickBudget: checkpoint.tickBudget },
  )
  if (snap.status !== "fetched_changed") {
    const quiet = snap.status === "unchanged" || snap.status === "not_modified" || snap.status === "skipped_interval"
    return { records: [], cost: snap.costUsd, provider: snap.provider, held: quiet ? null : `${snap.status} — ${snap.reason}`, commit: noCommit }
  }

  const { parseBuyerSavedSearches } = await import("./scraper-parsers")
  const parsed: NormalizedScrapedRecord[] = []
  for (const html of snap.html) {
    parsed.push(...parseBuyerSavedSearches(html, site, market), ...parseContactAgentChatter(html, site, market))
    // Lane 83A — SELL-side chatter on the same page (Make Me Move, valuation requests, owner-claimed).
    parsed.push(...parseSellerChatter(html, site, market))
  }
  const fresh = snap.selectNew(parsed).records
  return {
    records: fresh, cost: snap.costUsd, provider: snap.provider, held: null,
    commit: (ok: boolean) => snap.commit({ ok, forwarded: ok ? fresh : [] }),
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// LANE 83A — Nextdoor keyword match (moved out of the cron)
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * PURE — one Nextdoor post → a raw record ONLY when it contains one of the territory's resolved
 * nextdoor_intent keywords; the population comes from the MATCHED keyword (then the post text),
 * never from a keyword_type string. Replaces the cron's inline test
 * `matchedKeyword.keyword_type === "buying_intent" ? "buyer" : "seller"` — a value the live CHECK
 * refuses, so every match would have been filed as a seller.
 */
export function normalizeNextdoorPost(post: Record<string, any>, market: SocialMarket, resolved: ResolvedKeywords, sourceUrl: string | null = null): NormalizedScrapedRecord | null {
  const text = `${post.content ?? post.text ?? post.body ?? ""}`
  const match = matchResolvedKeyword(text, resolved)
  if (!match) return null
  const byText = intentTypeFromText(text)
  const intentType: "buyer" | "seller" | "unknown" =
    match.intent === "sell" ? "seller" : match.intent === "realtor_seeking" ? byText : "buyer"
  const { firstName, lastName } = nameFromHandle(post.author_name ?? post.authorName)
  return {
    sourceRecordId: `nextdoor-${post.post_id ?? post.id ?? `dig-${stableContentDigest(post)}`}`,
    source: "nextdoor",
    behaviorType: "social_intent",
    intentType,
    intentSignals: withTextSignals([match.term], `${match.term} ${text}`),
    firstName,
    lastName,
    city: market.city,
    state: market.state,
    motivationScore: 55,
    sourceUrl,
    rawPayload: { post, matched_keyword: match.term, matched_intent: match.intent },
  }
}

// (wave 153, lane 153N: the checkpointed Nextdoor fetch lives in lib/lead-pipeline/nextdoor-chatter.ts sourceNextdoorChatter —
//  a light module, so the manual reader does not pull this file's graph; the cron passes normalizeNextdoorPost above.)

// TOMBSTONE — normalizeTikTokComment, TIKTOK_VIDEOS_PER_RUN, TIKTOK_COMMENTS_PER_VIDEO and
// sourceTikTokIntent (lane 83A's two-hop Apify TikTok comment lane) RETIRED by lane 84C.
// Owner, 2026-09-26, verbatim: "don't need tiktok." No survivor to merge onto — no other lane
// reads TikTok comments; the capability was ruled away, not moved. The SourceKey tombstone is in
// lib/lead-pipeline/source-intent-map.ts (SourceKey union).
