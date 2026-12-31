// lib/social/publisher.ts
// Platform publishing library for Layer 9.2 Social Media Automation
// Supports: facebook, instagram, linkedin, twitter, tiktok, youtube, pinterest
//
// THE ONE RULE (wave 160, lane PUB): a post goes out AS THE USER MADE IT or it is refused with the reason. Nothing is truncated,
// dropped or re-shaped, and success is reported only for a post the provider confirmed. `outcomeUnknown` = the provider accepted
// something and never confirmed it: never re-sent blind (the ledger settles it 'unknown').
//
// All social API egress routes through the single connector-gateway (the /ecc:api-connector-builder
// "one egress path" rule). YouTube is the lone exception: its resumable upload needs the init
// response's Location header + a binary PUT to that returned URL, neither of which the gateway
// (parsed body, no header access) can express — so it stays on raw fetch, documented inline.

import { callConnector, type GatewayAuth } from "@/lib/agentic-os/connector-gateway"
import { INSTAGRAM_CAROUSEL_MAX } from "@/lib/video/media-variant-contract"
import { graphPost } from "@/lib/providers/meta/client"
import { withActionLedger, isTimeoutLike, type ActionReasonCode, type LedgerClient } from "@/lib/kernel/action-ledger"
import { resolveMediaInfo, type MediaInfo, type MediaKind } from "@/lib/social/media-kind"
import { xGrantCanUploadMedia } from "@/lib/social/oauth-config"

/** One social POST through the gateway. Returns the gateway result; callers map the provider shape. */
function socialPost(connector: string, baseUrl: string, path: string, body: unknown, auth: GatewayAuth, headers?: Record<string, string>) {
  return callConnector<any>({ connector, baseUrl, path, method: "POST", auth, body, headers }).then(tagged429)
}

export interface PublishParams {
  content: string
  mediaUrls?: string[]
  accessToken: string
  accountId: string
  hashtags?: string[]
  /**
   * YouTube only: the upload's privacyStatus — REQUIRED, with NO default (wave 143, lane 143F; the 142K
   * open item). It was the literal "public" inside publishToYouTube (wave 142), then a `?? "public"`
   * default that let any caller that forgot to say broadcast: a human-drafted YouTube post of a thank-you
   * video would have uploaded public. Now every caller NAMES it, and a call without one is refused before
   * any byte leaves (fail closed). The tenant cron resolves it per post at SEND time from the SAME
   * classification the queue used (lib/video/youtube-publish.ts resolveYouTubePrivacy: a file that is a
   * public-marketing video goes "public"; a file that is a client / personal / unapproved video goes
   * "private" — never broadcast); the platform's own product video names "public" explicitly.
   */
  privacyStatus?: "public" | "unlisted" | "private"
  /** How long to wait on a provider that processes media after accepting it. Proofs pass intervalMs 0. */
  poll?: { intervalMs: number; attempts: number }
  /** Epoch ms: the caller's run ends soon after this. All waiting on a provider, across every step, stops here. */
  deadline?: number
  /** social_media_accounts.scope — the grant recorded at connect; null = not recorded. */
  grantedScope?: string | null
  /** What each mediaUrls entry IS. A kind passed in is kept; the door fills the rest (lib/social/media-kind.ts). */
  kinds?: MediaKind[]
}

export interface PublishResult {
  success: boolean
  externalPostId?: string
  error?: string
  platform: string
  /** The provider may hold the post and did not say; externalPostId then carries the handle it accepted (if any). */
  outcomeUnknown?: boolean
  /** Nothing was posted only because the run was out of time (or the provider still processing): safe to try again. */
  deferred?: boolean
  /** With `deferred`: a limit or the run's clock, not a refusal — it spends no ledger attempt. */
  uncounted?: boolean
  /** With `deferred`: how long before trying again is worth it. */
  retryAfterMs?: number
  /** Not sent and will not resolve by waiting: a person fixes the post (unknown media kind). */
  held?: boolean
  /** It is live, but not exactly as laid out (Instagram crops a mixed-shape carousel). Never a plain success. */
  warning?: string
}

// TOMBSTONE (wave 160 integration): INSTAGRAM_CAROUSEL_MAX moved beside the other carousel bounds,
// lib/video/media-variant-contract.ts SOCIAL_CAROUSEL_SLIDES; this publisher imports it.
/** Same page: each account may publish 50 posts in a rolling 24 hours; a carousel counts as one. */
const INSTAGRAM_DAILY_POSTS = 50

/** The account's own quota, asked before anything is built. Unreadable → not sent ("nobody checked" is not "under the limit").
 *  https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/content_publishing_limit/ */
async function instagramQuotaHold(params: PublishParams): Promise<PublishResult | null> {
  const { graphGet } = await import("@/lib/providers/meta/client")
  const res = await graphGet<any>(params.accessToken, [params.accountId, "content_publishing_limit"], { fields: "quota_usage,config" })
  const row = res.data?.data?.[0]
  const hold = (error: string): PublishResult => ({ success: false, platform: "instagram", deferred: true, uncounted: true, retryAfterMs: 60 * 60_000, error })
  if (!res.ok || typeof row?.quota_usage !== "number") return hold(`Instagram's daily posting limit could not be checked (${res.error ?? "no usage returned"}), so it was not sent; it will be tried again.`)
  return row.quota_usage >= Math.min(row.config?.quota_total ?? INSTAGRAM_DAILY_POSTS, INSTAGRAM_DAILY_POSTS)
    ? hold(`Instagram's daily limit of ${INSTAGRAM_DAILY_POSTS} posts is reached; this goes out when it resets`)
    : null
}

/** What can be said about a carousel's shapes from stored dimensions. It is never called checked when a slide had none. */
function cropWarning(media: MediaInfo[]): string | undefined {
  if (media.length < 2) return undefined
  const [first, ...rest] = media
  const lead = first.width && first.height ? first.width / first.height : null
  const off = lead ? rest.flatMap((m, i) => (m.width && m.height && Math.abs(m.width / m.height - lead) / lead > 0.01 ? [i + 2] : [])) : []
  const list = off.length === 1 ? `slide ${off[0]}` : `slides ${off.slice(0, -1).join(", ")} and ${off[off.length - 1]}`
  const notes = [
    off.length ? `Instagram will crop ${list} to the first slide's shape` : "",
    media.some((m) => !m.width || !m.height) ? "Slide shapes not checked: Instagram crops every slide to the first one's shape" : "",
  ].filter(Boolean)
  return notes.length ? notes.join(". ") : undefined
}

