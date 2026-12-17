/**
 * lib/video/playable-video.ts
 *
 * THE ONE ANSWER TO "what is the playable URL + thumbnail for this finished
 * video?" — for BOTH engines.
 *
 * The OS renders video two ways and files the result in two different tables:
 *
 *   · D-ID (avatar / talking head)  → ai_video_projects
 *       finished  = status ∈ VIDEO_FINISHED_STATUSES  AND video_url present
 *       columns   = video_url, thumbnail_url
 *   · Remotion (most videos)        → remotion_composition_renders
 *       finished  = render_status = 'succeeded'       AND output_url present
 *       columns   = output_url, thumbnail_url
 *
 * Before this module every writer that SENDS a video had its own opinion about
 * which of those it read, and the orchestrator's fan-out (email draft, SMS
 * draft, portal media row, social post, campaign-asset embed) read neither — it
 * trusted a D-ID-shaped event payload and refused outright when `video_url` was
 * absent. Since Remotion finishes most videos, the Remotion half of the product
 * had no path into the fan-out at all.
 *
 * There is now exactly ONE resolver. Every sender calls it, and it answers with
 * a STATE, never a fabricated URL:
 *
 *   ready       → a playable URL exists right now (bucket-hosted; see below)
 *   in_progress → a render is genuinely in flight; wait, do not send
 *   none        → nothing playable will arrive, with the reason on the record
 *
 * PRECEDENCE. A caller may hold both references (a drip section carries a D-ID
 * chapter reel on its body AND its own Remotion section render). READY WINS
 * OVER PENDING, in that order — the point is to deliver a video, so a finished
 * Remotion section reel is used rather than stalling behind a D-ID avatar that
 * is still rendering. `in_progress` is returned only when NOTHING is ready and
 * something is genuinely still coming.
 *
 * THE URL IS A BUCKET URL. Both engines persist their bytes to our own storage
 * on completion (lib/remotion/media-host hostRenderedMedia — Supabase storage
 * first, Vercel Blob fallback), so what this returns does not expire out from
 * under an email that was sent last week. This module does not re-check that;
 * it is a property of the completion paths (render-coordinator,
 * render-composition, poll-did-videos, lib/did).
 *
 * Not server-only on purpose: the pre-listing drip cron imports it and must not
 * drag the orchestrator's handler graph in. Never import it from a client
 * component.
 */
import { createServiceClient } from "@/lib/supabase/service"
import { VIDEO_FINISHED_STATUSES, VIDEO_IN_PROGRESS_STATUSES } from "@/lib/video/video-status"

type Svc = ReturnType<typeof createServiceClient>

/** Which table the playable bytes were resolved from. */
type PlayableVideoSource = "ai_video_project" | "remotion_render"

export type PlayableVideo =
  /**
   * Finished and playable right now.
   *
   * `reviewPending` is true when the video is finished but its script postcheck
   * came back 'needs_review' rather than 'passed'. It is NOT a reason to hold the
   * send — the owner's ruling is that "the videos must go out with the channel",
   * autonomously, with no human gate. It governs the THUMBNAIL only: a rendered
   * frame is the one artifact no check in this system can read, so a reviewed-
   * pending video travels as a plain link instead of an embedded image. See
   * composeSectionEmail.
   */
  | { state: "ready"; videoUrl: string; thumbnailUrl: string | null; source: PlayableVideoSource; reviewPending: boolean }
  /** A render is in flight — the caller should wait rather than send. */
  | { state: "in_progress"; source: PlayableVideoSource }
  /** Nothing playable will arrive. `reason` is always populated. */
  | { state: "none"; reason: string }

/**
 * What to resolve. Either, both, or neither may be set — neither resolves to
 * `none` with a reason rather than throwing, because "this section has no reel
 * attached" is a normal state the drip must be able to describe.
 */
interface PlayableVideoRef {
  /** ai_video_projects.id — the D-ID / Director-commissioned project. */
  videoProjectId?: string | null
  /** remotion_composition_renders.id — the Remotion render. */
  renderId?: string | null
}

/** Remotion render_status values that mean "still coming". */
const RENDER_IN_PROGRESS = ["queued", "rendering"] as const

/**
 * Resolve ONE ai_video_projects row to a playable state.
 *
 * COMPLIANCE IS PART OF "PLAYABLE". A reel whose script postcheck FAILED
 * (lib/video/script-compliance) never reaches a recipient, so it resolves to
 * `none` rather than `ready` — a URL that must not be sent is not a playable
 * URL. 'needs_review' is advisory by design and still ships.
 *
 * SO IS ASSEMBLY. A hybrid D-ID→Remotion project is not finished when its avatar
 * track lands; see the composite block below.
 */
