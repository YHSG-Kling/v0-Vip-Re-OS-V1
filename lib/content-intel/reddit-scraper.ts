/**
 * lib/content-intel/reddit-scraper.ts
 *
 * Reddit JSON API reader. Returns the top threads in a subreddit over a time window. We score each thread for
 * audience-value signal (upvote count + comment count + freshness) and normalize to the 0-100 engagement score the
 * topic_bank uses.
 *
 * Endpoint shape:
 *   GET https://www.reddit.com/r/<subreddit>/top.json?t=<window>&limit=25
 *
 * Routes through callConnector (single egress) so the egress audit log captures every external request, same as every
 * other connector.
 *
 * ═══ WAVE 159 ROUND Y (lane Y10 — owner ruling DG-06, gate G159-N20, 2026-12-09) ═══════════════════════════════════════════
 * "Reddit authorization is platform-level. … The platform data/licensing owner and Compliance Officer must record an actual
 * commercial-use contract or explicit Reddit authorization identifying permitted endpoints, purposes, rate limits, retention,
 * deletion and AI usage. Tenant admins may select relevant subreddits or topics, and subreddit-moderator rules are respected,
 * but moderator permission is supplementary, not a substitute for Reddit's commercial API agreement. Until rights are
 * documented, no automated Reddit API calls/scraping." The integrator's binding ruling: "ZERO automated Reddit calls and no
 * handle→person resolution. Keep the adapter dormant-ready and the compliant alternate topic pipeline live. This SUPERSEDES the
 * earlier 'keep Reddit for scraping content and users' ruling (Dec 9 precedence)."
 *
 * So this module is the ONE platform gate for every automated Reddit read (this file's listing call AND the Apify post search
 * that the lead, recruiting and platform-prospect sourcers use):
 *   · THE RECORD — a platform data license, written as superadmin_audit_log rows through THE platform evidence door
 *     (lib/platform/platform-evidence.ts recordPlatformEvidence; a platform act belongs to no tenant): RECORDED by a platform
 *     staff member holding the `providers` capability (the data/licensing owner), CO-SIGNED by a DIFFERENT staff member holding
 *     the `sentinel` capability (the platform's oversight seat — the compliance co-sign), revocable. It names the agreement
 *     (kind + reference + counterparty + signed date), the endpoints, the purposes, the rate limit, the retention, the deletion
 *     window, the AI use, the subreddits it covers, and its effective and expiry dates.
 *   · THE DECISION — decideRedditAccess (PURE): no recorded license, no co-sign, a co-sign by the recorder, a revoked / expired /
 *     not-yet-effective license, an endpoint, purpose, AI use or subreddit outside it, or a record that could not be READ is a
 *     typed refusal that names the source that runs instead (lib/content-intel/topic-themes.ts nextLegalTopicSource). A tenant's
 *     moderator permission never opens it: it is supplementary to the license, never a substitute.
 *   · THE SEAM — every automated Reddit request goes through redditListingCall (this file) or the Apify post search
 *     (lib/external/apify-client.ts scrapeRedditPosts), and each caller asks decideRedditAccess FIRST. Refused = zero calls.
 *   · NO HANDLE → PERSON — nothing built from a Reddit read keeps an author handle (the listing reader never reads `author`; the
 *     lead/recruit/prospect normalizers drop it; lib/lead-pipeline/social-identity-resolve.ts builds no Reddit profile URL).
 *   · DELETION — a thread Reddit reports deleted or removed is never stored, and propagateRedditDeletion retires every topic that
 *     cites it (provenance) and the reworded topic derived from it, through THE survivor lib/content-intel/topic-intake.ts
 *     reevaluateRemovedTopicSource; retention past the license's window retires the same way.
 * Standards applied: ai-compliance-officer:eval-autonomous-agent (scope creep is zero-tolerance: an automated call without a
 * recorded authority is a release blocker — so the counted seam must read 0 without one, with a control that it counts);
 * community-manager:analyze-sentiment (themes only, never a username or identifying detail); plugins/ecc/skills/data-scraper-agent
 * (one adapter per source, a rate limit per source).
 */
import "server-only"
import { callConnector } from "@/lib/agentic-os/connector-gateway"

export type RedditWindow = "day" | "week" | "month"

export interface RedditTopThread {
  thread_id:        string
  title:            string
  permalink:        string
  url:              string
  selftext:         string
  upvotes:          number
  comments:         number
  created_utc:      number
  subreddit:        string
  /** Our normalized 0-100 engagement score. */
  engagement_score: number
  /** Heuristic category tags derived from the title. */
  categories:       string[]
}

interface RedditListingItem {
  data: {
    id:           string
    title:        string
    permalink:    string
    url:          string
    selftext?:    string
    ups:          number
    num_comments: number
    created_utc:  number
    subreddit:    string
    over_18?:     boolean
    stickied?:    boolean
    removed_by_category?: string | null
    author?:      string | null
  }
}

interface RedditListing {
  data?: {
    children?: RedditListingItem[]
  }
}

// ═══ THE PLATFORM LICENSE (DG-06) ═══════════════════════════════════════════════════════════════════════════════════════