/** BEFORE THE LEDGER CLAIM (a hold here spends no attempt): what each file is, and Instagram's daily limit. */
async function prepare(platform: string, params: PublishParams, brokerageId: string | null): Promise<{ hold: PublishResult } | { params: PublishParams; warning?: string }> {
  const urls = params.mediaUrls ?? []
  // An over-cap or otherwise invalid post is refused by the publish path itself, with no request made here.
  if (!validateContentForPlatform(platform, composeText(platform, params), urls).valid) return { params }
  let media: MediaInfo[] = []
  if (urls.length) {
    let svc: unknown = null
    try { svc = (await import("@/lib/supabase/service")).createServiceClient() } catch (e) { console.error(`[social/publisher] no storage client: ${e instanceof Error ? e.message : String(e)}`) }
    const read = await resolveMediaInfo(svc, brokerageId, urls, params.kinds)
    const unknown = read.ok ? read.media.findIndex((m) => !m.kind) : -1
    if (!read.ok || unknown >= 0) {
      return { hold: { success: false, platform, held: true, error: `Held — ${read.ok ? `what kind of file media item ${unknown + 1} is cannot be told from its record, our storage or its name; attach it from your media library` : read.error}. Nothing was posted.` } }
    }
    media = read.media
    params = { ...params, kinds: media.map((m) => m.kind as MediaKind) }
  }
  if (platform.toLowerCase() === "instagram") {
    const hold = await instagramQuotaHold(params)
    if (hold) return { hold }
  }
  return { params, warning: platform.toLowerCase() === "instagram" ? cropWarning(media) : undefined }
}
const warned = (r: PublishResult, warning?: string): PublishResult => (warning && r.success ? { ...r, warning } : r)

/**
 * Publish content to a social platform
 * Returns the external post ID on success, throws on failure
 */
/** ACTION LEDGER context for a publish (wave 98). The tenant is required for a ledger row
 *  (agent_action_ledger.brokerage_id NOT NULL); the platform's own posts carry none and publish
 *  unledgered. `cycle` (e.g. `<social_posts.id>:<platform>`) makes the publish at-most-once. */
export interface SocialPublishLedger {
  brokerageId: string | null
  postId?: string | null
  cycle?: string | null
  reasonCode?: ActionReasonCode | null
  actorUserId?: string | null
  /** WAVE 157 (lane 157C): an explicit key wins over `cycle` — a coordinated destination is keyed by tenant + account + content
   *  version (lib/social/coordinated-posting.ts coordinatedReceiptKey), so a second row for the same destination replays. */
  idempotencyKey?: string | null
  /** WAVE 157 (lane 157C): receipt facts (destination, account owner, campaign, content version) recorded on the ledger row. */
  detail?: Record<string, unknown> | null
}

// TOMBSTONE (CLAUDE.md §1.1, wave 157): `TIMEOUT_LIKE`, a shorter copy of the ledger's "did the provider answer?" rule, stood here
// (and matched a bare `504` inside any id the error quoted). The survivor is lib/kernel/action-ledger.ts isTimeoutLike.

export async function publishToSocialPlatform(
  platform: string,
  params: PublishParams,
  ledger?: SocialPublishLedger,
): Promise<PublishResult> {
  // ACTION LEDGER (wave 98, lane 98B) — this is the single door every social publish goes
  // through (see the pre-flight note below), so it is where the publish is claimed and settled.
  // A publish whose status flip failed is retried by the cron; with a cycle the retry REPLAYS
  // the external post id instead of posting twice.
  if (!ledger?.brokerageId) {
    const ready = await prepare(platform, params, null)
    return "hold" in ready ? ready.hold : warned(await publishToSocialPlatformUnledgered(platform, ready.params), ready.warning)
  }
  // WAVE 155 (lane 155J — carries lane 155D Outside-lane 5): a tenant post whose media is a studio asset publishes only while
  // that asset's approval still holds (approval-authority.ts marketingApprovalReopened — edited, regenerated or rejected
  // since it was approved refuses). Checked BEFORE the ledger claim, so a refusal posts nothing and claims nothing; a refused
  // read refuses (fail closed). The platform's own posts (no tenant) carry no tenant asset and are unaffected.
  if (params.mediaUrls?.length) {
    const [{ refuseReopenedMarketingAssets }, { createServiceClient }] = await Promise.all([import("@/lib/kernel/approval-authority"), import("@/lib/supabase/service")])
    const media = await refuseReopenedMarketingAssets(createServiceClient() as any, ledger.brokerageId, params.mediaUrls)
    if (!media.ok) return { success: false, platform, error: `Not published — ${media.reason}` }
  }
  const ready = await prepare(platform, params, ledger.brokerageId)
  if ("hold" in ready) return ready.hold
  return ledgerSocialPublish(platform, ready.params, ledger as SocialPublishLedger & { brokerageId: string }, () => publishToSocialPlatformUnledgered(platform, ready.params)).then((r) => warned(r, ready.warning))
}

/**
 * The ledger half of the social door — claim → `publish()` → settle.
 * @proofSeam exported so scripts/action-ledger-guard.ts proves one publish = one ledger row and a retried post (status flip lost) publishes once.
 */