async function resolveVideoProjectPlayable(
  projectId: string,
  client?: Svc,
): Promise<PlayableVideo> {
  const supabase = client ?? createServiceClient()
  const { data, error } = await supabase
    .from("ai_video_projects")
    .select("id, status, video_url, thumbnail_url, compliance_status, provider_metadata, completed_at")
    .eq("id", projectId)
    .maybeSingle()
  if (error) return { state: "none", reason: `video project unreadable: ${error.message}` }
  if (!data) return { state: "none", reason: "video project row not found" }

  const p = data as {
    status: string | null
    video_url: string | null
    thumbnail_url: string | null
    compliance_status: string | null
    provider_metadata: unknown
    completed_at: string | null
  }
  if (p.compliance_status === "failed") {
    return { state: "none", reason: "video failed the script compliance postcheck" }
  }

  // ── THE AVATAR TRACK IS NOT THE DELIVERABLE ────────────────────────────────
  // A project that declared a Remotion assembly (provider_metadata
  // .target_composition_id) publishes TWO cuts onto this one video_url column:
  // poll-did-videos writes the D-ID talking head on provider completion, and
  // render-composition overwrites it with the brand-chromed composite when the
  // Remotion render finishes. Answering 'ready' in between hands every sender in
  // the OS the un-assembled cut — the welcome email, the portal card, the drip,
  // the social fan-out — and an email cannot be recalled once sent. poll-did-videos
  // already deferred its own fan-out on exactly this condition and said why; this
  // is the same ruling, applied at the one resolver every sender goes through.
  //
  // Bounded on purpose (COMPOSITE_WAIT_MS): a cancelled, failed or never-enqueued
  // assembly resolves 'abandoned' and the D-ID cut is served, because a video
  // that is merely un-assembled beats a video that never arrives.
  const { resolveAvatarCompositeState } = await import("@/lib/video/avatar-render-orchestrator")
  const composite = await resolveAvatarCompositeState(
    { id: projectId, provider_metadata: p.provider_metadata, completed_at: p.completed_at },
    supabase,
  )
  if (composite.state === "pending") return { state: "in_progress", source: "ai_video_project" }
  if (composite.state === "landed" && composite.outputUrl) {
    return {
      state: "ready",
      videoUrl: composite.outputUrl,
      thumbnailUrl: p.thumbnail_url,
      source: "ai_video_project",
      reviewPending: p.compliance_status !== "passed",
    }
  }

  if ((VIDEO_FINISHED_STATUSES as readonly string[]).includes(p.status ?? "") && p.video_url) {
    return {
      state: "ready",
      videoUrl: p.video_url,
      thumbnailUrl: p.thumbnail_url,
      source: "ai_video_project",
      // 'failed' was refused above. Anything short of an explicit 'passed' still
      // SHIPS — holding it would need a human, and the loop has to close on its
      // own — but it ships without its thumbnail embedded.
      reviewPending: p.compliance_status !== "passed",
    }
  }
  if ((VIDEO_IN_PROGRESS_STATUSES as readonly string[]).includes(p.status ?? "")) {
    return { state: "in_progress", source: "ai_video_project" }
  }
  return { state: "none", reason: `video project is '${p.status ?? "unknown"}' with no playable URL` }
}

/** Resolve ONE remotion_composition_renders row to a playable state. */
async function resolveRemotionRenderPlayable(
  renderId: string,
  client?: Svc,
): Promise<PlayableVideo> {
  const supabase = client ?? createServiceClient()
  const { data, error } = await supabase
    .from("remotion_composition_renders")
    .select("id, render_status, output_url, thumbnail_url")
    .eq("id", renderId)
    .maybeSingle()
  if (error) return { state: "none", reason: `remotion render unreadable: ${error.message}` }
  if (!data) return { state: "none", reason: "remotion render row not found" }

  const r = data as { render_status: string | null; output_url: string | null; thumbnail_url: string | null }
  if (r.render_status === "succeeded" && r.output_url) {
    // A Remotion render is composed from OUR templates rather than from a model's
    // script, so there is no script postcheck to be pending on — its thumbnail is
    // as verified as the composition that produced it.
    return {
      state: "ready",
      videoUrl: r.output_url,
      thumbnailUrl: r.thumbnail_url,
      source: "remotion_render",
      reviewPending: false,
    }
  }
  if ((RENDER_IN_PROGRESS as readonly string[]).includes(r.render_status ?? "")) {
    return { state: "in_progress", source: "remotion_render" }
  }
  return { state: "none", reason: `remotion render is '${r.render_status ?? "unknown"}' with no output URL` }
}

/**
 * THE resolver. Reads whichever references the caller holds and returns the
 * best available state: ready first, then in_progress, then none with every
 * reason joined so a human can see exactly why nothing was playable.
 *
 * The project is probed before the render because when both exist the project
 * is the finished DELIVERABLE (render-composition stamps the branded composite
 * onto ai_video_projects.video_url) and the render is its raw ingredient.
 */
export async function resolvePlayableVideo(
  ref: PlayableVideoRef,
  client?: Svc,
): Promise<PlayableVideo> {
  const supabase = client ?? createServiceClient()
  const reasons: string[] = []
  let pending: PlayableVideo | null = null

  for (const probe of [
    ref.videoProjectId ? () => resolveVideoProjectPlayable(ref.videoProjectId!, supabase) : null,
    ref.renderId ? () => resolveRemotionRenderPlayable(ref.renderId!, supabase) : null,
  ]) {
    if (!probe) continue
    const got = await probe()
    if (got.state === "ready") return got
    if (got.state === "in_progress") { pending = pending ?? got; continue }
    reasons.push(got.reason)
  }

  if (pending) return pending
  return { state: "none", reason: reasons.length ? reasons.join("; ") : "no video reference supplied" }
}

