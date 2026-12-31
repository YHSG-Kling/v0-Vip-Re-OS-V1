/**
 * lib/video/media-variant-contract.ts — WHICH PLATFORM MAY CARRY THIS MEDIA, AND HOW (wave 155, lane 155G — owner R6 / R9;
 * directive 155G G1). PURE: no I/O, no server-only, so scripts/artifact-production-guard.ts proves it under plain tsx.
 *
 * MEASURED AT BASE d2d6468c:
 *   · lib/repurpose/distribute.ts drafted a post with `media_urls: [project.video_url]` for EVERY connected platform the
 *     repurpose intent named — a horizontal render went to TikTok, a video went to Instagram (whose publisher in this repo
 *     posts an IMAGE container: publishToInstagram → `image_url`), and a connected account's granted permission was never read.
 *   · the publish cron (app/api/cron/publish-social-posts) handed any media URL to any platform; the publisher's pre-flight
 *     (lib/social/publisher.ts validateContentForPlatform) checks only that SOME media is attached — never its KIND — so an
 *     image on TikTok, or a video on Pinterest, reached the provider and failed there (or worse, posted a still as "the video").
 *
 * THE CONTRACT (every fact below is read from the repo, never invented):
 *   · ROUTE — how a VIDEO artifact reaches each platform HERE: TikTok and YouTube have real video publishers (PULL_FROM_URL /
 *     resumable upload) → `api_publish`; Instagram's and Pinterest's publishers post images only → a video is an APPROVED
 *     EXPORT / HANDOFF (a person posts the approved file), never "published" by API. Text platforms are not video routes —
 *     the approved text master already covers them.
 *   · PERMISSION — the scope each route needs is the scope this repo's own connect flow requests (lib/social/oauth-config.ts
 *     SOCIAL_OAUTH_CONFIGS; the guard proves each named scope is in that list). `social_media_accounts.scope` holding the
 *     scope → `granted`; holding a scope list WITHOUT it → REFUSED; NULL → `unverified` (the tenant connect callback does
 *     not store the granted scope yet — Outside-lane request in the lane notes), drafted for a person's approval and labeled,
 *     and the provider remains the final verifier. Not connected / inactive → REFUSED.
 *   · MEDIA — the variant's aspect is the output format's own aspectRatio (lib/repurpose/types.ts OUTPUT_FORMAT_CONFIG; a
 *     vertical feed also takes the square cut, the Director's own rule); a landscape render on a vertical feed is refused (no
 *     crop is invented); an unknown aspect is refused (missing media metadata);
 *     a duration above the format's maxDuration is refused, an unknown duration is labeled, not guessed.
 *   · A SCRIPT OR A FAILED RENDER IS NOT A VIDEO — `playable: false` refuses every route. No dummy thumbnail is ever produced.
 */
import { OUTPUT_FORMAT_CONFIG, type OutputFormat } from "@/lib/repurpose/types"
import type { SocialOAuthProvider } from "@/lib/social/oauth-config"
import { AD_PLACEMENTS, AD_PLACEMENT_IDS, STUDIO_AI_PRESENTER_DISCLOSURE, geometryFor, type AdPlacementId } from "@/lib/remotion/composition-geometry"
import { compositionBookends, durationMetadata } from "./duration-model"
import { safeInsets, type SafeInsets } from "./body-visual-model"
import { VIDEO_AD_HOOK_WINDOW_SECONDS, onScreenCopyFromScript, spokenSentences, assessScriptStructure } from "./script-structure"
import { computeAssemblyTimeline } from "./assembly-timeline"
import { buildCaptionPlan, type CaptionCue } from "./caption-plan"

export type MediaKind = "video" | "image" | "unknown"

const VIDEO_EXT = /\.(mp4|m4v|mov|webm|mkv)$/i
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|avif|heic)$/i