/** The superadmin_audit_log actions of the license's life. */
export const REDDIT_LICENSE_ACTIONS = Object.freeze({
  record: "platform.data_license.reddit.recorded",
  cosign: "platform.data_license.reddit.cosigned",
  revoke: "platform.data_license.reddit.revoked",
  deletion: "platform.data_license.reddit.content_deleted",
} as const)
export const REDDIT_LICENSE_TARGET_TYPE = "platform_data_license"

/** The automated Reddit endpoints this repository can reach. */
export const REDDIT_ENDPOINTS = ["subreddit_top_listing", "subreddit_post_search"] as const
export type RedditEndpoint = (typeof REDDIT_ENDPOINTS)[number]
/** Why a Reddit read is made. */
export const REDDIT_PURPOSES = ["topic_research", "market_pulse", "lead_signal", "recruit_signal", "prospect_signal"] as const
export type RedditPurpose = (typeof REDDIT_PURPOSES)[number]
/** What a model may do with Reddit data, least to most. */
export const REDDIT_AI_USES = ["none", "derived_topics_only", "model_input"] as const
export type RedditAiUse = (typeof REDDIT_AI_USES)[number]
/** The AI use each purpose needs (topic research feeds reworded topics to the writers; the pulse and the lead read hand the
 *  post's words to a model; recruiting and prospecting match keywords only). */
const PURPOSE_AI_NEED: Readonly<Record<RedditPurpose, RedditAiUse>> = Object.freeze({
  topic_research: "derived_topics_only", market_pulse: "model_input", lead_signal: "model_input", recruit_signal: "none", prospect_signal: "none",
})

/** Plain-English names (a person never reads a key). */
export const REDDIT_ENDPOINT_LABELS: Readonly<Record<RedditEndpoint, string>> = Object.freeze({
  subreddit_top_listing: "A community's top threads", subreddit_post_search: "Searching a community's posts",
})
export const REDDIT_PURPOSE_LABELS: Readonly<Record<RedditPurpose, string>> = Object.freeze({
  topic_research: "Content topic research", market_pulse: "The weekly market pulse", lead_signal: "Housing-need signals",
  recruit_signal: "Agent recruiting signals", prospect_signal: "Platform prospect signals",
})
export const REDDIT_AI_USE_LABELS: Readonly<Record<RedditAiUse, string>> = Object.freeze({
  none: "No AI use", derived_topics_only: "AI may use reworded topics only", model_input: "AI may read the post text",
})

export interface RedditLicenseInput {
  agreementKind: "commercial_data_agreement" | "explicit_reddit_authorization"
  /** The contract number / authorization reference — what counsel finds the paper by. */
  agreementReference: string
  counterparty: string
  signedOn: string
  endpoints: string[]
  purposes: string[]
  /** Lower-case subreddit names, or ["*"] when the agreement covers every public community. */
  subreddits: string[]
  rateLimitPerMinute: number
  retentionDays: number
  deletionPropagationHours: number
  aiUse: string
  effectiveAt: string
  expiresAt: string | null
}

export interface RedditPlatformLicense {
  licenseId: string
  agreement: { kind: RedditLicenseInput["agreementKind"]; reference: string; counterparty: string; signedOn: string }
  endpoints: RedditEndpoint[]
  purposes: RedditPurpose[]
  subreddits: string[]
  rateLimitPerMinute: number
  retentionDays: number
  deletionPropagationHours: number
  aiUse: RedditAiUse
  effectiveAt: string
  expiresAt: string | null
  recordedBy: { userId: string; email: string | null; role: string | null }
  recordedAt: string
  cosignedBy: { userId: string; email: string | null; role: string | null } | null
  cosignedAt: string | null
  revokedAt: string | null
  revokedBy: string | null
  revokeReason: string | null
}

export interface RedditLicenseState { licenses: RedditPlatformLicense[]; readError: string | null }
/** ZD1: the store a state was read from (a non-enumerable key — never serialized, never compared). */
const STATE_STORE: unique symbol = Symbol("reddit_license_store")

const SUBREDDIT_RE = /^[a-z0-9_]{2,40}$/