// ══ WAVE 159 (159V) — THE RENDITION CONTRACT ═══════════════════════════════════════════════════════════════════════
// The owner: "videos get playable links and thumbnails for e-mails/texts; other is social etc. channels" — and a video
// is an ARTIFACT, never a channel. resolvePlayableVideo above answers from status columns; every consumer (the
// pre-listing drip, e-mail, SMS, social, the portal, a QR) needs MORE than a URL, and needs it TRUE:
//
//   verified playable file + MIME + duration > 0 + picture (and, narrated, sound) + hosted thumbnail +
//   transcript / captions + privacy level + an accessible player link with its expiry + a delivery-safe fallback.
//
// readVideoRendition is that reader, and "playable" in it is set ONLY by a real probe of the STORED file
// (lib/video/playable-output.ts probeMp4ByRanges, over HTTP Range reads): a queued job, a `done` status, a provider
// that reported success, a URL that 404s, a zero-length or truncated upload, a file with no picture track, a narrated
// video with no sound track, or a thumbnail column whose file is not there — none of them is playable. It STARTS from
// resolvePlayableVideo (compliance, the D-ID→Remotion composite rule, ready-over-pending precedence are all kept) and
// adds the proof on top; it never replaces it. packageRenditionForChannel turns one reading into what each channel may
// carry, and refuses rather than degrade a channel silently.

type ProbeFetch = (url: string, init?: { headers?: Record<string, string> }) => Promise<Response>

