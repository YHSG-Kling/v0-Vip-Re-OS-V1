// lib/social/publisher.ts
// Platform publishing library for Layer 9.2 Social Media Automation
// Supports: facebook, instagram, linkedin, twitter, tiktok, youtube, pinterest
//
// All social API egress routes through the single connector-gateway (the /ecc:api-connector-builder
// "one egress path" rule). YouTube is the lone exception: its resumable upload needs the init
// response's Location header + a binary PUT to that returned URL, neither of which the gateway
// (parsed body, no header access) can express — so it stays on raw fetch, documented inline.

import { callConnector, type GatewayAuth } from "@/lib/agentic-os/connector-gateway"
import { graphPost } from "@/lib/providers/meta/client"
import { withActionLedger, isTimeoutLike, type ActionReasonCode, type LedgerClient } from "@/lib/kernel/action-ledger"

/** One social POST through the gateway. Returns the gateway result; callers map the provider shape. */
function socialPost(connector: string, baseUrl: string, path: string, body: unknown, auth: GatewayAuth, headers?: Record<string, string>) {
  return callConnector<any>({ connector, baseUrl, path, method: "POST", auth, body, headers })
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
}

export interface PublishResult {
  success: boolean
  externalPostId?: string
  error?: string
  platform: string
}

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
  if (!ledger?.brokerageId) return publishToSocialPlatformUnledgered(platform, params)
  // WAVE 155 (lane 155J — carries lane 155D Outside-lane 5): a tenant post whose media is a studio asset publishes only while
  // that asset's approval still holds (approval-authority.ts marketingApprovalReopened — edited, regenerated or rejected
  // since it was approved refuses). Checked BEFORE the ledger claim, so a refusal posts nothing and claims nothing; a refused
  // read refuses (fail closed). The platform's own posts (no tenant) carry no tenant asset and are unaffected.
  if (params.mediaUrls?.length) {
    // A demo tenant's media is fictional: refused here, before any claim (an unreadable flag refuses too).
    const [{ isDemoTenant }, { DEMO_PUBLISH_REFUSAL }, svcMod] = await Promise.all([import("@/lib/platform/demo-tenant"), import("@/lib/video/reel-brand"), import("@/lib/supabase/service")])
    try {
      if (await isDemoTenant(svcMod.createServiceClient() as any, ledger.brokerageId)) return { success: false, platform, error: DEMO_PUBLISH_REFUSAL }
    } catch (e) {
      return { success: false, platform, error: `Not published — ${(e as Error).message}` }
    }
    const [{ refuseReopenedMarketingAssets }, { createServiceClient }] = await Promise.all([import("@/lib/kernel/approval-authority"), import("@/lib/supabase/service")])
    const media = await refuseReopenedMarketingAssets(createServiceClient() as any, ledger.brokerageId, params.mediaUrls)
    if (!media.ok) return { success: false, platform, error: `Not published — ${media.reason}` }
  }
  return ledgerSocialPublish(platform, params, ledger as SocialPublishLedger & { brokerageId: string }, () => publishToSocialPlatformUnledgered(platform, params))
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
    settle: (r) => r.success
      ? { status: "executed", outcome: "published", provider: platform, providerRef: r.externalPostId ?? null, costUsd: 0 }
      : { status: isTimeoutLike(r.error) ? "unknown" : "failed", outcome: "publish_failed", provider: platform, error: r.error ?? null },
    replay: (claim) => claim.kind === "replay"
      ? { success: true, externalPostId: claim.entry.provider_ref ?? undefined, platform }
      : { success: false, platform, error: claim.kind === "refused" ? claim.error : `publish ${claim.kind === "unknown" ? "outcome unknown — not re-posted; reconcile it first" : "already in flight"}` },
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
    const preflight = validateContentForPlatform(platform, params.content, params.mediaUrls)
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
      error: error.message || `Failed to publish to ${platform}`,
      platform,
    }
  }
}

// Facebook + Instagram route through the official `facebook-nodejs-business-sdk`
// adapter (lib/providers/meta/client.ts, wave 71A) instead of socialPost/the
// connector gateway.

async function publishToFacebook(params: PublishParams): Promise<PublishResult> {
  const hasMedia = params.mediaUrls && params.mediaUrls.length > 0
  const content = params.hashtags?.length
    ? `${params.content}\n\n${params.hashtags.map((h) => `#${h}`).join(" ")}`
    : params.content

  if (hasMedia) {
    // Photo/video post.
    const res = await graphPost<any>(params.accessToken, [params.accountId, "photos"], { url: params.mediaUrls![0], caption: content })
    if (!res.ok) throw new Error(res.error || "Facebook API error")
    return { success: true, externalPostId: res.data?.id, platform: "facebook" }
  } else {
    // Text post
    const res = await graphPost<any>(params.accessToken, [params.accountId, "feed"], { message: content })
    if (!res.ok) throw new Error(res.error || "Facebook API error")
    return { success: true, externalPostId: res.data?.id, platform: "facebook" }
  }
}