/** PURE. A subreddit name as the license and the gate compare it ("r/Pensacola" → "pensacola"); null when unusable. */
function normalizeSubreddit(s: string | null | undefined): string | null {
  const n = String(s ?? "").trim().replace(/^\/?r\//i, "").replace(/\/+$/, "").toLowerCase()
  return SUBREDDIT_RE.test(n) ? n : null
}

/** PURE. Validate what the licensing owner records. Every field the ruling names is required. */
export function validateRedditLicenseInput(input: Partial<RedditLicenseInput> | null | undefined): { ok: true; value: Omit<RedditPlatformLicense, "licenseId" | "recordedBy" | "recordedAt" | "cosignedBy" | "cosignedAt" | "revokedAt" | "revokedBy" | "revokeReason"> } | { ok: false; errors: string[] } {
  const i = (input ?? {}) as Partial<RedditLicenseInput>
  const errors: string[] = []
  const kind = i.agreementKind
  if (kind !== "commercial_data_agreement" && kind !== "explicit_reddit_authorization") errors.push("Name the agreement: a commercial data agreement or an explicit authorization from Reddit.")
  const reference = String(i.agreementReference ?? "").trim()
  if (reference.length < 4) errors.push("Give the agreement's reference (its contract or authorization number).")
  const counterparty = String(i.counterparty ?? "").trim()
  if (counterparty.length < 2) errors.push("Name who granted it.")
  const signedOn = String(i.signedOn ?? "").trim()
  if (!Number.isFinite(Date.parse(signedOn))) errors.push("Give the date the agreement was signed.")
  const endpoints = [...new Set((i.endpoints ?? []).map(String))]
  if (endpoints.length === 0 || endpoints.some((e) => !(REDDIT_ENDPOINTS as readonly string[]).includes(e))) errors.push("List the permitted endpoints (only the ones this product can call).")
  const purposes = [...new Set((i.purposes ?? []).map(String))]
  if (purposes.length === 0 || purposes.some((p) => !(REDDIT_PURPOSES as readonly string[]).includes(p))) errors.push("List the permitted purposes.")
  const rawSubs = (i.subreddits ?? []).map(String)
  const subreddits = rawSubs.length === 1 && rawSubs[0] === "*" ? ["*"] : [...new Set(rawSubs.map(normalizeSubreddit))]
  if (subreddits.length === 0 || subreddits.some((s) => s === null)) errors.push("List the communities the agreement covers (or every public community).")
  const rate = Number(i.rateLimitPerMinute)
  if (!Number.isInteger(rate) || rate < 1 || rate > 600) errors.push("Give the rate limit: whole requests per minute, 1 to 600.")
  const retention = Number(i.retentionDays)
  if (!Number.isInteger(retention) || retention < 1 || retention > 365) errors.push("Give the retention: whole days, 1 to 365.")
  const deletion = Number(i.deletionPropagationHours)
  if (!Number.isInteger(deletion) || deletion < 1 || deletion > 720) errors.push("Give the deletion window: whole hours, 1 to 720.")
  const aiUse = String(i.aiUse ?? "")
  if (!(REDDIT_AI_USES as readonly string[]).includes(aiUse)) errors.push("Say what AI use the agreement permits.")
  const effectiveAt = String(i.effectiveAt ?? "")
  if (!Number.isFinite(Date.parse(effectiveAt))) errors.push("Give the date the agreement takes effect.")
  const expiresAt = i.expiresAt == null || i.expiresAt === "" ? null : String(i.expiresAt)
  if (expiresAt !== null && !(Date.parse(expiresAt) > Date.parse(effectiveAt))) errors.push("The expiry date must come after the effective date.")
  if (errors.length) return { ok: false, errors }
  return {
    ok: true,
    value: {
      agreement: { kind: kind as RedditLicenseInput["agreementKind"], reference, counterparty, signedOn: new Date(signedOn).toISOString() },
      endpoints: endpoints as RedditEndpoint[], purposes: purposes as RedditPurpose[], subreddits: subreddits as string[],
      rateLimitPerMinute: rate, retentionDays: retention, deletionPropagationHours: deletion, aiUse: aiUse as RedditAiUse,
      effectiveAt: new Date(effectiveAt).toISOString(), expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
    },
  }
}

type AuditRow = { action?: string | null; actor_user_id?: string | null; actor_email?: string | null; target_id?: string | null; created_at?: string | null; details?: Record<string, any> | null }

/** PURE. Fold the license's audit rows (oldest first) into its current state. A co-sign or a revoke for an unknown license is
 *  ignored; a co-sign by the recorder is never counted (separation of duties is also refused at the door). */
function foldRedditLicenseEvents(rows: readonly AuditRow[]): RedditPlatformLicense[] {
  const byId = new Map<string, RedditPlatformLicense>()
  const sorted = [...rows].sort((a, b) => String(a.created_at ?? "").localeCompare(String(b.created_at ?? "")))
  for (const r of sorted) {
    const id = String(r.target_id ?? r.details?.license_id ?? "")
    if (!id) continue
    if (r.action === REDDIT_LICENSE_ACTIONS.record) {
      const v = validateRedditLicenseInput(r.details?.license as Partial<RedditLicenseInput>)
      if (!v.ok || !r.actor_user_id) continue
      byId.set(id, { ...v.value, licenseId: id, recordedBy: { userId: r.actor_user_id, email: r.actor_email ?? null, role: (r.details?.staff_role as string) ?? null }, recordedAt: String(r.created_at ?? ""), cosignedBy: null, cosignedAt: null, revokedAt: null, revokedBy: null, revokeReason: null })
      continue
    }
    const lic = byId.get(id)
    if (!lic) continue
    if (r.action === REDDIT_LICENSE_ACTIONS.cosign && !lic.cosignedBy && !lic.revokedAt && r.actor_user_id && r.actor_user_id !== lic.recordedBy.userId) {
      lic.cosignedBy = { userId: r.actor_user_id, email: r.actor_email ?? null, role: (r.details?.staff_role as string) ?? null }
      lic.cosignedAt = String(r.created_at ?? "")
    } else if (r.action === REDDIT_LICENSE_ACTIONS.revoke && !lic.revokedAt) {
      lic.revokedAt = String(r.created_at ?? "")
      lic.revokedBy = r.actor_user_id ?? null
      lic.revokeReason = (r.details?.reason as string) ?? null
    }
  }
  return [...byId.values()]
}

/** How many license events one read folds (newest first - see loadRedditLicenseState). */
export const REDDIT_LICENSE_EVENT_LIMIT = 500

/** Read the platform's Reddit license record. A refused read is NOT "no license on record, carry on" — it is `readError`, and
 *  the gate refuses on it (fail closed). */
export async function loadRedditLicenseState(client?: { from: (t: string) => any }): Promise<RedditLicenseState> {
  try {
    const db = client ?? (await import("@/lib/supabase/service")).createServiceClient()
    const { data, error } = await db.from("superadmin_audit_log")
      .select("action, actor_user_id, actor_email, target_id, created_at, details")
      .in("action", [REDDIT_LICENSE_ACTIONS.record, REDDIT_LICENSE_ACTIONS.cosign, REDDIT_LICENSE_ACTIONS.revoke])
      // Wave 159 round Y review (B4): NEWEST first. The old ascending read with limit 500 dropped the NEWEST events once the log
      // passed 500 rows - a revocation is the newest event of its license, so it was the first thing cut (fail open). Newest-first
      // keeps every revocation; what a cut drops is the OLDEST rows (a license's record / co-sign), which leaves that license
      // unfolded (the gate refuses: no license) and can never leave one live. foldRedditLicenseEvents sorts ascending itself.
      .order("created_at", { ascending: false })
      .limit(REDDIT_LICENSE_EVENT_LIMIT)
    if (error) return { licenses: [], readError: error.message ?? "the license record could not be read" }
    // ZD1: the state remembers WHERE it was read (non-enumerable — never serialized), so the rate window is taken in the same store.
    return Object.defineProperty({ licenses: foldRedditLicenseEvents((data ?? []) as AuditRow[]), readError: null }, STATE_STORE, { value: db, enumerable: false }) as RedditLicenseState
  } catch (e) {
    return { licenses: [], readError: (e as Error)?.message ?? String(e) }
  }
}

export type RedditAccessRefusalCode =
  | "unreadable" | "no_platform_license" | "not_cosigned" | "revoked" | "not_yet_effective" | "expired"
  | "endpoint_not_permitted" | "purpose_not_permitted" | "ai_use_not_permitted" | "subreddit_not_covered" | "rate_limited"

export type RedditAccessDecision =
  | { allowed: true; licenseId: string; agreementReference: string; rateLimitPerMinute: number; retentionDays: number; deletionPropagationHours: number; aiUse: RedditAiUse }
  | { allowed: false; code: RedditAccessRefusalCode; reason: string; alternate: string }

/** The compliant alternate the gate names (the ladder's next RUNNING source for the Reddit row; kept literal here so the gate
 *  never needs the ladder module — scripts/wave159-y10-guard.ts holds the two in agreement). */
export const REDDIT_ALTERNATE_SOURCE = "Questions your own visitors and clients ask, local news and community calendars, and the other running sources on the content intelligence page"

const AI_RANK: Readonly<Record<RedditAiUse, number>> = Object.freeze({ none: 0, derived_topics_only: 1, model_input: 2 })

/**
 * PURE — THE ONE PLATFORM GATE for an automated Reddit read. `moderatorPermission` is what a tenant recorded (a subreddit
 * moderator's written permission): it is reported in the refusal and NEVER opens the gate — the ruling's "supplementary, not a
 * substitute". `subreddit` null asks "is any read at all permitted?" (a run that would read nothing never starts).
 */
export function decideRedditAccess(state: RedditLicenseState, q: { now: Date; endpoint: RedditEndpoint; purpose: RedditPurpose; subreddit: string | null; moderatorPermission?: boolean }): RedditAccessDecision {
  const refuse = (code: RedditAccessRefusalCode, reason: string): RedditAccessDecision => ({ allowed: false, code, reason, alternate: REDDIT_ALTERNATE_SOURCE })
  if (state.readError) return refuse("unreadable", `The platform's Reddit authorization could not be read (${state.readError}), so nothing is collected from Reddit.`)
  const nowMs = q.now.getTime()
  const live = state.licenses.filter((l) => !l.revokedAt)
  const supplementary = q.moderatorPermission ? " A community moderator's permission is on record, but it is supplementary — it never replaces Reddit's own agreement." : ""
  if (state.licenses.length === 0) return refuse("no_platform_license", `No Reddit data agreement is recorded for the platform, so nothing is collected from Reddit automatically.${supplementary}`)
  if (live.length === 0) return refuse("revoked", `The platform's Reddit authorization was revoked, so nothing is collected from Reddit.${supplementary}`)
  const cosigned = live.filter((l) => l.cosignedBy && l.cosignedBy.userId !== l.recordedBy.userId)
  if (cosigned.length === 0) return refuse("not_cosigned", `The platform's Reddit authorization is recorded but not yet co-signed by a second, oversight staff member, so nothing is collected.${supplementary}`)
  const inForce = cosigned.filter((l) => Date.parse(l.effectiveAt) <= nowMs && (l.expiresAt === null || Date.parse(l.expiresAt) > nowMs))
  if (inForce.length === 0) {
    const future = cosigned.some((l) => Date.parse(l.effectiveAt) > nowMs)
    return future
      ? refuse("not_yet_effective", "The platform's Reddit authorization has not taken effect yet, so nothing is collected.")
      : refuse("expired", "The platform's Reddit authorization has expired, so nothing is collected.")
  }
  const byEndpoint = inForce.filter((l) => l.endpoints.includes(q.endpoint))
  if (byEndpoint.length === 0) return refuse("endpoint_not_permitted", `The Reddit agreement does not cover "${REDDIT_ENDPOINT_LABELS[q.endpoint]}".`)
  const byPurpose = byEndpoint.filter((l) => l.purposes.includes(q.purpose))
  if (byPurpose.length === 0) return refuse("purpose_not_permitted", `The Reddit agreement does not cover "${REDDIT_PURPOSE_LABELS[q.purpose]}".`)
  const byAi = byPurpose.filter((l) => AI_RANK[l.aiUse] >= AI_RANK[PURPOSE_AI_NEED[q.purpose]])
  if (byAi.length === 0) return refuse("ai_use_not_permitted", `"${REDDIT_PURPOSE_LABELS[q.purpose]}" needs "${REDDIT_AI_USE_LABELS[PURPOSE_AI_NEED[q.purpose]]}", which the Reddit agreement does not permit.`)
  const sub = q.subreddit === null ? null : normalizeSubreddit(q.subreddit)
  if (q.subreddit !== null && sub === null) return refuse("subreddit_not_covered", "That community name is not a usable Reddit community name.")
  const covering = sub === null ? byAi : byAi.filter((l) => l.subreddits.includes("*") || l.subreddits.includes(sub))
  if (covering.length === 0) return refuse("subreddit_not_covered", `The Reddit agreement does not cover r/${sub}. A workspace may choose communities only inside the platform's agreement.${supplementary}`)
  // The most recently recorded covering license governs (its limits are the ones applied).
  const lic = [...covering].sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))[0]
  return { allowed: true, licenseId: lic.licenseId, agreementReference: lic.agreement.reference, rateLimitPerMinute: lic.rateLimitPerMinute, retentionDays: lic.retentionDays, deletionPropagationHours: lic.deletionPropagationHours, aiUse: lic.aiUse }
}