/** The playable reading — every field a sender needs. */
interface VideoRendition {
  playable: true
  source: PlayableVideoSource
  rowId: string
  brokerageId: string
  title: string
  /** The stored file as a row holds it (a `docref://` for a private personal video, else the hosted URL). */
  storedUrl: string
  mime: string
  durationSeconds: number
  bytes: number
  width: number | null
  height: number | null
  hasAudio: boolean
  /** A thumbnail whose FILE was found (an image answered at that address), else null. Private → its share-door URL. */
  thumbnailUrl: string | null
  /** The thumbnail file's size as its host stated it (what a carrier's media limit is judged against); null = not stated. */
  thumbnailBytes: number | null
  transcript: string | null
  captions: "burned_in" | "none"
  /** public = a published landing page; unlisted = a hosted file nobody was given; private_contact = addressed to one contact. */
  privacy: "public" | "unlisted" | "private_contact"
  /** The accessible player page (`/v/<slug>` when published, else `/v/watch?g=<grant>`); null when no link could be sealed. */
  playerUrl: string | null
  /** When the player link stops opening for a recipient (null = a published page). */
  expiresAt: string | null
  /** A plain-words line any channel can carry when the clip itself cannot travel. */
  fallbackText: string
  reviewPending: boolean
  contactId: string | null
  agentUserId: string | null
}
type VideoRenditionRead = VideoRendition | { playable: false; state: "in_progress" | "none"; reason: string }

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`

/** Read the stored file's head and walk it by ranges. Never throws. */
async function probeStoredVideo(url: string, fetchImpl: ProbeFetch): Promise<{ ok: true; mime: string; probe: import("@/lib/video/playable-output").PlayableProbe } | { ok: false; reason: string }> {
  const { probePlayableOutput, probeMp4ByRanges, isVideoContentType, describeUnplayable } = await import("@/lib/video/playable-output")
  const HEAD = 64 * 1024
  let res: Response
  try { res = await fetchImpl(url, { headers: { Range: `bytes=0-${HEAD - 1}` } }) } catch (e) { return { ok: false, reason: `the stored file could not be reached: ${(e as Error).message}` } }
  if (res.status !== 200 && res.status !== 206) return { ok: false, reason: `the stored file answered HTTP ${res.status} — there is no file at that address` }
  const mime = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase()
  if (!isVideoContentType(mime)) return { ok: false, reason: `the stored file is ${mime || "of no stated type"}, not a video` }
  const head = Buffer.from(await res.arrayBuffer())
  let probe
  if (res.status === 200) {
    probe = probePlayableOutput(head, mime) // the server ignored the Range and sent the whole file
  } else {
    const total = Number(/\/(\d+)\s*$/.exec(res.headers.get("content-range") ?? "")?.[1] ?? NaN)
    if (!(total > 0)) return { ok: false, reason: "the stored file did not say its length (no Content-Range total)" }
    if (mime === "video/webm" || mime === "video/x-matroska") {
      probe = { ...probePlayableOutput(head, mime), bytes: total }
    } else {
      probe = await probeMp4ByRanges(total, head, async (start, end) => {
        const r = await fetchImpl(url, { headers: { Range: `bytes=${start}-${end}` } })
        if (r.status !== 206 && r.status !== 200) throw new Error(`a range read answered HTTP ${r.status}`)
        const b = Buffer.from(await r.arrayBuffer())
        return r.status === 200 ? b.subarray(start, end + 1) : b
      })
    }
  }
  if (!probe.ok) return { ok: false, reason: describeUnplayable(probe) }
  return { ok: true, mime, probe }
}

/**
 * Does an image FILE answer at this address? (A thumbnail column is a claim; this is the check.) Answers the file's size
 * as its host states it (the Content-Range total, or the whole body when the Range was ignored) — null size when the
 * host did not say — or null when no image answered.
 */
async function thumbnailFile(url: string, fetchImpl: ProbeFetch): Promise<{ bytes: number | null } | null> {
  try {
    const r = await fetchImpl(url, { headers: { Range: "bytes=0-1023" } })
    const ct = (r.headers.get("content-type") ?? "").toLowerCase()
    if (!(r.status === 200 || r.status === 206) || !ct.startsWith("image/")) return null
    const got = (await r.arrayBuffer()).byteLength
    if (got <= 0) return null
    const total = r.status === 206 ? Number(/\/(\d+)\s*$/.exec(r.headers.get("content-range") ?? "")?.[1] ?? NaN) : got
    return { bytes: Number.isFinite(total) && total > 0 ? total : null }
  } catch { return null }
}

/**
 * THE RENDITION READER — what lane 159D's drip and every sender calls. One video reference in, one contract out.
 * Reads the row in the caller-supplied service client, probes the stored file and the thumbnail file, and seals the
 * player link. `fetchImpl` / `sealer` / `origin` / `now` are injectable for the proof; production uses the defaults.
 */
export async function readVideoRendition(
  ref: PlayableVideoRef,
  opts: { client?: Svc; fetchImpl?: ProbeFetch; origin?: string; now?: Date; sealer?: import("@/lib/storage/signed-doc-url").ShareGrantSealer; recipientContactId?: string | null } = {},
): Promise<VideoRenditionRead> {
  const supabase = opts.client ?? createServiceClient()
  const fetchImpl: ProbeFetch = opts.fetchImpl ?? ((u, i) => fetch(u, i))
  const base = await resolvePlayableVideo(ref, supabase)
  if (base.state !== "ready") return { playable: false, state: base.state, reason: base.state === "none" ? base.reason : "the video is still being made" }

  // ── the row's own facts ──
  const rowId = base.source === "ai_video_project" ? ref.videoProjectId! : ref.renderId!
  let brokerageId = "", title = "Your video", transcript: string | null = null, captions: VideoRendition["captions"] = "none"
  let contactId: string | null = null, agentUserId: string | null = null, published = false, slug: string | null = null, narrated = true
  if (base.source === "ai_video_project") {
    const { data, error } = await supabase.from("ai_video_projects")
      .select("id, brokerage_id, contact_id, agent_id, title, script_content, captions_enabled, is_published, public_slug")
      .eq("id", rowId).maybeSingle()
    if (error || !data) return { playable: false, state: "none", reason: `the video's record could not be read${error ? `: ${error.message}` : ""}` }
    const p = data as { brokerage_id: string; contact_id: string | null; agent_id: string | null; title: string | null; script_content: string | null; captions_enabled: boolean | null; is_published: boolean | null; public_slug: string | null }
    brokerageId = p.brokerage_id; contactId = p.contact_id; title = p.title?.trim() || title
    transcript = p.script_content?.trim() || null; captions = p.captions_enabled ? "burned_in" : "none"
    published = !!p.is_published && !!p.public_slug && !p.contact_id; slug = p.public_slug
    if (p.agent_id) {
      const { resolveUserIdForAgentRecord } = await import("@/lib/kernel/agent-identity")
      agentUserId = await resolveUserIdForAgentRecord(supabase as never, p.agent_id).catch(() => null)
    }
  } else {
    const { data, error } = await supabase.from("remotion_composition_renders")
      .select("id, brokerage_id, agent_user_id, input_props, is_published, public_slug, used_voiceover, used_did_avatar")
      .eq("id", rowId).maybeSingle()
    if (error || !data) return { playable: false, state: "none", reason: `the render's record could not be read${error ? `: ${error.message}` : ""}` }
    const r = data as { brokerage_id: string; agent_user_id: string | null; input_props: Record<string, unknown> | null; is_published: boolean | null; public_slug: string | null; used_voiceover: boolean | null; used_did_avatar: boolean | null }
    const props = r.input_props ?? {}
    const str = (k: string) => (typeof props[k] === "string" && (props[k] as string).trim() ? (props[k] as string).trim() : null)
    brokerageId = r.brokerage_id; agentUserId = r.agent_user_id
    title = str("title") ?? str("headline") ?? title
    transcript = str("narrationScript") ?? str("captionScript")
    captions = Array.isArray(props.captionsCues) && (props.captionsCues as unknown[]).length > 0 ? "burned_in" : "none"
    published = !!r.is_published && !!r.public_slug; slug = r.public_slug
    narrated = !!r.used_voiceover || !!r.used_did_avatar
  }
  if (opts.recipientContactId && contactId && opts.recipientContactId !== contactId) {
    return { playable: false, state: "none", reason: "this video is addressed to a different person — it is never sent to anyone else" }
  }

  // ── the stored file, PROBED ──
  const { parseDocumentRef, signDocumentLink, DOC_FETCH_TTL_SECONDS, mintVideoPlayerGrant, mintDocumentShareGrant, documentShareUrl } = await import("@/lib/storage/signed-doc-url")
  const storedRef = parseDocumentRef(base.videoUrl)
  let fileUrl = base.videoUrl
  if (storedRef) {
    const signed = await signDocumentLink(supabase as never, storedRef.bucket, storedRef.path, DOC_FETCH_TTL_SECONDS)
    if (!signed.ok) return { playable: false, state: "none", reason: `the private video file could not be opened for checking: ${signed.reason}` }
    fileUrl = signed.url
  }
  if (!/^https?:\/\//i.test(fileUrl)) return { playable: false, state: "none", reason: "the video's address is not a web address" }
  const stored = await probeStoredVideo(fileUrl, fetchImpl)
  if (!stored.ok) return { playable: false, state: "none", reason: stored.reason }
  const pr = stored.probe
  if (!(pr.durationSeconds && pr.durationSeconds > 0)) return { playable: false, state: "none", reason: "the stored file does not say how long it is — a player may not open it" }
  if (!pr.tracks || pr.tracks.videoTracks < 1) return { playable: false, state: "none", reason: "the stored file has no picture track" }
  if (narrated && pr.tracks.audioTracks < 1) return { playable: false, state: "none", reason: "the video is narrated but the stored file has no sound track" }

  // ── privacy, sealing, thumbnail ──
  const privacy: VideoRendition["privacy"] = contactId || storedRef ? "private_contact" : published ? "public" : "unlisted"
  const sealer = opts.sealer ?? await (async () => { const c = await import("@/lib/security/secret-crypto"); return { seal: c.encryptSecret, open: c.decryptSecret, isSealed: c.isEncrypted } })()
  const origin = (opts.origin ?? (await import("@/lib/platform/site-url")).siteUrl()).replace(/\/+$/, "")
  let playerUrl: string | null = null, expiresAt: string | null = null
  if (privacy === "public" && slug) playerUrl = `${origin}/v/${encodeURIComponent(slug)}`
  else {
    const minted = mintVideoPlayerGrant(sealer, { source: base.source, rowId, brokerageId, contactId, now: opts.now })
    if (minted.ok) { playerUrl = `${origin}/v/watch?g=${encodeURIComponent(minted.grant)}`; expiresAt = minted.expiresAt }
  }
  let thumbnailUrl: string | null = null, thumbnailBytes: number | null = null
  if (base.thumbnailUrl) {
    const tRef = parseDocumentRef(base.thumbnailUrl)
    if (tRef) {
      const signed = await signDocumentLink(supabase as never, tRef.bucket, tRef.path, DOC_FETCH_TTL_SECONDS)
      const file = signed.ok && contactId ? await thumbnailFile(signed.url, fetchImpl) : null
      if (file) {
        const g = mintDocumentShareGrant(sealer, { ref: base.thumbnailUrl, purpose: "personal_video", brokerageId, rowId, contactId, now: opts.now })
        if (g.ok) { thumbnailUrl = documentShareUrl(base.thumbnailUrl, g.grant, origin); thumbnailBytes = file.bytes }
      }
    } else if (/^https?:\/\//i.test(base.thumbnailUrl)) {
      const file = await thumbnailFile(base.thumbnailUrl, fetchImpl)
      if (file) { thumbnailUrl = base.thumbnailUrl; thumbnailBytes = file.bytes }
    }
  }
  const duration = pr.durationSeconds
  return {
    playable: true, source: base.source, rowId, brokerageId, title, storedUrl: base.videoUrl, mime: stored.mime,
    durationSeconds: duration, bytes: pr.bytes, width: pr.tracks.width, height: pr.tracks.height, hasAudio: pr.tracks.audioTracks > 0,
    thumbnailUrl, thumbnailBytes, transcript, captions, privacy, playerUrl, expiresAt,
    fallbackText: playerUrl ? `${title} — a ${mmss(duration)} video. Watch it here: ${playerUrl}` : `${title} — a ${mmss(duration)} video is ready; ask your agent for the link.`,
    reviewPending: base.reviewPending, contactId, agentUserId,
  }
}