async function publishToInstagram(params: PublishParams): Promise<PublishResult> {
  if (!params.mediaUrls || params.mediaUrls.length === 0) {
    throw new Error("Instagram requires media")
  }

  const caption = params.hashtags?.length
    ? `${params.content}\n\n${params.hashtags.map((h) => `#${h}`).join(" ")}`
    : params.content

  // Step 1: Create media container
  const containerRes = await graphPost<any>(params.accessToken, [params.accountId, "media"], { image_url: params.mediaUrls[0], caption })
  if (!containerRes.ok) throw new Error(containerRes.error || "Instagram container error")

  // Step 2: Publish container
  const publishRes = await graphPost<any>(params.accessToken, [params.accountId, "media_publish"], { creation_id: containerRes.data?.id })
  if (!publishRes.ok) throw new Error(publishRes.error || "Instagram publish error")
  return { success: true, externalPostId: publishRes.data?.id, platform: "instagram" }
}

async function publishToLinkedIn(params: PublishParams): Promise<PublishResult> {
  const hasMedia = params.mediaUrls && params.mediaUrls.length > 0
  const content = params.hashtags?.length
    ? `${params.content}\n\n${params.hashtags.map((h) => `#${h}`).join(" ")}`
    : params.content

  const shareData: any = {
    author: `urn:li:person:${params.accountId}`,
    lifecycleState: "PUBLISHED",
    specificContent: {
      "com.linkedin.ugc.ShareContent": {
        shareCommentary: { text: content },
        shareMediaCategory: hasMedia ? "IMAGE" : "NONE",
      },
    },
    visibility: {
      "com.linkedin.ugc.MemberNetworkVisibility": "PUBLIC",
    },
  }

  if (hasMedia) {
    shareData.specificContent["com.linkedin.ugc.ShareContent"].media = [
      { status: "READY", media: params.mediaUrls![0] },
    ]
  }

  const res = await socialPost("linkedin", "https://api.linkedin.com", "v2/ugcPosts", shareData,
    { style: "bearer", token: params.accessToken },
    { "X-Restli-Protocol-Version": "2.0.0" })
  if (!res.ok) throw new Error(res.error || "LinkedIn API error")
  return { success: true, externalPostId: res.data?.id, platform: "linkedin" }
}

async function publishToTwitter(params: PublishParams): Promise<PublishResult> {
  const content = params.hashtags?.length
    ? `${params.content} ${params.hashtags.map((h) => `#${h}`).join(" ")}`
    : params.content

  // Truncate to 280 chars for Twitter
  const tweetText = content.length > 280 ? content.substring(0, 277) + "..." : content

  // WAVE 160 (Batch 0, truth before features): a post that carries photos or video is REFUSED here, before any byte leaves.
  // X attaches media only by media_id, obtained from its separate media upload, which this connector does not perform. This
  // used to send the text alone and return success, so a listing post went out without its photos and the record said it
  // was published as written. A post without media is unchanged.
  if (params.mediaUrls?.length) {
    throw new Error("X (Twitter) media upload is not connected, so this post was not sent: it has photos or video, and sending its text alone would publish a different post. Remove the media to post text only, or publish it on another channel.")
  }

  const tweetData: { text: string } = { text: tweetText }

  const res = await socialPost("twitter", "https://api.twitter.com", "2/tweets", tweetData,
    { style: "bearer", token: params.accessToken })
  if (!res.ok) throw new Error(res.error || "Twitter API error")
  return { success: true, externalPostId: res.data?.data?.id, platform: "twitter" }
}