// ══ THE LICENSE'S RATE LIMIT, ACROSS EVERY PROCESS (wave 159 round Z, lane ZD1 — PUNCHLIST P12 / Y10 R6) ══════════════════════════════
// TOMBSTONE: an in-process window (a module-level Map of request times, takeRedditRateSlot) lived here — "BLIND SPOT: per instance — two
// concurrent serverless instances each hold their own window", so N instances could make N × the agreement's per-minute limit.
// SURVIVOR: the window now lives in the store the license itself lives in — superadmin_audit_log (the license's own record; a system
// row, actor_email 'system:…', is admitted by m681's CHECK). Each request INSERTS its slot claim first, then reads the minute's claims
// for that license; it is admitted only when fewer than the limit OTHER claims sit in that minute (whatever their order — every
// process sees the same rows), so at most `rateLimitPerMinute` requests are admitted per minute however many processes ask. A claim that could
// not be written, or a window that could not be read, REFUSES (fail closed). A refused claim still counts against the minute
// (conservative: it can only under-admit). The license fold reads only record / co-sign / revoke rows, so slot rows never touch it.
export const REDDIT_RATE_SLOT_ACTION = "platform.data_license.reddit.request_slot"
const RATE_SLOT_ACTOR = "system:reddit_rate_window"
type SlotStore = { from: (t: string) => any }