type RenditionChannel = "email" | "sms" | "social" | "portal" | "qr"
/** What the SENDER knows about its text path: whether it carries MMS media, and the largest file it takes. */
type SmsCarrier = { mms: boolean; maxMediaBytes?: number | null }
/** The connected social account as social_media_accounts holds it (lib/video/media-variant-contract.ts ConnectedAccountFacts). */
type SocialAccount = { isActive: boolean; scope: string | null }
type ChannelRequest =
  | { channel: "email" }
  | { channel: "sms"; carrier?: SmsCarrier | null }
  | { channel: "social"; platform: string; account: SocialAccount | null }
  | { channel: "portal" }
  | { channel: "qr" }
type ChannelPackage =
  | { deliver: true; channel: "email"; html: string; text: string; thumbnailUrl: string; playerUrl: string }
  | { deliver: true; channel: "sms"; body: string; mediaUrl: string | null }
  | { deliver: true; channel: "social"; platform: string; route: "api_publish" | "export_handoff"; aspect: string; permission: "granted" | "unverified" | "not_needed"; fileUrl: string; why: string }
  | { deliver: true; channel: "portal"; videoUrl: string; thumbnailUrl: string | null; transcript: string | null }
  | { deliver: true; channel: "qr"; url: string }
  | { deliver: false; channel: RenditionChannel; reason: string; fallbackText: string | null }

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

/**
 * PURE. One rendition → what ONE channel may carry. Refuses (with the delivery-safe fallback line) rather than send a
 * channel a clip it cannot honour:
 *   · email — a clickable THUMBNAIL to the player page + the link in words + the TRANSCRIPT; all three, or no clip.
 *   · sms   — the player link always; the thumbnail rides as MMS media only when the carrier path takes MMS and the
 *             thumbnail file's stated size is within its limit — otherwise link only (never a broken attachment).
 *   · social — the probed picture size decides the aspect and lib/video/media-variant-contract.ts decidePlatformVariant
 *             validates it for the platform; a contact-addressed video is never social.
 *   · portal — the stored reference (the portal opens it under the contact's session).
 *   · qr     — a printed code outlives any link expiry, so only a PUBLISHED page is ever printed.
 * Reached only through videoForChannels below (the ONE call another lane makes).
 */