/** PURE. What a hosted media URL IS, from its path (query / fragment ignored). Unknown is never upgraded to a guess. */
export function classifyMediaUrl(url: string | null | undefined): MediaKind {
  const raw = String(url ?? "").trim()
  if (!raw) return "unknown"
  let path = raw
  try { path = new URL(raw).pathname } catch { path = raw.split(/[?#]/)[0] }
  if (VIDEO_EXT.test(path)) return "video"
  if (IMAGE_EXT.test(path)) return "image"
  return "unknown"
}

export type VideoVariantRoute = "api_publish" | "export_handoff"

interface VideoRouteSpec {
  route: VideoVariantRoute
  /** The repurpose output format the variant is cut to (its aspectRatio / maxDuration are the variant's spec). */
  format: OutputFormat
  /** The connect flow that grants the permission (lib/social/oauth-config.ts key). */
  oauthProvider: SocialOAuthProvider
  /** The scope an API publish needs — one of SOCIAL_OAUTH_CONFIGS[oauthProvider].scopes (proven by the guard). */
  requiredScope: string
  why: string
}

/** HOW A VIDEO ARTIFACT REACHES EACH PLATFORM in this repo. A platform absent here has no video route (text or image-only). */
export const VIDEO_VARIANT_ROUTES: Readonly<Record<string, VideoRouteSpec>> = Object.freeze({
  tiktok: { route: "api_publish", format: "tiktok", oauthProvider: "tiktok", requiredScope: "video.publish", why: "publishToTikTok pulls the approved video from its hosted URL (PULL_FROM_URL)" },
  youtube: { route: "api_publish", format: "youtube_shorts", oauthProvider: "youtube", requiredScope: "https://www.googleapis.com/auth/youtube.upload", why: "publishToYouTube uploads the approved file (resumable upload) with an explicit privacy" },
  instagram: { route: "export_handoff", format: "instagram_reels", oauthProvider: "meta", requiredScope: "instagram_content_publish", why: "repurposed drafts hand the approved video to a person to post; a video a person puts on an Instagram post publishes as a reel (lib/social/publisher.ts publishToInstagram)" },
})

/** Platforms whose publisher here takes ONLY one media kind (lib/social/publisher.ts: TikTok / YouTube pull a video; Pinterest
 *  posts an image URL). A post of the wrong kind — or of no media at all — is refused before any provider call. Instagram left
 *  this table in wave 160 (lane PUB): its publisher posts photos, reels and carousels. */
const API_MEDIA_KIND: Readonly<Record<string, Exclude<MediaKind, "unknown">>> = Object.freeze({ tiktok: "video", youtube: "video", pinterest: "image" })

export interface ConnectedAccountFacts {
  isActive: boolean
  /** social_media_accounts.scope — the granted scope list as stored (space- or comma-separated); null = not recorded. */
  scope: string | null
}

export interface RenderedMediaFacts {
  kind: MediaKind
  /** The canonical resolver said READY (lib/video/playable-video.ts resolvePlayableVideo) — a script / failed render is false. */
  playable: boolean
  /** "9:16" / "1:1" / "16:9" (ai_video_projects.format), null = unknown. */
  aspect: string | null
  durationSeconds: number | null
}

export type PlatformVariantVerdict =
  | { ok: true; platform: string; route: VideoVariantRoute; format: OutputFormat; permission: "granted" | "unverified" | "not_needed"; notes: string[]; why: string }
  | { ok: false; platform: string; reason: string }

/** The aspects a format accepts. A vertical-feed format (9:16) also takes the square cut — the Director's own rule
 *  (lib/video/video-director.ts aspectForChannel: "Vertical feeds (TikTok/IG/Shorts) want 9:16 or 1:1"); a landscape cut is not
 *  platform-appropriate there. Any other format takes exactly its own aspect. */
function acceptedAspects(spec: string): string[] {
  return spec === "9:16" ? ["9:16", "1:1"] : [spec]
}

function scopeList(scope: string | null): string[] | null {
  if (scope == null || !String(scope).trim()) return null
  return String(scope).split(/[\s,]+/).map((s) => s.trim()).filter(Boolean)
}

/** PURE. May THIS rendered video be carried on THIS platform for THIS tenant's connected account — and by which route? */
export function decidePlatformVariant(i: { platform: string; account: ConnectedAccountFacts | null; media: RenderedMediaFacts }): PlatformVariantVerdict {
  const platform = String(i.platform ?? "").toLowerCase()
  const spec = VIDEO_VARIANT_ROUTES[platform]
  if (!spec) return { ok: false, platform, reason: API_MEDIA_KIND[platform] === "image" ? `${platform}'s publisher here posts images only — a still is not the video, and no thumbnail is passed off as one` : `${platform} has no video route here — the approved text master covers it` }
  if (!i.account) return { ok: false, platform, reason: `no ${platform} account is connected for this sender` }
  if (!i.account.isActive) return { ok: false, platform, reason: `the ${platform} connection is inactive` }
  if (!i.media.playable) return { ok: false, platform, reason: "no playable render — a script or a failed render is not a video" }
  if (i.media.kind !== "video") return { ok: false, platform, reason: `the media is ${i.media.kind === "image" ? "an image" : "of unknown kind"}, not a video` }
  const cfg = OUTPUT_FORMAT_CONFIG[spec.format]
  const notes: string[] = []
  if (cfg.aspectRatio && /^\d+:\d+$/.test(cfg.aspectRatio)) {
    const accepts = acceptedAspects(cfg.aspectRatio)
    if (!i.media.aspect) return { ok: false, platform, reason: `the render's aspect is not recorded — ${cfg.displayName} takes ${accepts.join(" or ")} (missing media metadata)` }
    if (!accepts.includes(i.media.aspect)) return { ok: false, platform, reason: `${cfg.displayName} takes ${accepts.join(" or ")}; this render is ${i.media.aspect} — no crop is invented` }
    if (i.media.aspect !== cfg.aspectRatio) notes.push(`a ${i.media.aspect} cut on ${cfg.displayName} (prefers ${cfg.aspectRatio}) — posted as rendered`)
  }
  if (cfg.maxDuration != null) {
    if (i.media.durationSeconds == null) notes.push(`duration not recorded — ${cfg.displayName}'s ${cfg.maxDuration}s limit is checked by the provider`)
    else if (i.media.durationSeconds > cfg.maxDuration) return { ok: false, platform, reason: `${Math.round(i.media.durationSeconds)}s is over ${cfg.displayName}'s ${cfg.maxDuration}s limit` }
  }
  if (spec.route === "export_handoff") return { ok: true, platform, route: spec.route, format: spec.format, permission: "not_needed", notes, why: spec.why }
  const scopes = scopeList(i.account.scope)
  if (scopes == null) return { ok: true, platform, route: spec.route, format: spec.format, permission: "unverified", notes: [...notes, `the granted ${platform} permission is not recorded — drafted for approval; the provider is the final check`], why: spec.why }
  if (!scopes.includes(spec.requiredScope)) return { ok: false, platform, reason: `the ${platform} connection was granted without ${spec.requiredScope} — reconnect to publish video` }
  return { ok: true, platform, route: spec.route, format: spec.format, permission: "granted", notes, why: spec.why }
}

/**
 * PURE. THE EGRESS CHECK the publish cron runs before any provider call: a media platform never receives a text-only post
 * (a text post is never presented as a video or a pin), nor media of the kind its publisher here cannot carry. A URL of
 * unknown kind passes to the provider (it is the final verifier); a URL that is KNOWN to be the wrong kind does not.
 */
export function mediaEgressVerdict(platform: string, mediaUrls: readonly string[] | null | undefined): { ok: true } | { ok: false; reason: string } {
  const p = String(platform ?? "").toLowerCase()
  const urls = (mediaUrls ?? []).filter((u) => String(u ?? "").trim())
  if (p === "instagram" && !urls.length) return { ok: false, reason: "instagram needs a photo or a video — a text post is never presented as a photo post" }
  const want = API_MEDIA_KIND[p]
  if (!want) return { ok: true }
  if (!urls.length) return { ok: false, reason: `${p} needs ${want === "video" ? "a rendered video" : "an image"} — a text post is never presented as ${want === "video" ? "a video" : "a pin / photo post"}` }
  const wrong = urls.find((u) => { const k = classifyMediaUrl(u); return k !== "unknown" && k !== want })
  if (wrong) return { ok: false, reason: `${p}'s publisher here carries ${want === "video" ? "video" : "images"}, and this post carries ${want === "video" ? "an image" : "a video"}` }
  return { ok: true }
}

// ─────────────────────────────────────────────────────────────────────────────
// § ONE MASTER → THE PLACEMENT SET (wave 159, lane ZV)
// ─────────────────────────────────────────────────────────────────────────────
//
// A video post or ad is produced ONCE (one composition, one set of props — the
// master) and exported to every placement in AD_PLACEMENTS (9:16, 4:5, 1:1,
// 16:9). Each export is the same composition re-framed by durationMetadata
// (lib/video/duration-model.ts), so captions, the call to action and the
// disclosure are laid out by the composition's own safe-area rule
// (body-visual-model.ts safeInsets — the ONE safe-zone survivor) for that
// frame, never cropped out of a square.
//
// What this plan REFUSES (each is a hard reason, in words): a composition that
// is not registered; an ad with no brokerage identification or no Equal Housing
// Opportunity line; a master with no burned-in captions (most feed video plays
// muted); a brand-only intro or a brand end card longer than
// VIDEO_AD_BRAND_BOOKEND_MAX_SECONDS. Each placement gets its own thumbnail,
// taken inside the hook beat of THAT frame.

/** A brand-only intro or a brand end card runs this long at most. */
export const VIDEO_AD_BRAND_BOOKEND_MAX_SECONDS = 2

/**
 * Compositions whose cover renders `props.hook` as its headline — with a hook,
 * the cover IS the hook beat and carries no brand-only intro. Proven against the
 * composition source by scripts/wave159-zv-guard.ts (a listed composition that
 * stops reading `hook` turns the guard red).
 */
export const HOOK_COVER_COMPOSITIONS: readonly string[] = ["TestimonialReel", "MarketUpdateReel", "NeighborhoodSpotlightReel", "AgentTalkingHeadReel"]

export interface VideoAdMaster {
  compositionId: string
  /** The ONE set of props every placement renders. */
  inputProps: Record<string, unknown>
  brand: { brokerageName?: string | null; licenseLine?: string | null; showEhoMark?: boolean | null }
}

export interface PlacementRenderJob {
  placement: AdPlacementId
  ratio: string
  width: number
  height: number
  surfaces: string
  compositionId: string
  /** The master's props plus `placement` — what the render is handed. */
  inputProps: Record<string, unknown>
  /** One still per placement, inside the hook beat. */
  thumbnail: { frame: number; seconds: number }
  /** The frame's UI-safe insets — captions, the call to action and the disclosure sit inside them. */
  safe: SafeInsets
}

export interface PlacementSetPlan {
  ok: boolean
  jobs: PlacementRenderJob[]
  refused: string[]
  notes: string[]
  brandIntroSeconds: number
  brandOutroSeconds: number
  captions: "word_cues" | "script_estimate" | "none"
}

/** PURE. Plan the four placement renders of one master, or say in words why it may not be exported. */
export function planPlacementSet(master: VideoAdMaster): PlacementSetPlan {
  const refused: string[] = []
  const notes: string[] = []
  const geo = geometryFor(master.compositionId)
  const props = master.inputProps ?? {}
  if (!geo) refused.push(`"${master.compositionId}" is not a registered composition — nothing renders it`)
  const fps = geo?.fps ?? 30

  // BROKERAGE IDENTIFICATION + REQUIRED DISCLOSURE on every ad, in every frame.
  if (!String(master.brand?.brokerageName ?? "").trim()) refused.push("every ad identifies the brokerage — the brand carries no brokerage name")
  if (master.brand?.showEhoMark === false) refused.push("every housing ad carries the Equal Housing Opportunity line — it is switched off for this master")
  if (!String(master.brand?.licenseLine ?? "").trim()) notes.push("no license line on the brand — many states require it on advertising; add it in brand settings")

  // BURNED-IN CAPTIONS.
  const cues = Array.isArray(props.captionsCues) ? (props.captionsCues as unknown[]) : []
  const script = typeof props.captionScript === "string" ? props.captionScript.trim() : ""
  const captions: PlacementSetPlan["captions"] = cues.length > 0 ? "word_cues" : script ? "script_estimate" : "none"
  if (captions === "none") refused.push("no burned-in captions — most feed video plays with the sound off; stage captionsCues or captionScript on the master")

  // BRAND BOOKENDS ≤ 2 s.
  const bookends = compositionBookends(master.compositionId)
  const hookCover = HOOK_COVER_COMPOSITIONS.includes(master.compositionId) && typeof props.hook === "string" && props.hook.trim().length > 0
  const brandIntroSeconds = hookCover ? 0 : Number((bookends.introFrames / fps).toFixed(2))
  const brandOutroSeconds = Number((bookends.outroFrames / fps).toFixed(2))
  if (brandIntroSeconds > VIDEO_AD_BRAND_BOOKEND_MAX_SECONDS) refused.push(`the brand intro runs ${brandIntroSeconds}s — ${VIDEO_AD_BRAND_BOOKEND_MAX_SECONDS}s at most; supply a hook so the cover is the hook beat`)
  if (brandOutroSeconds > VIDEO_AD_BRAND_BOOKEND_MAX_SECONDS) refused.push(`the end card runs ${brandOutroSeconds}s — a brand outro is ${VIDEO_AD_BRAND_BOOKEND_MAX_SECONDS}s at most`)

  // THE THUMBNAIL — inside the hook beat (the cover when it carries the hook, else just after it).
  const thumbSeconds = hookCover ? Math.min(1.5, Math.max(0.5, bookends.introFrames / fps - 0.3)) : Math.min(VIDEO_AD_HOOK_WINDOW_SECONDS - 0.5, bookends.introFrames / fps + 1)
  const jobs: PlacementRenderJob[] = refused.length > 0 || !geo ? [] : AD_PLACEMENT_IDS.map((id) => {
    const p = AD_PLACEMENTS[id]
    return {
      placement: id, ratio: p.ratio, width: p.width, height: p.height, surfaces: p.surfaces,
      compositionId: master.compositionId,
      inputProps: { ...props, placement: id },
      thumbnail: { frame: Math.round(thumbSeconds * fps), seconds: thumbSeconds },
      safe: safeInsets(p.width, p.height),
    }
  })
  return { ok: refused.length === 0, jobs, refused, notes, brandIntroSeconds, brandOutroSeconds, captions }
}

// ─────────────────────────────────────────────────────────────────────────────
// § THE VIDEO STUDIO — one master, planned like a designer plans a page (wave 159 round QZ, lane QV — QZ26)
// ─────────────────────────────────────────────────────────────────────────────
//
// OWNER (verbatim): "the level of advancement that you did with the design studio needs to be done for the whole app including
// the video and marketing studio." · "most videos will be done using ai with stock faces and voices or twin avatar." ·
// the street-interview format "is not necessary and is just something that we can offer as another option." (The reference
// brand's name stays out of product files — lane ZV RA06, scripts/wave159-zv-guard.ts.)
//
// planVideoStudio is the PURE half of the Video Studio (lib/video/video-staging.ts openVideoStudio is the I/O half, the screen is
// app/dashboard/marketing/video-staging). From ONE master — the composition and props the Video Director staged — it lays out
// what a person edits and approves before anything renders:
//   · the TIMELINE — brand intro, story, end card — from the composition's own bookends (assembly-timeline.ts, the ONE split);
//   · the STORYBOARD — the hook, the points and the ask, each with its seconds, the words on screen (cut verbatim from the
//     approved script, script-structure.ts onScreenCopyFromScript — no model writes words on screen nobody approved), the
//     voiceover sentences it carries and the shot;
//   · the CAPTIONS — the burned-in cues (caption-plan.ts buildCaptionPlan, word-accurate when the voice's timing is stored,
//     else an honest estimate from the script, labeled so), with a person's corrections applied;
//   · the FOUR FRAMES — 9:16, 4:5, 1:1, 16:9 — each the same composition re-framed (planPlacementSet above: its refusals, its
//     safe insets), each with its caption box inside the safe zone and its thumbnail inside the hook beat;
//   · the VISUAL SCORE — the production checklist the ads-video / video-script / ads-creative standards set (hook inside 3 s and
//     no brand-only open, burned-in captions that sit inside every frame's safe zone and stay readable, a thumbnail on the hook,
//     brokerage identification and the Equal Housing Opportunity line, a short end card with an ask, all four frames, a
//     disclosed presenter, a length every vertical feed takes). Each check says why in words; the score is the count passed.

export const STUDIO_PRESENTER_MODES = ["ai_stock", "twin", "street_talk"] as const
export type StudioPresenterMode = (typeof STUDIO_PRESENTER_MODES)[number]
export const STUDIO_PRESENTER_LABEL: Record<StudioPresenterMode, string> = {
  ai_stock: "AI presenter — a stock face and voice",
  twin: "Your digital twin — your face and voice, with your recorded permission",
  street_talk: "Street interview — real people on camera, optional",
}

/** Shown beside every video an AI stock presenter fronts (and carried in its render props) — it is never passed off as a person. */
// MOVED (wave 159 Dec 23, lane MD): the sentence lives in lib/remotion/composition-geometry.ts STUDIO_AI_PRESENTER_DISCLOSURE, where the
// frame that must print it can read it (presenterDisclosureOf); re-exported here so every caller keeps its import.
export { STUDIO_AI_PRESENTER_DISCLOSURE }
/** Shown beside a street-interview video — each person on camera signed a release (lib/video/video-staging.ts verifyOnCameraReleases). */
export const STUDIO_STREET_TALK_DISCLOSURE = "Real people interviewed on camera, each with a signed on-camera release."

/**
 * MAY THE AGENT'S TWIN PRESENT A VIDEO? (wave 159 round QZ, lane R4 — owner: "a twin needs the provider's spoken consent
 * first"; "most videos will be done using ai with stock faces and voices or twin avatar".) PURE — the facts are the twins
 * listMyTwins returns (app/actions/twin-studio.ts: status, approval, and the RECORDED consent behind the cloned voice).
 * A twin presents only when one is finished, approved AND its spoken consent is live; `null` (the twins could not be
 * read) is never ready — "nobody checked" is not "consented". The create screens offer the twin only when this says ready,
 * and the Describe-a-video door refuses an on-camera twin otherwise (app/actions/custom-video.ts avatarReadiness).
 */
export interface TwinPresenterFacts {
  status: string
  approvalStatus: string
  voiceConsent?: string | null
  /** Wave 159 round QZ, lane VT: the provider's on-camera consent behind the twin's FACE — the passcode read aloud on camera
   *  (agent_did_consents, read by lib/did/consent.ts findVerifiedConsent; one per agent, so every twin of the agent carries the
   *  same value). "verified" | "missing" | "unknown". Absent is NOT verified (fail closed): a twin built before the consent step
   *  covered every kind (a PHOTO twin skipped it) is refused here until its owner records it. */
  faceConsent?: string | null
}
export function twinPresenterReadiness(twins: ReadonlyArray<TwinPresenterFacts> | null): { ready: boolean; reason: string } {
  if (twins === null) return { ready: false, reason: "Your twin could not be checked right now, so it stays off until it can be." }
  if (twins.length === 0) return { ready: false, reason: "You have no twin yet. Set one up in Twin Studio, starting with your recorded consent." }
  const built = twins.filter((t) => t.status === "ready" && t.approvalStatus === "approved")
  if (built.length === 0) return { ready: false, reason: "Your twin is still being made or is waiting for approval." }
  // EVERY twin kind consents on camera before it is used (lane VT) — the same rule for photo and video; no second rule.
  const made = built.filter((t) => t.faceConsent === "verified")
  if (made.length === 0) {
    if (built.some((t) => t.faceConsent === "unknown")) return { ready: false, reason: "Your consent could not be checked right now, so your twin stays off until it can be." }
    return { ready: false, reason: "Your twin needs your recorded on-camera consent first. Record it in Twin Studio." }
  }
  if (made.some((t) => t.voiceConsent === "live")) return { ready: true, reason: "Your twin is ready, and your recorded consent is on file." }
  if (made.some((t) => t.voiceConsent === "unknown")) return { ready: false, reason: "Your consent could not be checked right now, so your twin stays off until it can be." }
  return { ready: false, reason: "Your twin needs your recorded spoken consent first. Record it in Twin Studio." }
}

/**
 * WHO IS ON CAMERA when a described video's host is "avatar" (wave 159 round QZ, lane VT — owner: "most videos will be done
 * using ai with stock faces and voices or twin avatar"). The planner's host (HostKind "avatar") says THAT a presenter is on
 * camera; this says WHO — the agent's twin, or an AI stock presenter. A subset of STUDIO_PRESENTER_MODES (one vocabulary with
 * the Video Studio); a street interview is never a described video's host.
 */
export type OnCameraPresenter = Extract<StudioPresenterMode, "twin" | "ai_stock">

/** The licensed stock catalog a stock presenter is drawn from (lib/video/assistant-options.ts — ASSISTANT_EXPRESSIVE_AVATARS,
 *  D-ID's public V4 expressive presenters, and ASSISTANT_VOICE_OPTIONS, the stock voices). Passed in: this module stays pure. */
export interface StockPresenterCatalog {
  faces: ReadonlyArray<{ avatarId: string; label: string }>
  voices: ReadonlyArray<{ voiceId: string; label: string }>
}
export type StockPresenterVerdict =
  | { ready: true; faceId: string; voiceId: string; label: string; disclosure: string; reason: string }
  | { ready: false; reason: string }

/**
 * THE AI STOCK PRESENTER (lane VT) — the render provider's own stock-presenter mode, reused: a D-ID public expressive presenter
 * from the licensed catalog ("…@avt_…" ids render on D-ID's /expressives engine, lib/did/index.ts generateVideo), voiced by a
 * stock voice. The catalog's first face and first voice — the same default the Video Studio picks (lib/video/video-staging.ts
 * resolveStudioPresenters). BROADCAST marketing only (a video addressed to one person is fronted by the agent or their twin),
 * never the agent, always disclosed as AI. PURE; the provider's own gates (likeness ownership, voice ownership, the paid door)
 * still run inside generateVideo at render time.
 */
export function stockPresenterFor(catalog: StockPresenterCatalog, a: { broadcast: boolean }): StockPresenterVerdict {
  if (!a.broadcast) return { ready: false, reason: "An AI stock presenter fronts broadcast marketing only. A video for one person is presented by the agent or their twin." }
  const face = catalog.faces[0]
  if (!face?.avatarId) return { ready: false, reason: "No licensed stock presenter is available right now." }
  const voice = catalog.voices[0]
  if (!voice?.voiceId) return { ready: false, reason: "No stock voice is available right now." }
  return {
    ready: true, faceId: face.avatarId, voiceId: voice.voiceId,
    label: `${STUDIO_PRESENTER_LABEL.ai_stock} (${face.label}, voice ${voice.label})`,
    disclosure: STUDIO_AI_PRESENTER_DISCLOSURE,
    reason: "A licensed stock face and voice present it, labeled as AI. Never you, and never a real person.",
  }
}

/** What a staged video records about its presenter (video_metadata.presenter), written at commission, read at render. */
export interface StagedPresenter { mode: OnCameraPresenter; faceId?: string | null; voiceId?: string | null; disclosure?: string | null }

/**
 * CAPABILITY → ROUTER → PROVIDER for one presenter clip (LAW 3, lane VT). The caller asks for the CAPABILITY (a talking presenter
 * clip — provider type "video"); the ROUTER names the vendor (the kernel registry, lib/kernel/providers.ts — "video" is a
 * platform-only type whose answer is D-ID, or "upload" for footage a person supplied); only then is the PROVIDER asked
 * (lib/did generateVideo — the gateway, the likeness and voice gates, the paid door). "upload" renders no presenter, so the clip
 * is refused with its reason and the provider is never called. The router and the provider are injected: the render worker
 * (app/api/cron/director-reel-render) wires the real ones; a guard wires stubs. Never throws for a router failure — it refuses.
 */
export async function routePresenterClip<R>(deps: {
  route: (capability: "video") => Promise<string>
  render: (provider: "did") => Promise<R>
}): Promise<{ ok: true; provider: "did"; result: R } | { ok: false; provider: string | null; reason: string }> {
  let provider: string
  try { provider = await deps.route("video") } catch (e) {
    return { ok: false, provider: null, reason: `the video provider could not be chosen (${e instanceof Error ? e.message : String(e)}) — nothing was rendered` }
  }
  if (provider !== "did") return { ok: false, provider, reason: `the video provider is "${provider}", which renders no presenter — nothing was rendered` }
  return { ok: true, provider: "did", result: await deps.render("did") }
}

/** Who fronts the video, as the I/O half resolved it (checkTwinGrant for a twin or a stock voice; releases for street interviews). */
export interface StudioPresenter {
  mode: StudioPresenterMode
  /** May this presenter be rendered now? */
  ready: boolean
  /** Plain words: who appears and whose voice is heard. */
  label: string
  /** The line shown beside the video — an AI presenter or a twin always says what it is. */
  disclosure: string
  /** Why this presenter, or why it is not ready. */
  reason: string
  faceId: string | null
  voiceId: string | null
}

/** The person's edits, saved on the master (ai_video_projects.provider_metadata.studio) under a revision. */
export interface VideoStudioCut {
  revision: number
  presenter: { mode: StudioPresenterMode; faceId?: string | null; voiceId?: string | null }
  hook?: string | null
  /** Caption cue index → the corrected words. */
  captionEdits?: Record<string, string>
  /** The thumbnail second chosen per frame — kept inside that frame's hook beat. */
  thumbnailSeconds?: Partial<Record<AdPlacementId, number>>
  savedAt?: string | null
  savedBy?: string | null
}

export interface StudioBeat { index: number; role: "hook" | "point" | "ask"; fromSeconds: number; toSeconds: number; onScreen: string; voiceover: string; shot: string }
export interface StudioCaptionCue { index: number; startMs: number; endMs: number; text: string; edited: boolean }
export interface StudioFormatPlan {
  placement: AdPlacementId
  ratio: string
  width: number
  height: number
  surfaces: string
  safe: SafeInsets
  /** Where the burned-in captions sit — inside the safe zone. */
  captionBox: { x: number; y: number; w: number; h: number }
  thumbnailSeconds: number
  /** The master's props + the cut + this frame — what the render is handed. */
  inputProps: Record<string, unknown>
}
export interface StudioCheck { key: string; label: string; ok: boolean; detail: string }
export interface VideoStudioPlan {
  ok: boolean
  refused: string[]
  notes: string[]
  compositionId: string | null
  fps: number
  durationSeconds: number
  hook: string
  /** The brokerage the end card names (the tenant's brand), or "" when none is on file. */
  brandName: string
  timeline: Array<{ kind: "brand_intro" | "story" | "end_card"; label: string; fromSeconds: number; toSeconds: number }>
  storyboard: StudioBeat[]
  captions: { source: "word_cues" | "script_estimate" | "none"; cues: StudioCaptionCue[] }
  formats: StudioFormatPlan[]
  score: { passed: number; total: number; checks: StudioCheck[] }
}

/** A caption line longer than this is hard to read on a phone. */
const STUDIO_CAPTION_MAX_CHARS = 42
/** Vertical feeds (Reels) take up to 90 seconds. */
const STUDIO_VERTICAL_MAX_SECONDS = 90
const r2 = (n: number) => Math.round(n * 100) / 100

/** PURE. Plan the Video Studio for one master, or say in words why it cannot be planned. */
export function planVideoStudio(input: {
  compositionId: string | null
  inputProps: Record<string, unknown> | null
  script: string | null
  title: string | null
  brand: VideoAdMaster["brand"]
  cut: VideoStudioCut | null
  presenter: StudioPresenter | null
}): VideoStudioPlan {
  const refused: string[] = []
  const notes: string[] = []
  const compositionId = input.compositionId && geometryFor(input.compositionId) ? input.compositionId : null
  const brandName = String(input.brand?.brokerageName ?? "").trim()
  const empty = (why: string): VideoStudioPlan => ({ ok: false, refused: [why], notes, compositionId: null, fps: 30, durationSeconds: 0, hook: "", brandName, timeline: [], storyboard: [], captions: { source: "none", cues: [] }, formats: [], score: { passed: 0, total: 0, checks: [] } })
  if (!compositionId) return empty(input.compositionId ? `"${input.compositionId}" is not a registered layout — nothing renders it` : "this video was not made from a studio layout, so it cannot be planned here — make it with the Video Director first")
  const geo = geometryFor(compositionId)!
  const fps = geo.fps || 30
  const script = String(input.script ?? (typeof input.inputProps?.captionScript === "string" ? input.inputProps.captionScript : "") ?? "").trim()
  const copy = onScreenCopyFromScript(script, input.title)
  const base: Record<string, unknown> = { ...(input.inputProps ?? {}) }
  const hook = String(input.cut?.hook ?? "").trim() || (typeof base.hook === "string" && base.hook.trim() ? base.hook.trim() : copy.hook)
  const props: Record<string, unknown> = { ...base, ...(hook ? { hook } : {}) }

  // ── THE TIMELINE (the composition's own bookends, the ONE split) ──
  const durationInFrames = durationMetadata(compositionId)({ props }).durationInFrames
  const bookends = compositionBookends(compositionId)
  const hookCover = HOOK_COVER_COMPOSITIONS.includes(compositionId) && !!hook
  const t = computeAssemblyTimeline({ durationInFrames, introFrames: hookCover ? 0 : bookends.introFrames, outroFrames: bookends.outroFrames })
  const sec = (f: number) => r2(f / fps)
  const storyFrom = hookCover ? 0 : t.body.from
  const storyTo = t.body.from + t.body.durationInFrames
  const timeline: VideoStudioPlan["timeline"] = [
    ...(hookCover || bookends.introFrames === 0 ? [] : [{ kind: "brand_intro" as const, label: "Brand open", fromSeconds: 0, toSeconds: sec(t.body.from) }]),
    { kind: "story" as const, label: "Story", fromSeconds: sec(storyFrom), toSeconds: sec(storyTo) },
    ...(bookends.outroFrames > 0 ? [{ kind: "end_card" as const, label: "End card", fromSeconds: sec(storyTo), toSeconds: sec(t.totalFrames) }] : []),
  ]

  // ── THE STORYBOARD (hook → points → ask; words cut verbatim from the approved script) ──
  const sentences = spokenSentences(script)
  const shape = assessScriptStructure(script)
  const points = (Array.isArray(base.bullets) ? (base.bullets as unknown[]).map((b) => String(b ?? "").trim()).filter(Boolean) : copy.bullets).slice(0, 3)
  const askText = shape.ctaPresent && sentences.length > 1 ? sentences[sentences.length - 1] : (typeof base.cta === "string" ? base.cta : typeof base.ctaText === "string" ? base.ctaText : "")
  const storySecs = Math.max(0.1, (storyTo - storyFrom) / fps)
  const hookSecs = Math.min(VIDEO_AD_HOOK_WINDOW_SECONDS, storySecs * 0.25)
  const askSecs = askText ? Math.min(3, storySecs * 0.2) : 0
  const middle = Math.max(0, storySecs - hookSecs - askSecs)
  const middleSentences = sentences.slice(1, shape.ctaPresent ? -1 : undefined)
  const per = points.length ? middle / points.length : 0
  const s0 = storyFrom / fps
  const storyboard: StudioBeat[] = [
    { index: 0, role: "hook", fromSeconds: r2(s0), toSeconds: r2(s0 + hookSecs), onScreen: hook, voiceover: sentences[0] ?? "", shot: hookCover ? "The opening card carries the hook as its headline — no logo first" : "The hook over the opening shot, right after a short brand open" },
    ...points.map((pt, i): StudioBeat => {
      const chunk = middleSentences.filter((_, k) => points.length ? Math.floor((k * points.length) / Math.max(1, middleSentences.length)) === i : false)
      return { index: i + 1, role: "point", fromSeconds: r2(s0 + hookSecs + per * i), toSeconds: r2(s0 + hookSecs + per * (i + 1)), onScreen: pt, voiceover: chunk.join(" "), shot: `Point ${i + 1} on screen over the layout's visual for it` }
    }),
    ...(askText ? [{ index: points.length + 1, role: "ask" as const, fromSeconds: r2(s0 + hookSecs + middle), toSeconds: r2(s0 + storySecs), onScreen: askText, voiceover: shape.ctaPresent ? askText : "", shot: "The ask, said and shown, before the end card" }] : []),
  ]

  // ── THE CAPTIONS (burned in; word-accurate when stored, else an honest estimate) ──
  const stored = Array.isArray(base.captionsCues) ? (base.captionsCues as CaptionCue[]).filter((c) => c && typeof c.text === "string") : []
  const narrFrom = storyFrom
  const estimated = stored.length ? [] : script ? buildCaptionPlan(script, Math.max(1, storyTo - narrFrom), fps).cues.map((c) => ({ ...c, fromFrame: c.fromFrame + narrFrom })) : []
  const rawCues: CaptionCue[] = stored.length ? stored : estimated
  const edits = input.cut?.captionEdits ?? {}
  const cuesFrames: CaptionCue[] = rawCues.map((c, i) => {
    const e = typeof edits[String(i)] === "string" ? edits[String(i)].replace(/\s+/g, " ").trim() : ""
    return e ? { text: e, fromFrame: c.fromFrame, durationFrames: c.durationFrames } : c
  })
  const captions: VideoStudioPlan["captions"] = {
    source: stored.length ? "word_cues" : estimated.length ? "script_estimate" : "none",
    cues: cuesFrames.map((c, i) => ({ index: i, startMs: Math.round((c.fromFrame / fps) * 1000), endMs: Math.round(((c.fromFrame + c.durationFrames) / fps) * 1000), text: c.text, edited: c !== rawCues[i] })),
  }
  if (captions.source === "script_estimate") notes.push("caption timing is estimated from the script — it becomes word-accurate once the voice is recorded with timestamps")

  // ── THE FOUR FRAMES (planPlacementSet: one composition re-framed; its refusals stand) ──
  const renderProps: Record<string, unknown> = { ...props, ...(cuesFrames.length ? { captionsCues: cuesFrames } : {}) }
  const set = planPlacementSet({ compositionId, inputProps: renderProps, brand: input.brand })
  refused.push(...set.refused)
  notes.push(...set.notes)
  const hookBeat = storyboard[0]
  const formats: StudioFormatPlan[] = set.jobs.map((j) => {
    const h = Math.round(j.height * 0.12)
    const asked = input.cut?.thumbnailSeconds?.[j.placement]
    const inHook = typeof asked === "number" && asked >= hookBeat.fromSeconds && asked <= hookBeat.toSeconds
    const thumb = inHook ? asked : Math.min(Math.max(j.thumbnail.seconds, hookBeat.fromSeconds), hookBeat.toSeconds)
    return {
      placement: j.placement, ratio: j.ratio, width: j.width, height: j.height, surfaces: j.surfaces, safe: j.safe,
      captionBox: { x: j.safe.left, y: j.height - j.safe.bottom - h, w: j.width - j.safe.left - j.safe.right, h },
      thumbnailSeconds: r2(thumb),
      inputProps: { ...j.inputProps, thumbnailFrame: Math.round(thumb * fps) },
    }
  })

  // ── THE VISUAL SCORE (each check in words) ──
  const durationSeconds = sec(t.totalFrames)
  const longCue = captions.cues.find((c) => c.text.length > STUDIO_CAPTION_MAX_CHARS)
  const shortCue = captions.cues.find((c) => c.endMs - c.startMs < 600)
  const boxesInside = formats.length === 4 && formats.every((f) => f.captionBox.y >= f.safe.top && f.captionBox.y + f.captionBox.h <= f.height - f.safe.bottom && f.captionBox.x >= f.safe.left && f.captionBox.x + f.captionBox.w <= f.width - f.safe.right)
  const thumbsInHook = formats.length === 4 && formats.every((f) => f.thumbnailSeconds >= hookBeat.fromSeconds && f.thumbnailSeconds <= hookBeat.toSeconds)
  const checks: StudioCheck[] = [
    { key: "hook_first", label: "The hook lands in the first 3 seconds, with no logo-only open", ok: !!hook && hookBeat.fromSeconds <= VIDEO_AD_HOOK_WINDOW_SECONDS - 1 && set.brandIntroSeconds <= VIDEO_AD_BRAND_BOOKEND_MAX_SECONDS, detail: !hook ? "no hook — write one line that stops the scroll" : `hook at ${hookBeat.fromSeconds}s; brand open ${set.brandIntroSeconds}s` },
    { key: "captions", label: "Captions are burned in (most feed video plays muted)", ok: captions.cues.length > 0, detail: captions.cues.length ? `${captions.cues.length} caption cues (${captions.source === "word_cues" ? "word-accurate" : "estimated from the script"})` : "no captions — the video has no script to caption" },
    { key: "captions_readable", label: "Every caption is short enough to read and stays on screen long enough", ok: captions.cues.length > 0 && !longCue && !shortCue, detail: longCue ? `"${longCue.text.slice(0, 50)}" runs past ${STUDIO_CAPTION_MAX_CHARS} characters` : shortCue ? `cue ${shortCue.index + 1} is on screen under 0.6 seconds` : captions.cues.length ? "every cue fits one phone line and holds at least 0.6 s" : "no captions to judge" },
    { key: "safe_zones", label: "Captions sit inside every frame's safe zone", ok: boxesInside, detail: boxesInside ? "inside the platform UI margins on 9:16, 4:5, 1:1 and 16:9" : "the frames could not be planned" },
    { key: "thumbnails", label: "Each frame's thumbnail is taken from the hook", ok: thumbsInHook, detail: thumbsInHook ? formats.map((f) => `${f.ratio} at ${f.thumbnailSeconds}s`).join(", ") : "no frame planned" },
    { key: "brand_legal", label: "The brokerage is named and the Equal Housing Opportunity line shows", ok: !!String(input.brand?.brokerageName ?? "").trim() && input.brand?.showEhoMark !== false, detail: String(input.brand?.brokerageName ?? "").trim() ? `${input.brand.brokerageName}${input.brand?.licenseLine ? ` · ${input.brand.licenseLine}` : " (no license line on file)"}` : "the brokerage name is not on file" },
    { key: "end_card", label: "A short end card follows a clear ask", ok: !!askText && set.brandOutroSeconds <= VIDEO_AD_BRAND_BOOKEND_MAX_SECONDS, detail: askText ? `ask: "${askText.slice(0, 60)}"; end card ${set.brandOutroSeconds}s` : "no ask — end the script with what the viewer should do next" },
    { key: "four_frames", label: "All four frames are planned: 9:16, 4:5, 1:1 and 16:9", ok: formats.length === 4, detail: formats.length === 4 ? formats.map((f) => f.ratio).join(", ") : set.refused.join("; ") || "no frame planned" },
    { key: "presenter", label: "The presenter is ready and says what it is", ok: !!input.presenter?.ready && !!input.presenter?.disclosure, detail: input.presenter ? `${input.presenter.label} — ${input.presenter.ready ? input.presenter.disclosure : input.presenter.reason}` : "no presenter chosen" },
    { key: "length", label: `Short enough for every vertical feed (${STUDIO_VERTICAL_MAX_SECONDS} seconds or less)`, ok: durationSeconds > 0 && durationSeconds <= STUDIO_VERTICAL_MAX_SECONDS, detail: `${durationSeconds}s` },
  ]
  const passed = checks.filter((c) => c.ok).length
  if (!input.presenter?.ready) refused.push(input.presenter ? `the presenter is not ready: ${input.presenter.reason}` : "choose who presents the video")
  return { ok: refused.length === 0, refused, notes, compositionId, fps, durationSeconds, hook, brandName, timeline, storyboard, captions, formats, score: { passed, total: checks.length, checks } }
}

/** A hook a person types is one line that stops the scroll — longer is refused, not trimmed. */
const STUDIO_HOOK_MAX_WORDS = 12
const STUDIO_HOOK_MAX_CHARS = 90
/** A corrected caption is a phone line or two; a list of corrections is bounded. */
const STUDIO_CAPTION_EDIT_MAX_CHARS = 120
const STUDIO_CAPTION_EDITS_MAX = 200

export type StudioCutInput = Pick<VideoStudioCut, "presenter" | "hook" | "captionEdits" | "thumbnailSeconds">

/** PURE. Validate a cut a person sends, or say in words what is wrong with it. Nothing is trimmed silently. */
export function validateStudioCut(raw: unknown): { ok: true; cut: StudioCutInput } | { ok: false; error: string } {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>
  const p = (r.presenter && typeof r.presenter === "object" ? r.presenter : {}) as Record<string, unknown>
  const mode = String(p.mode ?? "")
  if (!(STUDIO_PRESENTER_MODES as readonly string[]).includes(mode)) return { ok: false, error: "Choose who presents the video: an AI presenter, your digital twin, or a street interview." }
  const id = (x: unknown) => (typeof x === "string" && x.trim() ? x.trim().slice(0, 120) : null)
  const hook = typeof r.hook === "string" ? r.hook.replace(/\s+/g, " ").trim() : ""
  if (hook && (hook.length > STUDIO_HOOK_MAX_CHARS || hook.split(" ").length > STUDIO_HOOK_MAX_WORDS)) return { ok: false, error: `The hook is one line of ${STUDIO_HOOK_MAX_WORDS} words or fewer (${STUDIO_HOOK_MAX_CHARS} characters) — shorten it.` }
  const edits: Record<string, string> = {}
  if (r.captionEdits && typeof r.captionEdits === "object") {
    const entries = Object.entries(r.captionEdits as Record<string, unknown>)
    if (entries.length > STUDIO_CAPTION_EDITS_MAX) return { ok: false, error: `At most ${STUDIO_CAPTION_EDITS_MAX} caption corrections are saved at once.` }
    for (const [k, v] of entries) {
      if (!/^\d{1,3}$/.test(k)) return { ok: false, error: "A caption correction names a caption that does not exist." }
      const text = String(v ?? "").replace(/\s+/g, " ").trim()
      if (!text) continue
      if (text.length > STUDIO_CAPTION_EDIT_MAX_CHARS) return { ok: false, error: `Caption ${Number(k) + 1} is longer than ${STUDIO_CAPTION_EDIT_MAX_CHARS} characters — split it.` }
      edits[String(Number(k))] = text
    }
  }
  const thumbs: Partial<Record<AdPlacementId, number>> = {}
  if (r.thumbnailSeconds && typeof r.thumbnailSeconds === "object") {
    for (const [k, v] of Object.entries(r.thumbnailSeconds as Record<string, unknown>)) {
      if (!(AD_PLACEMENT_IDS as readonly string[]).includes(k)) return { ok: false, error: "A thumbnail names a frame that does not exist." }
      const n = Number(v)
      if (!Number.isFinite(n) || n < 0 || n > 600) return { ok: false, error: "A thumbnail time is not a time in the video." }
      thumbs[k as AdPlacementId] = r2(n)
    }
  }
  return { ok: true, cut: { presenter: { mode: mode as StudioPresenterMode, faceId: id(p.faceId), voiceId: id(p.voiceId) }, hook: hook || null, captionEdits: edits, thumbnailSeconds: thumbs } }
}

/** PURE. The cut saved on a master (ai_video_projects.provider_metadata.studio), or null when none is saved or it is unreadable. */
export function studioCutOf(providerMetadata: unknown): VideoStudioCut | null {
  const s = providerMetadata && typeof providerMetadata === "object" ? (providerMetadata as Record<string, unknown>).studio : null
  if (!s || typeof s !== "object") return null
  const v = validateStudioCut(s)
  const revision = Number((s as Record<string, unknown>).revision)
  if (!v.ok || !Number.isInteger(revision) || revision < 1) return null
  const st = s as Record<string, unknown>
  return { ...v.cut, revision, savedAt: typeof st.savedAt === "string" ? st.savedAt : null, savedBy: typeof st.savedBy === "string" ? st.savedBy : null }
}

// ─────────────────────────────────────────────────────────────────────────────
// § NON-VIDEO VARIANTS — the thumbnail, the short link and the SOCIAL variant of an image, a PDF or a carousel
//   (wave 159 Dec 23, lane MD — Z17 / QZ26)
// ─────────────────────────────────────────────────────────────────────────────
//
// The four PLACEMENTS above are a video's. A non-video artifact — one image (a flyer or a card still), a PDF (a report, a booklet),
// or a carousel (two to ten slides) — had email, text, portal and mail variants (lib/documents/artifact-producer.ts) and no social
// one, no thumbnail rule of its own and no short link. This is the ONE rule for all three kinds:
//   · THE THUMBNAIL — an image is its own thumbnail; a carousel's is its first slide; a PDF's is its preview image (a PNG card
//     pinned to the file's bytes: a preview of another version is refused). A vector or unknown file is never posted as one.
//   · THE SHORT LINK — the artifact's QR short link (`/qr/<slug>` on the app's own origin, the qr_codes row, active), which
//     resolves through the scan landing to the online copy. A post is PUBLIC, so the link may never be the per-recipient document
//     door link (a sealed grant names one person) or a raw storage address — those are refused by name.
//   · THE SOCIAL VARIANT — only a released, public-marketing file; the picture(s) the platform takes, the caption with the
//     brokerage's name, its license line and the Equal Housing Opportunity line, and the short link where the full file lives (a
//     PDF cannot ride a post, so a PDF without a short link is refused). It is an EXPORT HANDOFF: a person (or the social
//     provider, simulated in this repo) posts it; nothing here posts.

export const NON_VIDEO_ARTIFACT_KINDS = ["image", "pdf", "carousel"] as const
export type NonVideoArtifactKind = (typeof NON_VIDEO_ARTIFACT_KINDS)[number]
/** The platforms' carousel bounds (Instagram and LinkedIn both take 2–10 cards of one ratio). */
export const SOCIAL_CAROUSEL_SLIDES = { min: 2, max: 10 } as const
/** https://developers.facebook.com/documentation/instagram-platform/content-publishing — a carousel holds up to 20 images,
 *  videos or both, all cropped to the FIRST item's aspect ratio. (Read 2026-12-30.) */
export const INSTAGRAM_CAROUSEL_MAX = 20
/** The longest caption the strictest common platform takes (Instagram, 2,200 characters). */
export const SOCIAL_CAPTION_MAX = 2200

export interface NonVideoMedia { url: string; width?: number | null; height?: number | null; mime?: string | null }
export interface NonVideoArtifact {
  kind: NonVideoArtifactKind
  title: string
  /** Only `public_marketing` may be posted; anything addressed to a person never is. */
  privacyClass: string
  /** Approved and current (not superseded, not a stale approval). */
  released: boolean
  /** An image: the one picture. A carousel: its slides, in order. A PDF: the file itself (never posted). */
  media: NonVideoMedia[]
  /** A PDF's preview image, with the bytes it describes. */
  preview?: (NonVideoMedia & { ofSha256?: string | null }) | null
  /** The file's own bytes (a PDF), so a preview of another version is refused. */
  sha256?: string | null
}
export interface ShortLinkFacts { slug: string; scanUrl: string; targetUrl: string | null; active: boolean }

const isImageMedia = (m: NonVideoMedia | null | undefined): boolean => {
  if (!m?.url) return false
  const mime = String(m.mime ?? "").toLowerCase()
  if (mime) return /^image\/(png|jpe?g|webp)$/.test(mime)
  return classifyMediaUrl(m.url) === "image" && !/\.(svg|heic|avif|gif)(\?|#|$)/i.test(m.url)
}
const ratioOf = (m: NonVideoMedia): number | null => (Number(m.width) > 0 && Number(m.height) > 0 ? Math.round((Number(m.width) / Number(m.height)) * 100) / 100 : null)

/** PURE. The one link a public post may carry: the artifact's own short link on this origin — never a person's door link. */
export function shortLinkVerdict(origin: string, link: ShortLinkFacts | null | undefined): { ok: true; url: string } | { ok: false; reason: string } {
  if (!link) return { ok: false, reason: "no short link is minted for this file (its QR code)" }
  if (!link.active) return { ok: false, reason: "the file's short link is retired" }
  let u: URL, o: URL
  try { u = new URL(link.scanUrl); o = new URL(origin) } catch { return { ok: false, reason: "the short link is not a web address" } }
  if (u.pathname === "/api/documents/open" || u.searchParams.has("g")) return { ok: false, reason: "a document door link names one recipient — it is never put in a public post" }
  if (/\/storage\/v1\/object\//.test(u.pathname)) return { ok: false, reason: "a raw storage address is never put in a public post" }
  if (u.protocol !== "https:" || u.host !== o.host) return { ok: false, reason: "the short link is not on this app's own address" }
  const m = /^\/qr\/([A-Za-z0-9_-]{4,64})$/.exec(u.pathname)
  if (!m || m[1] !== link.slug) return { ok: false, reason: "the short link is not this file's QR landing" }
  return { ok: true, url: `${o.origin}/qr/${link.slug}` }
}

/** PURE. The thumbnail of a non-video artifact, or why it has none. */
export function nonVideoThumbnail(a: NonVideoArtifact): { ok: true; url: string; source: "the_image" | "first_slide" | "preview_image"; width: number | null; height: number | null } | { ok: false; reason: string } {
  const dims = (m: NonVideoMedia) => ({ width: Number(m.width) > 0 ? Number(m.width) : null, height: Number(m.height) > 0 ? Number(m.height) : null })
  if (a.kind === "image") {
    const m = a.media[0]
    if (a.media.length !== 1 || !isImageMedia(m)) return { ok: false, reason: "an image variant needs exactly one PNG, JPEG or WebP picture" }
    return { ok: true, url: m.url, source: "the_image", ...dims(m) }
  }
  if (a.kind === "carousel") {
    if (a.media.length < SOCIAL_CAROUSEL_SLIDES.min || a.media.length > SOCIAL_CAROUSEL_SLIDES.max) return { ok: false, reason: `a carousel has ${SOCIAL_CAROUSEL_SLIDES.min} to ${SOCIAL_CAROUSEL_SLIDES.max} slides (this one has ${a.media.length})` }
    const bad = a.media.findIndex((m) => !isImageMedia(m))
    if (bad >= 0) return { ok: false, reason: `slide ${bad + 1} is not a PNG, JPEG or WebP picture` }
    const ratios = new Set(a.media.map(ratioOf).filter((r): r is number => r !== null))
    if (ratios.size > 1) return { ok: false, reason: "the slides are not all one shape — a carousel shows every slide in the first one's frame" }
    return { ok: true, url: a.media[0].url, source: "first_slide", ...dims(a.media[0]) }
  }
  const p = a.preview ?? null
  if (!p) return { ok: false, reason: "the file has no preview image" }
  if (!isImageMedia(p)) return { ok: false, reason: "the preview is not a PNG, JPEG or WebP picture" }
  if (a.sha256 && p.ofSha256 && p.ofSha256 !== a.sha256) return { ok: false, reason: "the preview shows another version of the file" }
  return { ok: true, url: p.url, source: "preview_image", ...dims(p) }
}

export interface NonVideoSocialVariant {
  channel: "social"
  route: "export_handoff"
  kind: NonVideoArtifactKind
  /** What the post carries, in order: the picture, the slides, or the PDF's preview. */
  media: string[]
  thumbnail: string
  thumbnailSource: "the_image" | "first_slide" | "preview_image"
  shortLink: string | null
  caption: string
  legal: string[]
}

/** PURE. The social variant of one non-video artifact, or every reason it may not be posted. */
export function planNonVideoSocialVariant(i: {
  artifact: NonVideoArtifact
  origin: string
  shortLink: ShortLinkFacts | null
  legal: { brokerageName: string | null; licenseLine: string | null }
  caption?: string | null
}): { ok: true; variant: NonVideoSocialVariant } | { ok: false; refused: string[] } {
  const a = i.artifact
  const refused: string[] = []
  if (!(NON_VIDEO_ARTIFACT_KINDS as readonly string[]).includes(a.kind)) refused.push(`"${a.kind}" is not an image, a PDF or a carousel`)
  if (a.privacyClass !== "public_marketing") refused.push("only a public marketing file is posted — this one is addressed to a person")
  if (!a.released) refused.push("the file is not released (approve the current version first)")
  const thumb = nonVideoThumbnail(a)
  if (!thumb.ok) refused.push(thumb.reason)
  const link = i.shortLink ? shortLinkVerdict(i.origin, i.shortLink) : null
  if (link && !link.ok) refused.push(link.reason)
  if (a.kind === "pdf" && !link) refused.push("a PDF cannot ride a post — it needs its short link to the online copy")
  const name = String(i.legal.brokerageName ?? "").trim()
  if (!name) refused.push("the brokerage's name is not on file — a post must say who is advertising")
  if (!i.legal.licenseLine) refused.push("the brokerage's license line is not on file — a required legal line cannot be printed")
  const legal = [name && i.legal.licenseLine ? `${name} · ${i.legal.licenseLine}` : name, "Equal Housing Opportunity"].filter(Boolean)
  const url = link && link.ok ? link.url : null
  const head = [String(a.title ?? "").replace(/\s+/g, " ").trim(), String(i.caption ?? "").trim(), url ? (a.kind === "pdf" ? `Read it here: ${url}` : `More: ${url}`) : ""].filter(Boolean)
  const caption = [...head, "", ...legal].join("\n")
  if (caption.length > SOCIAL_CAPTION_MAX) refused.push(`the caption runs past ${SOCIAL_CAPTION_MAX} characters — the legal lines could be cut off`)
  if (refused.length || !thumb.ok) return { ok: false, refused }
  const media = a.kind === "pdf" ? [thumb.url] : a.media.map((m) => m.url)
  return { ok: true, variant: { channel: "social", route: "export_handoff", kind: a.kind, media, thumbnail: thumb.url, thumbnailSource: thumb.source, shortLink: url, caption, legal } }
}