export function ledgerSocialPublish(
  platform: string,
  params: PublishParams,
  ledger: SocialPublishLedger & { brokerageId: string },
  publish: () => Promise<PublishResult>,
  opts?: { client?: LedgerClient },
): Promise<PublishResult> {
  return withActionLedger<PublishResult>({
    brokerageId: ledger.brokerageId,
    action: "marketing.social.publish",
    channel: "social",
    actor: ledger.actorUserId ? { type: "user", userId: ledger.actorUserId } : { type: "system" },
    subject: ledger.postId ? { type: "social_post", id: ledger.postId } : { type: "social_account", id: null, ref: params.accountId },
    // m691: a scheduled social post has its own reason (it was UNSPECIFIED — no m687 code fit).
    reasonCode: ledger.reasonCode ?? "SCHEDULED_CONTENT_PUBLISH",
    reasonDetail: `publish to ${platform}`,
    cycle: ledger.cycle ?? null,
    idempotencyKey: ledger.idempotencyKey ?? null,
    detail: ledger.detail ?? null,
    riskClass: "COMMUNICATION",
    systemSource: "social_publisher",
  }, publish, {
    settle: (r) => r.uncounted
      ? { status: "skipped", outcome: "deferred", provider: platform, error: r.error ?? null }
      : r.success
      ? { status: "executed", outcome: "published", provider: platform, providerRef: r.externalPostId ?? null, costUsd: 0 }
      : { status: r.outcomeUnknown || isTimeoutLike(r.error) ? "unknown" : "failed", outcome: "publish_failed", provider: platform, providerRef: r.outcomeUnknown ? r.externalPostId ?? null : null, error: r.error ?? null },
    replay: (claim) => claim.kind === "replay"
      ? { success: true, externalPostId: claim.entry.provider_ref ?? undefined, platform }
      : { success: false, platform, outcomeUnknown: claim.kind !== "refused", error: claim.kind === "refused" ? claim.error : `publish ${claim.kind === "unknown" ? "outcome unknown — not re-posted; reconcile it first" : "already in flight"}` },
  }, opts)
}

async function publishToSocialPlatformUnledgered(
  platform: string,
  params: PublishParams
): Promise<PublishResult> {
  try {
    // ── PRE-FLIGHT (orphan burn-down, lane O — validateContentForPlatform WIRED) ──
    // This function is the single door every social publish goes through
    // (app/api/cron/publish-social-posts/route.ts:188 and :240,
    // app/actions/superadmin/platform-social.ts:202), and until now it handed
    // the provider whatever it was given. A 400-character caption on Twitter or
    // an Instagram post with no media reached the network, failed there, and
    // came back as an opaque provider error on a scheduled post nobody was
    // watching. validateContentForPlatform (below in this file) held the exact
    // per-platform limits needed to catch that locally and had no caller at all;
    // this is the check it was written for. Its message names the limit that was
    // actually exceeded, or the media that is actually required.
    //
    // The "unknown platform" verdict is deliberately NOT consumed here — the
    // switch below owns that refusal, so adding a platform to the switch without
    // adding it to the limits table degrades to today's behaviour (published,
    // unchecked) instead of a false "unknown platform" on a platform that IS
    // supported.
    params = { ...params, deadline: params.deadline ?? Date.now() + PUBLISH_WAIT_MS }
    const preflight = validateContentForPlatform(platform, composeText(platform, params), params.mediaUrls, params.kinds)
    if (!preflight.valid && !preflight.error?.startsWith("Unknown platform")) {
      return { success: false, error: preflight.error, platform }
    }

    switch (platform.toLowerCase()) {
      case "facebook":
        return await publishToFacebook(params)
      case "instagram":
        return await publishToInstagram(params)
      case "linkedin":
        return await publishToLinkedIn(params)
      case "twitter":
        return await publishToTwitter(params)
      case "tiktok":
        return await publishToTikTok(params)
      case "youtube":
        return await publishToYouTube(params)
      case "pinterest":
        return await publishToPinterest(params)
      case "google_business":
        return await publishToGoogleBusiness(params)
      default:
        return {
          success: false,
          error: `Platform ${platform} not supported`,
          platform,
        }
    }
  } catch (error: any) {
    console.error(`[social/publisher] Failed to publish to ${platform}:`, error)
    return {
      success: false,
      ...(isProviderLimit(error.message) || error instanceof Released || (error instanceof OutOfTime && Date.now() >= (params.deadline ?? Infinity))
        ? { deferred: true, uncounted: true, retryAfterMs: isProviderLimit(error.message) ? 60 * 60_000 : undefined }
        : error instanceof OutOfTime ? { deferred: true } : {}),
      error: error.message || `Failed to publish to ${platform}`,
      platform,
    }
  }
}

// ── shared rules ─────────────────────────────────────────────────────────────

/** The text exactly as it goes out: the caption plus its hashtags. Every length rule is judged on THIS string. */
function composeText(platform: string, params: PublishParams): string {
  const tags = (params.hashtags ?? []).map((h) => `#${String(h).replace(/^#+/, "")}`).join(" ")
  if (!tags) return params.content
  return `${params.content}${platform.toLowerCase() === "twitter" ? " " : "\n\n"}${tags}`
}

/** A step BEFORE the post is created failed: nothing is live, so the message must never read as "did the provider answer?". */
function notSent(step: string, error: string | null | undefined): Error {
  const why = !error || isTimeoutLike(error) ? "the provider did not answer" : error
  return new Error(`${step}: ${why}. Nothing was posted.`)
}

function unknownOutcome(platform: string, what: string, handle?: string): PublishResult {
  return { success: false, platform, outcomeUnknown: true, externalPostId: handle, error: `Outcome unknown — ${what} It was not sent again; check the channel before retrying.` }
}

/** The answer to the call that CREATES the post: an unanswered call, or an answer naming no post, is unknown — never success. */
function createdPost(platform: string, res: { ok: boolean; error?: string | null }, id: unknown): PublishResult {
  if (!res.ok) {
    if (isProviderLimit(res.error)) return { success: false, platform, deferred: true, uncounted: true, retryAfterMs: 60 * 60_000, error: `${platform}'s limit is reached (${res.error}). Nothing was posted; it goes out when the limit resets.` }
    if (isTimeoutLike(res.error)) return unknownOutcome(platform, `the publish call was not answered (${res.error}).`)
    return { success: false, platform, error: res.error || `${platform} API error` }
  }
  if (!id) return unknownOutcome(platform, `${platform} accepted the request and returned no post id.`)
  return { success: true, externalPostId: String(id), platform }
}

class OutOfTime extends Error {}
/** The run's clock ran out before a step: the claim is handed back and nothing is counted against the post. */
class Released extends OutOfTime {}
/** A provider's quota or rate limit (429 and its spellings): nothing was posted and nothing is wrong with the post. */
const isProviderLimit = (error: unknown): boolean => /HTTP 429|rate[ -]?limit|too many requests|quotaExceeded|quota exceeded|request limit reached|2207042/i.test(String(error ?? ""))
const tagged429 = <T extends { status?: number | null; error?: string | null }>(r: T): T => (r.status === 429 ? { ...r, error: `HTTP 429 ${r.error ?? ""}` } : r)
/** Longest one publish waits on a provider when the caller names no deadline (well inside a 300 s route). */
const PUBLISH_WAIT_MS = 100_000