function packageRenditionForChannel(
  r: VideoRenditionRead,
  channel: RenditionChannel,
  opts: { carrier?: SmsCarrier | null; social?: { platform: string; account: SocialAccount | null; decide: typeof import("@/lib/video/media-variant-contract").decidePlatformVariant } | null } = {},
): ChannelPackage {
  const no = (reason: string, fallbackText: string | null = r.playable ? r.fallbackText : null): ChannelPackage => ({ deliver: false, channel, reason, fallbackText })
  if (!r.playable) return no(`no playable video: ${r.reason}`, null)
  if (channel === "portal") return { deliver: true, channel, videoUrl: r.storedUrl, thumbnailUrl: r.thumbnailUrl, transcript: r.transcript }
  if (channel === "qr") return r.privacy === "public" && r.playerUrl ? { deliver: true, channel, url: r.playerUrl } : no("only a published video page is printed as a QR code — a private or expiring link would be printed onto paper")
  if (channel === "social") {
    if (r.privacy === "private_contact") return no("a video addressed to one person is never posted to social media", null)
    if (!opts.social) return no("no social platform was named")
    const aspect = r.width && r.height ? (() => { const q = r.width! / r.height!; return Math.abs(q - 16 / 9) < 0.03 ? "16:9" : Math.abs(q - 9 / 16) < 0.03 ? "9:16" : Math.abs(q - 1) < 0.03 ? "1:1" : Math.abs(q - 4 / 5) < 0.03 ? "4:5" : null })() : null
    const v = opts.social.decide({ platform: opts.social.platform, account: opts.social.account, media: { kind: "video", playable: true, aspect, durationSeconds: r.durationSeconds } })
    return v.ok && aspect ? { deliver: true, channel, platform: v.platform, route: v.route, aspect, permission: v.permission, fileUrl: r.storedUrl, why: v.why } : no(v.ok ? "the stored file's picture size is not a social aspect" : v.reason)
  }
  if (!r.playerUrl) return no("the player link could not be sealed (no encryption key is configured), so the video cannot be linked", null)
  if (channel === "sms") {
    const c = opts.carrier
    const mediaFits = !!c?.mms && !!r.thumbnailUrl && typeof r.thumbnailBytes === "number" && r.thumbnailBytes > 0 && r.thumbnailBytes <= (c.maxMediaBytes ?? 600 * 1024)
    return { deliver: true, channel, body: `${r.title} (${mmss(r.durationSeconds)} video): ${r.playerUrl}`, mediaUrl: mediaFits ? r.thumbnailUrl : null }
  }
  // email
  if (r.reviewPending) return no("the video's script is still awaiting review, so it travels as a plain link without its picture")
  if (!r.thumbnailUrl) return no("the video has no hosted thumbnail file, so it cannot be shown as a clickable picture")
  if (!r.transcript) return no("the video has no transcript, so it cannot be sent as an accessible clip")
  const alt = `Play the video: ${r.title} (${mmss(r.durationSeconds)})`
  const html = `<p><a href="${esc(r.playerUrl)}"><img src="${esc(r.thumbnailUrl)}" alt="${esc(alt)}" width="560" style="max-width:100%;height:auto;border:0;border-radius:8px" /></a></p>`
    + `<p><a href="${esc(r.playerUrl)}">Watch the video (${mmss(r.durationSeconds)})</a>${r.expiresAt ? ` — this link works until ${esc(new Date(r.expiresAt).toUTCString().slice(5, 16))}` : ""}</p>`
    + `<p style="color:#475569;font-size:14px"><strong>Transcript:</strong> ${esc(r.transcript)}</p>`
  return { deliver: true, channel, html, text: `${r.fallbackText}\n\nTranscript: ${r.transcript}`, thumbnailUrl: r.thumbnailUrl, playerUrl: r.playerUrl }
}

/**
 * WAVE 159 (159V) — THE ONE CALL ANOTHER LANE MAKES (159D's drip, the orchestrator's drafts, any sender). One video
 * reference and the channels it will travel on → the probed rendition (readVideoRendition: the stored file and the
 * thumbnail file really answered) and, per requested channel IN THE ORDER ASKED, exactly what that channel may carry —
 * or, when it may not, the reason and the delivery-safe line. Nothing is sent, written or rendered here.
 *   · email / sms — the clickable thumbnail + sealed player link + transcript; the link (and the thumbnail as MMS media
 *     only when `carrier` says the path takes it and the file is within its limit).
 *   · social — one verdict per named platform on the PROBED size (decidePlatformVariant): the route (API publish or a
 *     person's approved hand-off), the aspect and the permission; never a crop invented, never a contact's video.
 * NOT READY: a render still being made answers `rendition.playable === false, state "in_progress"`, and EVERY package
 * `deliver: false` with that reason and `fallbackText: null` — the caller waits and asks again; nothing links to a file
 * that does not exist yet. A row with no file / an unplayable file answers `state "none"` the same way.
 */
export async function videoForChannels(
  ref: PlayableVideoRef,
  requests: ReadonlyArray<ChannelRequest>,
  opts: Parameters<typeof readVideoRendition>[1] = {},
): Promise<{ rendition: VideoRenditionRead; packages: ChannelPackage[] }> {
  const rendition = await readVideoRendition(ref, opts)
  const decide = requests.some((q) => q.channel === "social") ? (await import("@/lib/video/media-variant-contract")).decidePlatformVariant : null
  const packages = requests.map((q) => packageRenditionForChannel(rendition, q.channel, {
    carrier: q.channel === "sms" ? q.carrier ?? null : null,
    social: q.channel === "social" && decide ? { platform: q.platform, account: q.account, decide } : null,
  }))
  return { rendition, packages }
}