/** Take one request slot under the license's per-minute limit in the SHARED store; refused = the call is not made. */
async function takeRedditRateSlot(store: SlotStore | null, a: { licenseId: string; perMinute: number; now: Date; endpoint: RedditEndpoint; purpose: RedditPurpose; subreddit: string | null }): Promise<{ ok: true } | { ok: false; code: "rate_limited" | "unreadable"; reason: string }> {
  const refuse = (code: "rate_limited" | "unreadable", reason: string) => ({ ok: false as const, code, reason })
  try {
    const db = store ?? (await import("@/lib/supabase/service")).createServiceClient()
    const at = a.now.toISOString()
    const { data: mine, error } = await db.from("superadmin_audit_log").insert({
      action: REDDIT_RATE_SLOT_ACTION, actor_user_id: null, actor_email: RATE_SLOT_ACTOR, target_type: REDDIT_LICENSE_TARGET_TYPE, target_id: a.licenseId, created_at: at,
      details: { license_id: a.licenseId, endpoint: a.endpoint, purpose: a.purpose, subreddit: a.subreddit },
    }).select("id, created_at")
    const own = ((mine ?? []) as Array<{ id: string; created_at: string | null }>)[0]
    if (error || !own) return refuse("unreadable", `The shared Reddit request window could not be recorded (${error?.message ?? "no row returned"}), so this request is not made.`)
    const cap = a.perMinute * 4 + 50
    const { data: win, error: wErr } = await db.from("superadmin_audit_log").select("id, created_at")
      .eq("action", REDDIT_RATE_SLOT_ACTION).eq("target_id", a.licenseId).gte("created_at", new Date(a.now.getTime() - 60_000).toISOString())
      .order("created_at", { ascending: true }).limit(cap)
    if (wErr) return refuse("unreadable", `The shared Reddit request window could not be read (${wErr.message}), so this request is not made.`)
    const rows = (win ?? []) as Array<{ id: string; created_at: string | null }>
    if (rows.length >= cap) return refuse("rate_limited", `The Reddit agreement allows ${a.perMinute} requests a minute; that limit is reached, so this request waits for the next run.`)
    // Every OTHER claim this minute counts, whatever its order: the admitted request whose read came last saw every other admitted
    // claim (each was written before its own read), so at most `perMinute` are ever admitted. Concurrent claims can both be refused.
    const others = rows.filter((r) => String(r.id) !== String(own.id)).length
    return others < a.perMinute ? { ok: true } : refuse("rate_limited", `The Reddit agreement allows ${a.perMinute} requests a minute; that limit is reached, so this request waits for the next run.`)
  } catch (e) {
    return refuse("unreadable", `The shared Reddit request window could not be reached (${(e as Error)?.message ?? String(e)}), so this request is not made.`)
  }
}