/** Ask until `step` answers, the attempts are spent, or the deadline passes (null). */
async function pollFor<T>(params: PublishParams, step: () => Promise<T | null>): Promise<T | null> {
  const { intervalMs, attempts } = params.poll ?? { intervalMs: 5_000, attempts: 40 }
  for (let i = 0; i < attempts; i++) {
    if (Date.now() >= (params.deadline ?? Infinity)) return null
    const v = await step()
    if (v !== null) return v
    if (intervalMs > 0 && i < attempts - 1) await new Promise((r) => setTimeout(r, intervalMs))
  }
  return null
}
/** Before the post exists: still processing / out of time is a later retry, never a failure of the post. */
function notReady(step: string, why: string): Error {
  return new OutOfTime(`${step}: ${why}. Nothing was posted; it can be tried again.`)
}

// TOMBSTONE (CLAUDE.md §1.1): `mediaKinds`, which fetched one byte of the file to learn its kind, stood here. The survivor is
// lib/social/media-kind.ts resolveMediaInfo (record → our storage metadata → extension → held; never a fetch).

/** A download or upload is started only if the run has time left to finish it; otherwise the claim goes back to the queue. */
const STEP_MS = 60_000
function needTime(params: PublishParams, step: string): void {
  if ((params.deadline ?? Infinity) - Date.now() < STEP_MS) throw new Released(`${step}: this run had too little time left to finish it. Nothing was posted; it can be tried again.`)
}

interface Media { bytes: Buffer; type: string; kind: "image" | "gif" | "video" }
const MIME: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm" }