/**
 * WHO REVIEWS A PRIVATE VIDEO PAST ITS LINK'S EXPIRY (integrator, 2026-12-08 — the PR review's finding on the private player).
 * The player admitted any seat on the tenant admin roster by its USER TYPE, so a team lead, or a broker pinned to one office,
 * holding an expired link kept watching another team's or another office's personal video. Reach is the owner's rule
 * (OC-1 to OC-4): the owner sees the tenant, an office broker their office, a team lead their team, the compliance officer
 * reviews tenant-wide, an agent their own work. This asks THAT rule — assertOverseesAgentWork, the one reach rule every
 * agent-work door asks — about THIS video's agent, from the viewer's SESSION seat. Fails closed: another tenant, no seat, a
 * refusal, or a reach that cannot be read all answer false. `oversees` is injectable for the guard only.
 */
export async function playerViewerOversees(
  svc: Svc,
  viewer: { userId: string; brokerageId: string | null; userType: string | null },
  row: { brokerageId: string; agentUserId: string | null },
  oversees?: (svc: Svc, viewer: { userId: string; brokerageId: string; userType: string | null }, owner: string | null, what: string) => Promise<{ ok: boolean }>,
): Promise<boolean> {
  if (!viewer.userId || !viewer.brokerageId || viewer.brokerageId !== row.brokerageId) return false
  const ask = oversees ?? (async (s, v, owner, what) => (await import("@/lib/auth/agent-work-oversight")).assertOverseesAgentWork(s as never, v, owner, what))
  try {
    const r = await ask(svc, { userId: viewer.userId, brokerageId: viewer.brokerageId, userType: viewer.userType }, row.agentUserId, "video")
    return r.ok === true
  } catch {
    return false
  }
}

/**
 * PURE. May this viewer watch through this player grant? A valid grant opens it for anyone holding the link — that IS the
 * capability the e-mail or text carried. An EXPIRED grant closes it for a recipient but not for review: a signed-in seat of
 * the video's OWN tenant who is its agent, or whom the reach rule admits over its agent (`overseesAgent`, from
 * playerViewerOversees above — never a user type), keeps watching. Fails closed on everything else (forged grant, a row that
 * is gone or now in another tenant, a contact that no longer matches).
 */
export function decideVideoPlayerAccess(i: {
  grant: { state: "valid" | "expired"; claim: { brokerageId: string; contactId: string | null } } | { state: "invalid" }
  row: { brokerageId: string; contactId: string | null; agentUserId: string | null } | null
  viewer: { userId: string; brokerageId: string | null; overseesAgent: boolean } | null
}): { allow: true; as: "recipient" | "reviewer" } | { allow: false; message: string } {
  if (i.grant.state === "invalid") return { allow: false, message: "This video link isn't valid. Please ask the sender for a new one." }
  const row = i.row
  if (!row || row.brokerageId !== i.grant.claim.brokerageId || (i.grant.claim.contactId && row.contactId !== i.grant.claim.contactId)) {
    return { allow: false, message: "This video is no longer available." }
  }
  const reviewer = !!i.viewer && i.viewer.brokerageId === row.brokerageId && (i.viewer.overseesAgent || (!!row.agentUserId && row.agentUserId === i.viewer.userId))
  if (i.grant.state === "valid") return { allow: true, as: reviewer ? "reviewer" : "recipient" }
  if (reviewer) return { allow: true, as: "reviewer" }
  return { allow: false, message: "This video link has expired. Please ask your agent to send you a new one." }
}

/**
 * WAVE 159 (159V) — THE FULL-PRESENTATION DOOR (accountable manager: asset_manager; the campaign orchestrator
 * delivers). Reads ONE presentation (tenant-scoped by the row's own brokerage), probes every chapter's stored file
 * through readVideoRendition, plans the whole with planFullPresentation (deck order and version, approval, brand
 * kit, call to action) and queues ONE FullListingPresentation render through the one render queue
 * (lib/remotion/registry.ts recordRenderQueued). Replay-safe: a render already queued, rendering or finished for the
 * same chapter set is reported, never queued twice. Owner-held until the composition row exists (m1355): checked
 * BEFORE anything is written. The brand and the presenter come from the chapters' own staged props — the tenant's
 * brand kit as the section render resolved it — never a default identity.
 */