/**
 * Decide AND take a rate slot — what every automated Reddit caller asks before its one request (the Apify post search in the
 * lead, recruiting and prospect sourcers included). Loads the record when `state` is not given. Refused = the caller makes ZERO
 * calls. The slot is taken in the store the license was read from (the caller's client, else the state's own store, else the
 * service client) — one window for every process.
 */
export async function authorizeRedditCall(q: { endpoint: RedditEndpoint; purpose: RedditPurpose; subreddit: string | null; moderatorPermission?: boolean; state?: RedditLicenseState; client?: { from: (t: string) => any }; now?: Date }): Promise<RedditAccessDecision> {
  const now = q.now ?? new Date()
  const state = q.state ?? await loadRedditLicenseState(q.client)
  const d = decideRedditAccess(state, { now, endpoint: q.endpoint, purpose: q.purpose, subreddit: q.subreddit, moderatorPermission: q.moderatorPermission })
  if (!d.allowed) return d
  const store = q.client ?? (state as { [STATE_STORE]?: SlotStore })[STATE_STORE] ?? null
  const slot = await takeRedditRateSlot(store, { licenseId: d.licenseId, perMinute: d.rateLimitPerMinute, now, endpoint: q.endpoint, purpose: q.purpose, subreddit: q.subreddit })
  if (!slot.ok) return { allowed: false, code: slot.code, reason: slot.reason, alternate: REDDIT_ALTERNATE_SOURCE }
  return d
}

/** THE counted seam — the one listing request. Reached ONLY from readRedditTopThreads, after an allowed decision. */
async function redditListingCall(subreddit: string, window: RedditWindow, limit: number) {
  return callConnector<RedditListing>({
    connector: "reddit",
    baseUrl:   "https://www.reddit.com",
    path:      `r/${encodeURIComponent(subreddit)}/top.json`,
    method:    "GET",
    auth:      { style: "none" },
    query:     { t: window, limit: String(limit) },
    headers:   { "User-Agent": "VipReOS-ContentIntel/1.0 (real-estate topic intelligence)" },
    responseType: "json",
    timeoutMs:    20_000,
  })
}

export type RedditThreadsResult =
  | { ok: true; threads: RedditTopThread[]; removedPermalinks: string[]; licenseId: string; agreementReference: string; retentionDays: number; aiUse: RedditAiUse }
  | { ok: false; code: RedditAccessRefusalCode | "fetch_failed"; reason: string; alternate: string }

/**
 * The top threads of ONE community, through the platform gate. A thread Reddit reports deleted or removed is never returned —
 * its permalink comes back in `removedPermalinks` so the caller propagates the deletion. No author is read.
 */