async function publishToTikTok(params: PublishParams): Promise<PublishResult> {
  if (!params.mediaUrls || params.mediaUrls.length === 0) {
    throw new Error("TikTok requires video media")
  }

  // TikTok requires video content
  // This uses the TikTok Content Posting API
  const res = await socialPost("tiktok", "https://open.tiktokapis.com", "v2/post/publish/video/init/", {
    post_info: {
      title: params.content.substring(0, 150),
      privacy_level: "PUBLIC_TO_EVERYONE",
      disable_duet: false,
      disable_comment: false,
      disable_stitch: false,
    },
    source_info: { source: "PULL_FROM_URL", video_url: params.mediaUrls[0] },
  }, { style: "bearer", token: params.accessToken })
  // TikTok returns 200 with error.code on business errors — but code "ok" means SUCCESS, so only
  // treat a non-"ok" code as a failure.
  const tkCode = res.data?.error?.code
  if (!res.ok || (tkCode && tkCode !== "ok")) throw new Error(res.data?.error?.message || res.error || "TikTok API error")
  return { success: true, externalPostId: res.data?.data?.publish_id, platform: "tiktok" }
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

  // Initialize upload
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

  // Fetch the source video bytes through the gateway (absolute-url download).
  const videoResponse = await callConnector<Buffer>({
    connector: "asset-download", baseUrl: "", path: "", url: params.mediaUrls![0],
    method: "GET", auth: { style: "none" }, responseType: "arraybuffer", timeoutMs: 60_000,
  })
  if (!videoResponse.ok || !videoResponse.data) throw new Error("Could not fetch video for YouTube upload")
  const videoBuffer = videoResponse.data

  // PUT the bytes to the vendor-provided resumable URL (absolute-url override).
  const uploadResponse = await callConnector<{ id?: string }>({
    connector: "youtube", baseUrl: "", path: "", url: uploadUrl, method: "PUT",
    auth: { style: "none" },
    headers: { "Content-Type": "video/*", "Content-Length": String(videoBuffer.byteLength) },
    body: videoBuffer, bodyType: "binary",
    timeoutMs: 120_000,
  })

  if (!uploadResponse.ok) {
    throw new Error(uploadResponse.error || "YouTube upload failed")
  }

  return { success: true, externalPostId: uploadResponse.data?.id, platform: "youtube" }
}

async function publishToPinterest(params: PublishParams): Promise<PublishResult> {
  if (!params.mediaUrls || params.mediaUrls.length === 0) {
    throw new Error("Pinterest requires media")
  }

  const description = params.hashtags?.length
    ? `${params.content} ${params.hashtags.map((h) => `#${h}`).join(" ")}`
    : params.content

  // Pinterest Pins API
  const res = await socialPost("pinterest", "https://api.pinterest.com", "v5/pins", {
    board_id: params.accountId, // Pinterest uses board_id for posting
    media_source: { source_type: "image_url", url: params.mediaUrls[0] },
    description,
    title: params.content.substring(0, 100),
  }, { style: "bearer", token: params.accessToken })
  if (!res.ok) throw new Error(res.error || "Pinterest API error")
  return { success: true, externalPostId: res.data?.id, platform: "pinterest" }
}

async function publishToGoogleBusiness(params: PublishParams): Promise<PublishResult> {
  // accountId stored as "accounts/{id}/locations/{id}" after OAuth
  const locationName = params.accountId

  const body: Record<string, any> = {
    languageCode: "en-US",
    summary: params.content.substring(0, 1500), // GMB max 1500 chars
    callToAction: { actionType: "LEARN_MORE" },
  }

  if (params.mediaUrls && params.mediaUrls.length > 0) {
    body.media = [{ mediaFormat: "PHOTO", sourceUrl: params.mediaUrls[0] }]
  }

  const res = await socialPost("google_business", "https://mybusiness.googleapis.com", `v4/${locationName}/localPosts`,
    body, { style: "bearer", token: params.accessToken })
  if (!res.ok) throw new Error(res.error || "Google Business API error")
  // data.name = "accounts/123/locations/456/localPosts/789"
  return { success: true, externalPostId: res.data?.name, platform: "google_business" }
}

/**
 * Validate platform-specific content requirements
 */
// Module-private since 2026-09-08 — no importer outside this file; outside mentions are prose (category B tranche 2).
function validateContentForPlatform(
  platform: string,
  content: string,
  mediaUrls?: string[]
): { valid: boolean; error?: string } {
  const platformRequirements: Record<
    string,
    { maxLength: number; requiresMedia: boolean; mediaTypes?: string[] }
  > = {
    facebook: { maxLength: 63206, requiresMedia: false },
    instagram: { maxLength: 2200, requiresMedia: true, mediaTypes: ["image", "video"] },
    linkedin: { maxLength: 3000, requiresMedia: false },
    twitter: { maxLength: 280, requiresMedia: false },
    tiktok: { maxLength: 2200, requiresMedia: true, mediaTypes: ["video"] },
    youtube: { maxLength: 5000, requiresMedia: true, mediaTypes: ["video"] },
    pinterest: { maxLength: 500, requiresMedia: true, mediaTypes: ["image"] },
    google_business: { maxLength: 1500, requiresMedia: false },
  }

  const req = platformRequirements[platform.toLowerCase()]
  if (!req) {
    return { valid: false, error: `Unknown platform: ${platform}` }
  }

  if (content.length > req.maxLength) {
    return {
      valid: false,
      error: `Content exceeds ${platform} limit of ${req.maxLength} characters`,
    }
  }

  if (req.requiresMedia && (!mediaUrls || mediaUrls.length === 0)) {
    return { valid: false, error: `${platform} requires media` }
  }

  return { valid: true }
}