export async function queueFullPresentation(
  presentationId: string,
  opts: { client?: Svc; fetchImpl?: ProbeFetch; now?: Date; frontCard?: boolean; backCard?: boolean } = {},
): Promise<{ queued: true; renderId: string } | { queued: false; state: "already" | "refused" | "owner_held" | "error"; reasons: string[]; renderId?: string }> {
  const supabase = opts.client ?? createServiceClient()
  const err = (m: string) => ({ queued: false as const, state: "error" as const, reasons: [m] })
  const { data: pres, error: pErr } = await supabase.from("listing_presentations")
    .select("id, brokerage_id, agent_user_id, contact_id, built_at, delivery_approved_at, property_address")
    .eq("id", presentationId).maybeSingle()
  if (pErr || !pres) return err(`the presentation could not be read${pErr ? `: ${pErr.message}` : ""}`)
  const p = pres as { id: string; brokerage_id: string; agent_user_id: string | null; contact_id: string | null; built_at: string | null; delivery_approved_at: string | null; property_address: string | null }
  const { data: secs, error: sErr } = await supabase.from("presentation_sections")
    .select("id, section_key, section_order, title, render_id")
    .eq("presentation_id", p.id).eq("brokerage_id", p.brokerage_id).order("section_order", { ascending: true })
  if (sErr) return err(`the presentation's chapters could not be read: ${sErr.message}`)
  const sections = (secs ?? []) as Array<{ section_key: string; section_order: number; title: string | null; render_id: string | null }>
  let brand: Record<string, unknown> | null = null, agentName = "", agentPhotoUrl: string | null = null
  let chapterCard: Record<string, unknown> | null = null
  const chapters = []
  for (const s of sections) {
    let renderedAt: string | null = null
    if (s.render_id) {
      const { data: r, error: rErr } = await supabase.from("remotion_composition_renders").select("id, brokerage_id, completed_at, input_props").eq("id", s.render_id).maybeSingle()
      if (rErr) return err(`a chapter's render could not be read: ${rErr.message}`)
      const row = r as { brokerage_id: string; completed_at: string | null; input_props: Record<string, unknown> | null } | null
      if (row && row.brokerage_id === p.brokerage_id) {
        renderedAt = row.completed_at
        const ip = row.input_props ?? {}
        if (!brand && ip.brand && typeof ip.brand === "object") brand = ip.brand as Record<string, unknown>
        if (!agentName && typeof ip.agentName === "string") agentName = ip.agentName
        if (!agentPhotoUrl && typeof ip.agentPhotoUrl === "string") agentPhotoUrl = ip.agentPhotoUrl
        if (!chapterCard && ip.thumbnail_props && typeof ip.thumbnail_props === "object") chapterCard = ip.thumbnail_props as Record<string, unknown>
      }
    }
    const rendition = s.render_id ? await readVideoRendition({ renderId: s.render_id }, { client: supabase, fetchImpl: opts.fetchImpl, now: opts.now }) : null
    chapters.push({
      sectionKey: s.section_key, order: s.section_order, title: s.title ?? s.section_key, renderId: s.render_id, renderedAt,
      rendition: rendition && rendition.playable ? { playable: true as const, durationSeconds: rendition.durationSeconds, storedUrl: rendition.storedUrl } : { playable: false as const, reason: rendition && !rendition.playable ? rendition.reason : "no video yet" },
    })
  }
  const { planFullPresentation } = await import("@/lib/video/full-presentation-composition")
  const plan = planFullPresentation({
    deck: { builtAt: p.built_at, approvedAt: p.delivery_approved_at },
    chapters,
    brandKit: brand ? { brokerageName: typeof brand.brokerageName === "string" ? brand.brokerageName : null, logoUrl: typeof brand.logoUrl === "string" ? brand.logoUrl : null } : null,
    frontCard: opts.frontCard ?? true, backCard: opts.backCard ?? true,
    cta: { headline: "Let's prepare for our meeting", line: "Next steps" },
    propertyLine: p.property_address,
  })
  if (!plan.ok) return { queued: false, state: "refused", reasons: plan.refusals }
  const chapterRenderIds = plan.chapters.map((c) => c.renderId)

  const { getComposition, recordRenderQueued } = await import("@/lib/remotion/registry")
  const composition = await getComposition("FullListingPresentation").catch(() => null)
  if (!composition || !composition.is_active) {
    return { queued: false, state: "owner_held", reasons: ["The full-presentation video is not switched on yet: its composition is not registered (owner SQL packet m1355). Nothing was queued."] }
  }
  const { data: prior, error: priorErr } = await supabase.from("remotion_composition_renders")
    .select("id, render_status, input_props").eq("brokerage_id", p.brokerage_id).eq("composition_id", "FullListingPresentation")
    .eq("entity_type", "listing_presentation").eq("entity_id", p.id).in("render_status", ["queued", "rendering", "succeeded"])
  if (priorErr) return err(`earlier full-presentation renders could not be read: ${priorErr.message}`)
  const same = ((prior ?? []) as Array<{ id: string; input_props: Record<string, unknown> | null }>).find((r) => JSON.stringify(r.input_props?.chapterRenderIds ?? null) === JSON.stringify(chapterRenderIds))
  if (same) return { queued: false, state: "already", reasons: ["This exact set of chapters is already assembled or on its way."], renderId: same.id }

  // THE WHOLE'S SHARE CARD (the poster every e-mail needs): the first chapter's card — already gated by
  // section-render through the same companionCard rule, its summary taken from released narration only — retitled
  // for the whole. Re-gated here, so a chapter that shipped with no card gives the whole none (no fixture poster).
  const { companionCard, VIDEO_COVER_THUMB } = await import("@/lib/geo/video-landing")
  const wholeCard = chapterCard ? companionCard(VIDEO_COVER_THUMB, { ...chapterCard, title: "Your listing presentation", eyebrow: "LISTING PRESENTATION" }) : null
  const queued = await recordRenderQueued({
    brokerageId: p.brokerage_id, compositionId: "FullListingPresentation", agentUserId: p.agent_user_id,
    entityType: "listing_presentation", entityId: p.id, usedDidAvatar: false, usedVoiceover: false,
    inputProps: {
      chapters: plan.chapters.map((c) => ({ title: c.title, src: c.src, durationSeconds: c.durationSeconds })),
      frontCard: plan.frontCard, backCard: plan.backCard, cta: plan.cta, agentName, agentPhotoUrl, brand,
      chapterRenderIds, chapterTimeline: plan.chapterTimeline, presentationBuiltAt: p.built_at,
      ...(wholeCard?.card ? { thumbnail_props: wholeCard.card } : {}),
    },
    scopeType: "agent", scopeId: p.agent_user_id, requestedVia: "asset_manager",
  })
  if (!queued.ok || !queued.renderId) return err(`the full presentation could not be queued: ${queued.error ?? "no id returned"}`)
  return { queued: true, renderId: queued.renderId }
}