export async function readRedditTopThreads(args: { subreddit: string; window: RedditWindow; limit?: number; purpose: RedditPurpose; state?: RedditLicenseState; client?: { from: (t: string) => any }; now?: Date }): Promise<RedditThreadsResult> {
  const d = await authorizeRedditCall({ endpoint: "subreddit_top_listing", purpose: args.purpose, subreddit: args.subreddit, state: args.state, client: args.client, now: args.now })
  if (!d.allowed) return { ok: false, code: d.code, reason: d.reason, alternate: d.alternate }
  const limit = Math.min(args.limit ?? 25, 100)
  const res = await redditListingCall(normalizeSubreddit(args.subreddit) ?? args.subreddit, args.window, limit)
  if (!res.ok || !res.data) return { ok: false, code: "fetch_failed", reason: `Reddit did not answer (${res.error ?? res.status ?? "no response"}).`, alternate: REDDIT_ALTERNATE_SOURCE }

  const items = res.data.data?.children ?? []
  const now = (args.now ?? new Date()).getTime() / 1000
  const out: RedditTopThread[] = []
  const removedPermalinks: string[] = []
  for (const it of items) {
    const d2 = it.data
    if (!d2?.id || !d2.title) continue
    // DELETED / REMOVED at the source: never stored; reported so every topic citing it is retired (DG-06 deletion).
    const self = String(d2.selftext ?? "").trim()
    if (d2.removed_by_category || self === "[deleted]" || self === "[removed]" || d2.author === "[deleted]") {
      if (d2.permalink) removedPermalinks.push(`https://www.reddit.com${d2.permalink}`)
      continue
    }
    if (d2.over_18) continue  // skip NSFW
    if (d2.stickied) continue // skip sticky/mod posts
    const ageHours = Math.max(1, (now - d2.created_utc) / 3600)

    // Score: a logarithmic mix of upvotes + comments weighted higher when recent. Normalized to 0-100. The constants are
    // tuned for real-estate subreddits where top threads typically land 200-3000 upvotes / week.
    const upScore   = Math.min(60, 12 * Math.log10(d2.ups + 1))
    const cmtScore  = Math.min(30, 9  * Math.log10(d2.num_comments + 1))
    const freshness = Math.max(0, 10 - Math.log2(ageHours))
    const score     = Math.max(0, Math.min(100, Math.round(upScore + cmtScore + freshness)))

    out.push({
      thread_id:        d2.id,
      title:            d2.title,
      permalink:        `https://www.reddit.com${d2.permalink}`,
      url:              d2.url,
      selftext:         (d2.selftext ?? "").slice(0, 4000),
      upvotes:          d2.ups,
      comments:         d2.num_comments,
      created_utc:      d2.created_utc,
      subreddit:        d2.subreddit,
      engagement_score: score,
      categories:       inferCategories(d2.title, d2.selftext ?? ""),
    })
  }
  return { ok: true, threads: out, removedPermalinks, licenseId: d.licenseId, agreementReference: d.agreementReference, retentionDays: d.retentionDays, aiUse: d.aiUse }
}

/** The top threads as a plain list (the market pulse's best-effort read). A refusal is an EMPTY list and a logged line — never a
 *  call. The topic cron uses readRedditTopThreads, which carries the refusal. */
export async function fetchTopThreads(args: { subreddit: string; window: RedditWindow; limit?: number; purpose: RedditPurpose; now?: Date }): Promise<RedditTopThread[]> {
  const r = await readRedditTopThreads(args)
  if (!r.ok) { console.warn(`[reddit] r/${args.subreddit} not read: ${r.reason}`); return [] }
  return r.threads
}

/**
 * DELETION PROPAGATION (DG-06: "If content is deleted, execute required deletion at the source-provenance/derived-content
 * level"). Every topic of EVERY owner (each tenant, and the platform's own pool) that cites the permalink is re-evaluated
 * through THE survivor (topic-intake.ts reevaluateRemovedTopicSource): the citing observation leaves the provenance, and a
 * topic left with no other source is retired ('rejected') — its derived (reworded) content stops feeding anything. Counted.
 */