/** The source file's bytes, for the providers that take an upload. Public hosts only: media URLs arrive from request bodies. */
async function downloadMedia(params: PublishParams, i: number): Promise<Media> {
  const url = params.mediaUrls![i]
  const known = params.kinds?.[i]
  needTime(params, "Fetching the media file")
  const res = await callConnector<Buffer>({ connector: "asset-download", baseUrl: "", path: "", url, method: "GET", auth: { style: "none" }, responseType: "arraybuffer", timeoutMs: STEP_MS, publicHostOnly: true })
  if (!res.ok || !res.data?.byteLength) throw notSent("The media file could not be fetched", res.error)
  const header = String(res.headers?.["content-type"] ?? "").split(";")[0].trim().toLowerCase()
  const ext = url.split(/[?#]/)[0].split(".").pop()?.toLowerCase() ?? ""
  // The stored kind stands, whatever the CDN calls the bytes.
  const type = /^(image|video)\//.test(header) && (!known || header.startsWith(`${known}/`)) ? header : MIME[ext] ?? (known === "video" ? "video/mp4" : known === "image" ? "image/jpeg" : undefined)
  if (!type) throw notSent("The media file", "it is neither a photo nor a video this connector recognizes")
  return { bytes: res.data, type, kind: type === "image/gif" ? "gif" : known ?? (type.startsWith("video/") ? "video" : "image") }
}

/** A multipart/binary upload through the gateway. */
async function upload(connector: string, step: string, url: string, params: PublishParams, body: unknown, bodyType: "binary" | "multipart", headers?: Record<string, string>, method: "POST" | "PUT" = "POST") {
  needTime(params, step)
  const res = tagged429(await callConnector<any>({ connector, baseUrl: "", path: "", url, method, auth: { style: "bearer", token: params.accessToken }, headers, body, bodyType, timeoutMs: STEP_MS }))
  if (!res.ok) throw notSent(step, connector === "twitter" && res.status === 403 ? `${X_RECONNECT} (${res.error})` : res.error)
  return res
}

// Facebook + Instagram route through the official `facebook-nodejs-business-sdk`
// adapter (lib/providers/meta/client.ts, wave 71A) instead of socialPost/the
// connector gateway.

async function graphStep(token: string, path: string[], body: Record<string, unknown>, step: string): Promise<string> {
  const res = await graphPost<any>(token, path, body)
  if (!res.ok || !res.data?.id) throw notSent(step, res.error)
  return String(res.data.id)
}

async function publishToFacebook(params: PublishParams): Promise<PublishResult> {
  const content = composeText("facebook", params)
  const media = params.mediaUrls ?? []
  const post = async (edge: string, body: Record<string, unknown>) => {
    const res = await graphPost<any>(params.accessToken, [params.accountId, edge], body)
    return createdPost("facebook", res, res.data?.id)
  }
  const feed = async (body: Record<string, unknown>) => {
    const res = await graphPost<any>(params.accessToken, [params.accountId, "feed"], body)
    return createdPost("facebook", res, res.data?.id)
  }
  // https://developers.facebook.com/docs/pages-api/posts/
  if (media.length === 0) return feed({ message: content })
  if (media.length === 1 && params.kinds?.[0] === "video") {
    // https://developers.facebook.com/docs/graph-api/reference/page/videos/ (file_url); processing is read back from video.status
    const created = await post("videos", { file_url: media[0], description: content })
    if (!created.success) return created
    const state = await pollFor(params, async () => {
      const { graphGet } = await import("@/lib/providers/meta/client")
      // https://developers.facebook.com/docs/graph-api/reference/video-status/
      const res = await graphGet<any>(params.accessToken, [created.externalPostId!], { fields: "status" })
      const s = res.data?.status?.video_status
      return s === "ready" || s === "error" ? (s as string) : null
    })
    if (state === "error") return { success: false, platform: "facebook", error: "Facebook could not process the video, so it was not posted." }
    if (state !== "ready") return unknownOutcome("facebook", "Facebook accepted the video and was still processing it.", created.externalPostId)
    return created
  }
  // https://developers.facebook.com/docs/graph-api/reference/page/photos/
  if (media.length === 1) return post("photos", { url: media[0], caption: content })
  // Multi-photo post (same page, "Uploading an unpublished photo" then /feed attached_media): all photos or no post.
  const ids: string[] = []
  for (const url of media) ids.push(await graphStep(params.accessToken, [params.accountId, "photos"], { url, published: false }, `Facebook photo ${ids.length + 1} of ${media.length}`))
  return feed({ message: content, attached_media: ids.map((id) => ({ media_fbid: id })) })
}

/** https://developers.facebook.com/docs/instagram-platform/content-publishing/ — GET /<container>?fields=status_code */
async function instagramContainerReady(params: PublishParams, id: string, what: string): Promise<void> {
  const { graphGet } = await import("@/lib/providers/meta/client")
  const state = await pollFor(params, async () => {
    const res = await graphGet<any>(params.accessToken, [id], { fields: "status_code" })
    const s = res.data?.status_code
    return s === "FINISHED" || s === "ERROR" || s === "EXPIRED" ? (s as string) : null
  })
  if (!state) throw notReady(what, "Instagram had not finished processing it")
  if (state !== "FINISHED") throw notSent(what, `Instagram reported ${state}`)
}

async function publishToInstagram(params: PublishParams): Promise<PublishResult> {
  const media = params.mediaUrls ?? []
  if (media.length === 0) throw new Error("Instagram requires media")
  const caption = composeText("instagram", params)
  const container = async (body: Record<string, unknown>, step: string) => {
    const res = await graphPost<any>(params.accessToken, [params.accountId, "media"], body)
    if (!res.ok || !res.data?.id) throw notSent(step, res.error)
    return String(res.data.id)
  }

  // https://developers.facebook.com/docs/instagram-platform/content-publishing/ — single image, reel, or carousel containers
  let creationId: string
  if (media.length === 1) {
    const video = params.kinds?.[0] === "video"
    creationId = await container(video ? { media_type: "REELS", video_url: media[0], caption, share_to_feed: true } : { image_url: media[0], caption }, "Instagram media container")
    if (video) await instagramContainerReady(params, creationId, "Instagram reel")
  } else {
    const children: string[] = []
    for (const url of media) {
      const video = params.kinds?.[children.length] === "video"
      const what = `Instagram carousel item ${children.length + 1} of ${media.length}`
      const id = await container(video ? { media_type: "VIDEO", video_url: url, is_carousel_item: true } : { image_url: url, is_carousel_item: true }, what)
      if (video) await instagramContainerReady(params, id, what)
      children.push(id)
    }
    creationId = await container({ media_type: "CAROUSEL", children: children.join(","), caption }, "Instagram carousel container")
    await instagramContainerReady(params, creationId, "Instagram carousel")
  }

  const res = await graphPost<any>(params.accessToken, [params.accountId, "media_publish"], { creation_id: creationId })
  return createdPost("instagram", res, res.data?.id)
}

const LINKEDIN = "https://api.linkedin.com"
const RESTLI = { "X-Restli-Protocol-Version": "2.0.0" }
/** Versioned (/rest) calls name their version: https://learn.microsoft.com/en-us/linkedin/marketing/versioning */
const LINKEDIN_VERSIONED = { ...RESTLI, "Linkedin-Version": "202611" }
/** /rest/posts `commentary` is "little" text: an unescaped reserved character cuts or re-shapes the post. Hashtags stay.
 *  https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/little-text-format */
function littleText(text: string): string {
  return text.replace(/#[\p{L}\p{N}_]+|[|{}@[\]()<>#\\*_~]/gu, (m) => (m.length > 1 ? m : `\\${m}`))
}

async function publishToLinkedIn(params: PublishParams): Promise<PublishResult> {
  const content = composeText("linkedin", params)
  const author = `urn:li:person:${params.accountId}`
  const auth = { style: "bearer" as const, token: params.accessToken }
  const files: Media[] = []
  for (let i = 0; i < (params.mediaUrls?.length ?? 0); i++) files.push(await downloadMedia(params, i))
  if (files.length > 1 && files.some((f) => f.kind !== "image")) throw new Error("LinkedIn takes several photos, or one video, in a post — not a mix, several videos or an animated GIF. Nothing was posted.")

  if (files.length > 1) {
    const images: Array<{ id: string }> = []
    for (const f of files) {
      // https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/images-api
      const what = `LinkedIn image ${images.length + 1} of ${files.length}`
      const init = await socialPost("linkedin", LINKEDIN, "rest/images?action=initializeUpload", { initializeUploadRequest: { owner: author } }, auth, LINKEDIN_VERSIONED)
      const { uploadUrl, image } = init.data?.value ?? {}
      if (!init.ok || !uploadUrl || !image) throw notSent(what, init.error)
      await upload("linkedin", what, uploadUrl, params, f.bytes, "binary", { "Content-Type": f.type }, "PUT")
      images.push({ id: image })
    }
    // https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/multiimage-post-api
    const res = await socialPost("linkedin", LINKEDIN, "rest/posts", {
      author, commentary: littleText(content), visibility: "PUBLIC", lifecycleState: "PUBLISHED", isReshareDisabledByAuthor: false,
      distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
      content: { multiImage: { images } },
    }, auth, LINKEDIN_VERSIONED)
    return createdPost("linkedin", res, res.headers?.["x-restli-id"])
  }

  // One photo or video (and text only): https://learn.microsoft.com/en-us/linkedin/consumer/integrations/self-serve/share-on-linkedin
  let asset: string | null = null
  const file = files[0]
  const video = file?.kind === "video"
  if (file) {
    const reg = await socialPost("linkedin", LINKEDIN, "v2/assets?action=registerUpload", {
      registerUploadRequest: {
        recipes: [`urn:li:digitalmediaRecipe:feedshare-${video ? "video" : "image"}`], owner: author,
        serviceRelationships: [{ relationshipType: "OWNER", identifier: "urn:li:userGeneratedContent" }],
      },
    }, auth, RESTLI)
    const mechanism = reg.data?.value?.uploadMechanism?.["com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest"]
    asset = reg.data?.value?.asset ?? null
    if (!reg.ok || !mechanism?.uploadUrl || !asset) throw notSent("LinkedIn upload registration", reg.error)
    await upload("linkedin", "LinkedIn media upload", mechanism.uploadUrl, params, file.bytes, "binary", { ...(mechanism.headers ?? {}), "Content-Type": file.type }, "PUT")
    if (video) {
      // https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/vector-asset-api (recipe status)
      const state = await pollFor(params, async () => {
        const res = await callConnector<any>({ connector: "linkedin", baseUrl: LINKEDIN, path: `v2/assets/${encodeURIComponent(asset!.split(":").pop()!)}`, method: "GET", auth, headers: RESTLI })
        const s = res.data?.recipes?.[0]?.status
        return s === "AVAILABLE" || s === "CLIENT_ERROR" || s === "INCOMPLETE" ? (s as string) : null
      })
      if (!state) throw notReady("LinkedIn video processing", "LinkedIn had not finished processing it")
      if (state !== "AVAILABLE") throw notSent("LinkedIn video processing", `LinkedIn reported ${state}`)
    }
  }

  const res = await socialPost("linkedin", LINKEDIN, "v2/ugcPosts", {
    author,
    lifecycleState: "PUBLISHED",
    specificContent: {
      "com.linkedin.ugc.ShareContent": {
        shareCommentary: { text: content },
        shareMediaCategory: asset ? (video ? "VIDEO" : "IMAGE") : "NONE",
        ...(asset ? { media: [{ status: "READY", media: asset }] } : {}),
      },
    },
    visibility: { "com.linkedin.ugc.MemberNetworkVisibility": "PUBLIC" },
  }, auth, RESTLI)
  return createdPost("linkedin", res, res.data?.id ?? res.headers?.["x-restli-id"])
}

const X_API = "https://api.x.com"
/** https://docs.x.com/x-api/media/quickstart/media-upload-chunked (limits table) */
const X_MAX_BYTES = { image: 5 * 1024 * 1024, gif: 15 * 1024 * 1024, video: 200 * 1024 * 1024 }
const X_CHUNK = 4 * 1024 * 1024

/** One file → X media_id. Images: one upload; video and GIF: initialize / append / finalize / status. */
async function uploadToX(params: PublishParams, f: Media, what: string): Promise<string> {
  const auth = { style: "bearer" as const, token: params.accessToken }
  if (f.bytes.byteLength > X_MAX_BYTES[f.kind]) throw notSent(what, `the file is larger than the ${X_MAX_BYTES[f.kind] / 1024 / 1024} MB this connector can send to X`)
  const form = (fields: Record<string, string>, bytes: Buffer) => {
    const fd = new FormData()
    for (const [k, v] of Object.entries(fields)) fd.append(k, v)
    fd.append("media", new Blob([new Uint8Array(bytes)], { type: f.type }), "media")
    return fd
  }
  // A connection made before the upload scope was requested is refused by X here (403).
  if (f.kind === "image") {
    // https://docs.x.com/x-api/media/upload-media
    const res = await upload("twitter", what, `${X_API}/2/media/upload`, params, form({ media_category: "tweet_image" }, f.bytes), "multipart")
    if (!res.data?.data?.id) throw notSent(what, "X returned no media id")
    return String(res.data.data.id)
  }
  const init = await socialPost("twitter", X_API, "2/media/upload/initialize", { media_type: f.type, total_bytes: f.bytes.byteLength, media_category: f.kind === "gif" ? "tweet_gif" : "tweet_video" }, auth)
  const id = init.data?.data?.id
  if (!init.ok || !id) throw notSent(what, init.status === 403 ? `${X_RECONNECT} (${init.error})` : init.error)
  for (let at = 0, i = 0; at < f.bytes.byteLength; at += X_CHUNK, i++) {
    await upload("twitter", what, `${X_API}/2/media/upload/${id}/append`, params, form({ segment_index: String(i) }, f.bytes.subarray(at, at + X_CHUNK)), "multipart")
  }
  const done = await callConnector<any>({ connector: "twitter", baseUrl: X_API, path: `2/media/upload/${id}/finalize`, method: "POST", auth, timeoutMs: 60_000 })
  if (!done.ok) throw notSent(what, done.error)
  let info = done.data?.data?.processing_info
  if (info && info.state !== "succeeded") {
    const state = await pollFor(params, async () => {
      const res = await callConnector<any>({ connector: "twitter", baseUrl: X_API, path: "2/media/upload", query: { command: "STATUS", media_id: String(id) }, method: "GET", auth })
      info = res.data?.data?.processing_info
      return info?.state === "succeeded" || info?.state === "failed" ? (info.state as string) : null
    })
    if (!state) throw notReady(what, "X had not finished processing it")
    if (state !== "succeeded") throw notSent(what, `X could not process it (${info?.error?.message ?? "failed"})`)
  }
  return String(id)
}

const X_RECONNECT = "reconnect X to post media"
async function publishToTwitter(params: PublishParams): Promise<PublishResult> {
  // A grant recorded without the upload scope is refused before anything is fetched; text posts are unaffected.
  if (params.mediaUrls?.length && !xGrantCanUploadMedia(params.grantedScope)) throw new Error(`This X connection was made without permission to upload — ${X_RECONNECT}. Nothing was posted.`)
  const files: Media[] = []
  for (let i = 0; i < (params.mediaUrls?.length ?? 0); i++) files.push(await downloadMedia(params, i))
  if (files.length > 1 && files.some((f) => f.kind !== "image")) throw new Error("X takes several photos, or one video, or one animated GIF in a post — not a mix. Nothing was posted.")
  const ids: string[] = []
  for (const f of files) ids.push(await uploadToX(params, f, `X media ${ids.length + 1} of ${files.length}`))
  // https://docs.x.com/x-api/posts/create-post
  const res = await socialPost("twitter", X_API, "2/tweets", { text: composeText("twitter", params), ...(ids.length ? { media: { media_ids: ids } } : {}) },
    { style: "bearer", token: params.accessToken })
  return createdPost("twitter", res, res.data?.data?.id)
}

async function publishToTikTok(params: PublishParams): Promise<PublishResult> {
  if (!params.mediaUrls || params.mediaUrls.length === 0) {
    throw new Error("TikTok requires video media")
  }
  const auth = { style: "bearer" as const, token: params.accessToken }
  const call = (path: string, body: unknown) => socialPost("tiktok", "https://open.tiktokapis.com", path, body, auth, { "Content-Type": "application/json; charset=UTF-8" })
  // TikTok returns 200 with error.code on business errors — but code "ok" means SUCCESS.
  const refusal = (res: { ok: boolean; data: any; error: string | null }) => {
    const code = res.data?.error?.code
    return !res.ok || (code && code !== "ok") ? String(res.data?.error?.message || res.error || code || "TikTok API error") : null
  }
  // https://developers.tiktok.com/doc/content-posting-api-reference-query-creator-info — the post's audience must be one offered
  const creator = await call("v2/post/publish/creator_info/query/", {})
  const creatorRefusal = refusal(creator)
  if (creatorRefusal) throw notSent("TikTok creator check", creatorRefusal)
  if (!(creator.data?.data?.privacy_level_options ?? []).includes("PUBLIC_TO_EVERYONE")) throw new Error("TikTok does not allow a public post from this account or app right now, so it was not posted (posting it privately would not be the post you made).")

  // https://developers.tiktok.com/doc/content-posting-api-reference-direct-post — `title` is the whole caption (2,200 max)
  const init = await call("v2/post/publish/video/init/", {
    post_info: { title: composeText("tiktok", params), privacy_level: "PUBLIC_TO_EVERYONE", disable_duet: false, disable_comment: false, disable_stitch: false },
    source_info: { source: "PULL_FROM_URL", video_url: params.mediaUrls[0] },
  })
  const initRefusal = refusal(init)
  const publishId = init.data?.data?.publish_id
  if (initRefusal) return createdPost("tiktok", { ok: false, error: initRefusal }, null)
  if (!publishId) return createdPost("tiktok", { ok: true }, null)

  // The init only ACCEPTS the video. https://developers.tiktok.com/doc/content-posting-api-reference-get-video-status
  const final = await pollFor(params, async () => {
    const res = await call("v2/post/publish/status/fetch/", { publish_id: publishId })
    const s = res.data?.data?.status
    return s === "PUBLISH_COMPLETE" || s === "FAILED" ? (res.data.data as { status: string; fail_reason?: string; publicaly_available_post_id?: Array<string | number> }) : null
  })
  if (!final) return unknownOutcome("tiktok", `TikTok accepted the video (publish id ${publishId}) and did not confirm it was posted.`, String(publishId))
  if (final.status === "FAILED") return { success: false, platform: "tiktok", error: `TikTok did not post the video: ${final.fail_reason ?? "no reason given"}` }
  return { success: true, externalPostId: String(final.publicaly_available_post_id?.[0] ?? publishId), platform: "tiktok" }
}

async function publishToYouTube(params: PublishParams): Promise<PublishResult> {
  if (!params.mediaUrls || params.mediaUrls.length === 0) {
    throw new Error("YouTube requires video media")
  }
  // Explicit or nothing: an upload that does not say who may watch it does not happen (see PublishParams.privacyStatus).
  if (params.privacyStatus !== "public" && params.privacyStatus !== "unlisted" && params.privacyStatus !== "private") {
    throw new Error("YouTube upload requires an explicit privacyStatus (public | unlisted | private) — refusing to broadcast on a default")
  }

  // YouTube uses a resumable upload: the init call returns the upload URL in the Location response
  // HEADER, then video bytes are PUT to that URL. Now fully on the gateway — the init reads
  // res.headers.location, and the byte PUT uses the gateway's absolute-url override.
  const description = params.hashtags?.length
    ? `${params.content}\n\n${params.hashtags.map((h) => `#${h}`).join(" ")}`
    : params.content

  // Initialize upload — https://developers.google.com/youtube/v3/guides/using_resumable_upload_protocol
  const initResponse = await callConnector<{ error?: { message?: string } }>({
    connector: "youtube",
    baseUrl: "https://www.googleapis.com",
    path: "/upload/youtube/v3/videos",
    method: "POST",
    query: { uploadType: "resumable", part: "snippet,status" },
    auth: { style: "bearer", token: params.accessToken },
    headers: { "X-Upload-Content-Type": "video/*" },
    body: {
      snippet: {
        title: params.content.substring(0, 100),
        description,
        tags: params.hashtags || [],
        categoryId: "22", // People & Blogs
      },
      status: {
        // Explicit, resolved by the caller from the classification (see PublishParams.privacyStatus) — no default.
        privacyStatus: params.privacyStatus,
        selfDeclaredMadeForKids: false,
      },
    },
  })

  if (!initResponse.ok) {
    throw new Error(initResponse.error || "YouTube API error")
  }

  const uploadUrl = initResponse.headers["location"]
  if (!uploadUrl) throw new Error("YouTube did not return an upload URL")

  const source = await downloadMedia(params, 0)
  if (source.kind !== "video") throw new Error("YouTube requires video media")
  const videoBuffer = source.bytes

  needTime(params, "YouTube upload")
  // PUT the bytes to the vendor-provided resumable URL (absolute-url override).
  const uploadResponse = await callConnector<{ id?: string; status?: { uploadStatus?: string; privacyStatus?: string; rejectionReason?: string } }>({
    connector: "youtube", baseUrl: "", path: "", url: uploadUrl, method: "PUT",
    auth: { style: "none" },
    headers: { "Content-Type": "video/*", "Content-Length": String(videoBuffer.byteLength) },
    body: videoBuffer, bodyType: "binary",
    timeoutMs: Math.min(120_000, (params.deadline ?? Infinity) - Date.now()),
  })

  const stored = uploadResponse.data?.status
  const id = uploadResponse.data?.id
  if (uploadResponse.ok && id && (stored?.uploadStatus === "rejected" || stored?.uploadStatus === "failed")) return unknownOutcome("youtube", `YouTube took the upload and ${stored.uploadStatus} it (${stored.rejectionReason ?? "no reason given"}).`, id)
  // https://developers.google.com/youtube/v3/docs/videos/insert — unverified API projects are forced to private
  if (uploadResponse.ok && id && stored?.privacyStatus && stored.privacyStatus !== params.privacyStatus) return unknownOutcome("youtube", `YouTube stored the video as ${stored.privacyStatus}, not ${params.privacyStatus}.`, id)
  return createdPost("youtube", uploadResponse, id)
}

async function publishToPinterest(params: PublishParams): Promise<PublishResult> {
  if (!params.mediaUrls || params.mediaUrls.length === 0) {
    throw new Error("Pinterest requires media")
  }

  // Pinterest Pins API — https://developers.pinterest.com/docs/api/v5/pins-create/
  const res = await socialPost("pinterest", "https://api.pinterest.com", "v5/pins", {
    board_id: params.accountId, // Pinterest uses board_id for posting
    media_source: { source_type: "image_url", url: params.mediaUrls[0] },
    description: composeText("pinterest", params),
    // The title is optional: a caption too long for it is not cut into one.
    ...(params.content.length <= 100 ? { title: params.content } : {}),
  }, { style: "bearer", token: params.accessToken })
  return createdPost("pinterest", res, res.data?.id)
}

async function publishToGoogleBusiness(params: PublishParams): Promise<PublishResult> {
  // accountId stored as "accounts/{id}/locations/{id}" after OAuth
  const locationName = params.accountId
  const auth = { style: "bearer" as const, token: params.accessToken }

  // https://developers.google.com/my-business/reference/rest/v4/accounts.locations.localPosts — no button the user did not ask for
  const body: Record<string, any> = { languageCode: "en-US", topicType: "STANDARD", summary: composeText("google_business", params) }
  if (params.mediaUrls?.length) body.media = [{ mediaFormat: "PHOTO", sourceUrl: params.mediaUrls[0] }]

  const res = await socialPost("google_business", "https://mybusiness.googleapis.com", `v4/${locationName}/localPosts`, body, auth)
  // data.name = "accounts/123/locations/456/localPosts/789"
  const created = createdPost("google_business", res, res.data?.name)
  if (!created.success) return created
  let state: string | undefined = res.data?.state
  if (state === "PROCESSING") {
    state = (await pollFor(params, async () => {
      const got = await callConnector<any>({ connector: "google_business", baseUrl: "https://mybusiness.googleapis.com", path: `v4/${created.externalPostId}`, method: "GET", auth })
      return got.data?.state && got.data.state !== "PROCESSING" ? (got.data.state as string) : null
    })) ?? "PROCESSING"
  }
  if (state === "REJECTED") return { success: false, platform: "google_business", error: "Google rejected this post under its content policy, so it is not showing." }
  if (state === "PROCESSING") return unknownOutcome("google_business", "Google was still reviewing the post.", created.externalPostId)
  return created
}

/**
 * Validate platform-specific content requirements
 */
/**
 * WHAT ONE POST MAY CARRY — the one table. photos / videos = how many; mix = both together. A post over a cap is refused before
 * any upload; nothing is split (no brief allows it).
 *   facebook  https://developers.facebook.com/docs/pages-api/posts/ · /docs/graph-api/reference/page/photos/ — no cap stated
 *   instagram INSTAGRAM_CAROUSEL_MAX, lib/video/media-variant-contract.ts (20, cited there)
 *   linkedin  https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/multiimage-post-api — 2..20 images
 *   twitter   https://docs.x.com/x-api/posts/create-post — up to 4 photos, OR 1 GIF, OR 1 video (read 2026-12-30)
 *   tiktok    https://developers.tiktok.com/doc/content-posting-api-reference-direct-post — one video
 *   youtube   https://developers.google.com/youtube/v3/docs/videos/insert — one video
 *   pinterest https://developers.pinterest.com/docs/api/v5/pins-create/ — one image here (description 800, title 100)
 *   google    https://developers.google.com/my-business/reference/rest/v4/accounts.locations.localPosts — one photo here
 */
const PLATFORM_LIMITS: Record<string, { maxLength: number; requiresMedia: boolean; photos: number; videos: number; mix?: boolean }> = {
  facebook: { maxLength: 63206, requiresMedia: false, photos: Infinity, videos: 1 },
  instagram: { maxLength: 2200, requiresMedia: true, photos: INSTAGRAM_CAROUSEL_MAX, videos: INSTAGRAM_CAROUSEL_MAX, mix: true },
  linkedin: { maxLength: 3000, requiresMedia: false, photos: 20, videos: 1 },
  twitter: { maxLength: 280, requiresMedia: false, photos: 4, videos: 1 },
  tiktok: { maxLength: 2200, requiresMedia: true, photos: 0, videos: 1 },
  youtube: { maxLength: 5000, requiresMedia: true, photos: 0, videos: 1 },
  pinterest: { maxLength: 800, requiresMedia: true, photos: 1, videos: 0 },
  google_business: { maxLength: 1500, requiresMedia: false, photos: 1, videos: 0 },
}

// Module-private since 2026-09-08 — no importer outside this file; outside mentions are prose (category B tranche 2).
/** `text` is the composed post (composeText). Without `kinds` only length and count are judged. */
function validateContentForPlatform(
  platform: string,
  text: string,
  mediaUrls?: string[],
  /** Absent on a count-only check. */
  kinds?: MediaKind[]
): { valid: boolean; error?: string } {
  const key = platform.toLowerCase()
  const req = PLATFORM_LIMITS[key]
  if (!req) {
    return { valid: false, error: `Unknown platform: ${platform}` }
  }

  // X counts every link as 23 characters: https://docs.x.com/fundamentals/counting-characters
  const length = key === "twitter" ? text.replace(/https?:\/\/\S+/g, "x".repeat(23)).length : text.length
  if (length > req.maxLength) {
    return {
      valid: false,
      error: `Content exceeds ${platform} limit of ${req.maxLength} characters (${length} with hashtags and disclosures) — it was not shortened or sent`,
    }
  }

  const media = mediaUrls ?? []
  if (req.requiresMedia && media.length === 0) {
    return { valid: false, error: `${platform} requires media` }
  }
  const most = Math.max(req.photos, req.videos)
  const overCap = () => ({ valid: false, error: `${platform} cannot carry ${media.length} media files in one post (at most ${req.photos} photos or ${req.videos} video) — not sent, rather than posting only some` })
  if (media.length > most) return overCap()
  if (!kinds) return { valid: true }
  const videos = kinds.filter((k) => k === "video").length
  const photos = media.length - videos
  if (videos > 0 && req.videos === 0) return { valid: false, error: `${platform} posts here cannot carry video — not sent` }
  if (photos > 0 && req.photos === 0) return { valid: false, error: `${platform} posts here cannot carry photos — not sent` }
  if (photos > req.photos || videos > req.videos) return overCap()
  if (!req.mix && videos > 0 && photos > 0) return { valid: false, error: `${platform} cannot mix photos and video in one post — not sent, rather than posting only some` }

  return { valid: true }
}