export async function propagateRedditDeletion(db: { from: (t: string) => any }, args: { permalink: string; now?: Date }): Promise<{ ok: boolean; owners: number; reevaluated: number; retired: number; kept: number; errors: string[] }> {
  const out = { ok: false, owners: 0, reevaluated: 0, retired: 0, kept: 0, errors: [] as string[] }
  const permalink = String(args.permalink ?? "").trim()
  if (!/^https:\/\/www\.reddit\.com\/r\//.test(permalink)) { out.errors.push("not a Reddit thread link"); return out }
  // Every owner whose pool cites it — by the provenance (jsonb containment) AND by the row's own source link.
  const owners = new Set<string | null>()
  for (const q of [
    db.from("content_topic_bank").select("id, brokerage_id").contains("raw_data", { provenance: [{ urls: [permalink] }] }),
    db.from("content_topic_bank").select("id, brokerage_id").eq("source_url", permalink),
  ]) {
    const { data, error } = await q
    if (error) { out.errors.push(`read refused: ${error.message ?? "unknown"}`); return out }
    for (const r of (data ?? []) as Array<{ brokerage_id: string | null }>) owners.add(r.brokerage_id ?? null)
  }
  const { reevaluateRemovedTopicSource } = await import("@/lib/content-intel/topic-intake")
  for (const owner of owners) {
    const r = await reevaluateRemovedTopicSource(db as never, owner === null
      ? { brokerageId: null, platform: true, sourceUrl: permalink, disposition: "deleted", now: args.now }
      : { brokerageId: owner, sourceUrl: permalink, disposition: "deleted", now: args.now })
    out.owners++
    out.reevaluated += r.reevaluated; out.retired += r.retired; out.kept += r.kept
    if (!r.ok) out.errors.push(`${owner ?? "platform"}: ${r.error ?? "refused"}`)
  }
  out.ok = out.errors.length === 0
  return out
}

/**
 * Derive category tags from the title+body. Used by the topic-bank picker so the podcast/newsletter can pull "buyer_advice" +
 * "finance" themed content without re-running an LLM call per topic.
 */
function inferCategories(title: string, body: string): string[] {
  const text = `${title} ${body}`.toLowerCase()
  const cats: string[] = []
  const add = (c: string) => { if (!cats.includes(c)) cats.push(c) }
  if (/\b(rate|mortgage|interest|refi|refinance|points|apr|fha|va loan)\b/.test(text)) add("finance")
  if (/\b(first time|firsttime|down payment|closing cost|escrow|earnest)\b/.test(text)) add("buyer_advice")
  if (/\b(sell|seller|listing agreement|asking price|cma|home prep|stag)\b/.test(text)) add("seller_advice")
  if (/\b(market|inventory|home prices|appreciation|trend|crash|housing market)\b/.test(text)) add("market_education")
  if (/\b(neighborhood|school district|hoa|gated|walkable|commute)\b/.test(text)) add("neighborhood")
  if (/\b(renovation|remodel|fix and flip|diy|home improvement|inspection)\b/.test(text)) add("home_improvement")
  if (/\b(law|regulation|tcpa|fair housing|disclosure|article 16|nar)\b/.test(text)) add("regulation")
  if (/\b(tip|advice|how to|what to know|guide|q&a)\b/.test(text)) add("buyer_advice")
  if (cats.length === 0) add("market_education") // safest default for real-estate threads
  return cats
}

// ─── Wave 159 round Y review (B3 / B5): RETENTION AND DELETION DO NOT DEPEND ON COLLECTION BEING ALLOWED ─────────────────────

/** PURE. What the platform's agreement obliges the platform to keep or delete NOW, derived from the record alone - NOT from an
 *  allowed access decision (a revoked or expired agreement is exactly when deletion matters most). null = nothing can be said
 *  (no record, or the record could not be read): the sweep is skipped and says so, never "nothing to delete". */
export type RedditRetentionPolicy = {
  basis: "retention_window" | "revoked" | "expired"
  /** Reddit-derived rows older than this are deleted. */
  cutoffIso: string
  retentionDays: number
  /** deletionPropagationHours: a revoked / expired agreement's deletion is due this long after it ended (null = still in force). */
  deletionDueBy: string | null
}
export function redditRetentionPolicy(state: RedditLicenseState, now: Date): RedditRetentionPolicy | null {
  if (state.readError || state.licenses.length === 0) return null
  const latest = [...state.licenses].sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))[0]
  const endedPlus = (iso: string | null, hours: number) => (iso ? new Date(Date.parse(iso) + hours * 3_600_000).toISOString() : null)
  if (state.licenses.every((l) => l.revokedAt)) {
    const revokedAt = state.licenses.map((l) => l.revokedAt as string).sort().reverse()[0]
    return { basis: "revoked", cutoffIso: now.toISOString(), retentionDays: 0, deletionDueBy: endedPlus(revokedAt, latest.deletionPropagationHours) }
  }
  const live = state.licenses.filter((l) => !l.revokedAt)
  if (live.every((l) => l.expiresAt !== null && Date.parse(l.expiresAt) <= now.getTime())) {
    const expiresAt = live.map((l) => l.expiresAt as string).sort().reverse()[0]
    return { basis: "expired", cutoffIso: now.toISOString(), retentionDays: 0, deletionDueBy: endedPlus(expiresAt, latest.deletionPropagationHours) }
  }
  const days = Math.min(...live.map((l) => l.retentionDays))
  return { basis: "retention_window", cutoffIso: new Date(now.getTime() - days * 86_400_000).toISOString(), retentionDays: days, deletionDueBy: null }
}

/** The tables the Apify Reddit sourcers write, and the `source` value each stamps (lib/lead-pipeline/social-sourcer.ts,
 *  lib/recruit-pipeline/recruit-sourcer.ts, lib/platform/prospect-sourcer.ts). */
export const REDDIT_SOURCED_ROW_SOURCES: ReadonlyArray<{ table: string; sources: readonly string[]; onlyUntouched?: boolean }> = Object.freeze([
  { table: "raw_scraped_leads", sources: ["reddit_intent", "reddit_relocation"] },
  { table: "raw_recruit_prospects", sources: ["reddit_agent_switch"] },
  // A prospect someone has contacted or converted is a business record with its own history - not purged by a retention sweep.
  { table: "platform_prospects", sources: ["reddit_os_intent"], onlyUntouched: true },
])

/**
 * Delete the Reddit-sourced rows older than the cutoff from the raw lead, raw recruit and platform prospect tables (identified by
 * their `source`). Every delete is `.select()`ed and COUNTED (CLAUDE.md section 3: a delete that matches nothing also resolves); a
 * refusal is reported, never swallowed. BLIND SPOT: a lead / recruit / prospect already PROMOTED out of these rows keeps its own
 * record (no handle is ever stored on it - withoutRedditAuthor); movement_signals derived from a raw lead cascade with it.
 */
export async function sweepRedditSourcedRows(db: { from: (t: string) => any }, args: { cutoffIso: string }): Promise<{ deleted: Record<string, number>; errors: string[] }> {
  const deleted: Record<string, number> = {}
  const errors: string[] = []
  for (const t of REDDIT_SOURCED_ROW_SOURCES) {
    let q = db.from(t.table).delete().in("source", [...t.sources]).lt("created_at", args.cutoffIso)
    if (t.onlyUntouched) q = q.eq("status", "new").is("converted_brokerage_id", null)
    const { data, error } = await q.select("id")
    if (error) { errors.push(`${t.table}: ${error.message ?? "refused"}`); continue }
    deleted[t.table] = ((data ?? []) as unknown[]).length
  }
  return { deleted, errors }
}
