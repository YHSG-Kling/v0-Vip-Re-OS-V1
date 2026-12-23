/**
 * lib/did/index.ts
 *
 * D-ID talking avatar video generation + ElevenLabs voice synthesis.
 *
 * Exported surface:
 *   generateVideo(params) — creates a talking-head video via the D-ID Talks API.
 *     - Full avatar mode: D-ID renders agent's photo as a talking head, voice
 *       synthesized via ElevenLabs (provider.type = "elevenlabs").
 *     - Voice-only mode (voiceOnly=true): synthesizes audio via ElevenLabs TTS,
 *       uploads to Vercel Blob, returns an audio URL instead of a video URL.
 *     - Background image: injected via D-ID config.background.source_url.
 *     - Logo watermark: composited onto D-ID output thumbnail via Sharp,
 *       AND burned into the finished video by lib/video/composite-attribution.ts
 *       (ffmpeg-static + filter_complex overlay) in the poll-did-videos cron.
 *       Public-marketing videos get the brokerage logo + attribution band;
 *       MLS-bound videos pass through clean (MLS rules forbid branding).
 *
 * B-roll and intro/outro clip compositing still require additional ffmpeg
 * filter graphs (deferred — separate from the logo overlay shipped above).
 *
 * D-ID Auth: Authorization: Basic base64(DID_API_KEY + ":")
 * API base:  https://api.d-id.com
 *
 * Polling: D-ID is async (60–180 s for a 1-minute clip). We poll up to
 * POLL_TIMEOUT_MS. On timeout the caller receives { videoId, videoUrl: null }
 * so it can enqueue a background completion check (Sprint F webhook handler).
 */

import "server-only"
// Was `import { put } from "@vercel/blob"`. Survivor:
// lib/remotion/media-host.ts#hostRenderedMedia (owner ruling — all file storage
// lives in Supabase buckets).
import { hostRenderedMedia } from "@/lib/remotion/media-host"
import { synthesizeSpeech } from "@/lib/voice/elevenlabs-tts"
import { createServiceClient } from "@/lib/supabase/service"
import { callConnector } from "@/lib/agentic-os/connector-gateway"
import { classifyDidError, externalKeyHeader, transparentPresenterConfig, DID_STATUS_IN_FLIGHT } from "./contract"
import type { ClonedVoiceUse } from "./contract"

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const DID_BASE = "https://api.d-id.com"
const POLL_INTERVAL_MS = 5_000
const POLL_TIMEOUT_MS  = 90_000   // 90 s — conservative for serverless; extend in webhook handler

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface GenerateVideoInput {
  /** The narration script (what the avatar says) */
  script: string
  /** ElevenLabs voice ID — if omitted, D-ID falls back to its default TTS */
  voiceId?: string
  /** If true, produce audio-only output (no avatar rendering) */
  voiceOnly?: boolean
  /** D-ID facial expression. Without this the avatar renders monotone.
   *  When omitted, falls back to the agent's default_expression on
   *  agent_voice_profiles (m112), then to platform default "happy" @ 0.7. */
  expression?: "happy" | "neutral" | "surprise" | "serious"
  /** 0..1 — D-ID expression intensity. Defaults to 0.7 (warm-professional). */
  expressionIntensity?: number
  /** Optional agent (users.id) — used to load agent_voice_profiles defaults
   *  for `expression`/`expressionIntensity` when caller didn't pass them. */
  agentUserId?: string
  /**
   * URL of the agent's photo used as the talking-head source, resolved by the
   * CALLER (agents.avatar_image_url / agent_voice_profiles.did_photo_url).
   * Null/omitted no longer means "use the brokerage's default" — there is no
   * brokerage default, by owner rule. With no actorId either, the render is
   * REFUSED rather than handed to D-ID's stock presenter.
   */
  avatarImageUrl?: string | null
  /** D-ID actor ID (alternative to avatarImageUrl; preferred if set) */
  actorId?: string | null
  /** Image/video URL placed behind the avatar (optional) */
  backgroundUrl?: string | null
  /** B-roll clip URLs — passed through in output metadata; ffmpeg compositing in Sprint C */
  brollUrls?: string[]
  /** Intro clip URL — passed through in output metadata; ffmpeg compositing in Sprint C */
  introUrl?: string | null
  /** Outro clip URL — passed through in output metadata; ffmpeg compositing in Sprint C */
  outroUrl?: string | null
  /** Logo/watermark URL — composited onto output video (requires ffmpeg; Sprint C) */
  logoUrl?: string | null
  /** Brokerage ID — the METERING and BUDGET scope for this render (vendor spend
   *  ledger + the monthly vendor ceiling). It no longer resolves any identity:
   *  a brokerage never supplies the face or the voice for an agent's video. */
  brokerageId: string
  /** Submit the D-ID job and return immediately (status='processing' + the talk id) WITHOUT
   *  inline-polling. For the AUTONOMOUS pipeline: the caller stamps the talk id onto an
   *  ai_video_projects row (status='generating') and the poll-did-videos cron drives completion +
   *  the avatar→composition handoff. Default false (keeps the synchronous submit+poll behavior). */
  submitOnly?: boolean
  /**
   * WAVE 80C — ask for a KEYED (transparent) presenter so Remotion composites
   * the person over the body's background / b-roll / photos instead of a
   * ring-cropped rectangle. Honoured on the V4 expressive engine (webm with
   * alpha, lib/did/contract.ts transparentPresenterConfig); a photo-sourced
   * /talks render has no transparent output and stays opaque — the result
   * says which (`transparent`). Set by the body-visual plan when a segment is
   * `avatar_pip` (planWantsKeyedPresenter), never by hand.
   */
  transparentBackground?: boolean
  /** Wave 156 (156S): ONE D-ID charge per key — a retried submit under it replays the receipt (the job id it
   *  already bought) instead of rendering and billing a second talk. Callers with a stable unit pass it. */
  idempotencyKey?: string | null
  /** Wave 156 (156S): the ONE contact this video is addressed to — hosted private (personal-videos), never public. */
  addresseeContactId?: string | null
  /**
   * Wave 159 (159V): the PURPOSE the cloned voice is spoken for. The consent an agent signs names its uses
   * (agent_voice_consents.allowed_uses, m1261), and a presentation chapter is `presentation_clips`, not
   * `video_narration`. Before this field the avatar path asked chooseSpeechRoute with no use, so every D-ID
   * render was judged as `video_narration`: a clone consented ONLY for presentation clips was refused for
   * its own chapters, and one consented ONLY for narration was spoken in a presentation it never allowed.
   * Omitted = `video_narration` (unchanged for every other caller).
   */
  voiceUse?: ClonedVoiceUse
  /**
   * Wave 159 round QZ (lane QK — Z15): WHICH AVATAR PATH this render is, for its receipt. Omitted = derived from voiceUse
   * (speech-route avatarRenderPath: `presentation_clips` → a presentation chapter, anything else → a personal video).
   */
  avatarPath?: "did_personal_video" | "slide_narrated_chapter"
}

export interface GenerateVideoResult {
  /** Permanent video (mp4) or audio (mp3) URL — null if still processing */
  videoUrl: string | null
  /** Which D-ID engine rendered it — RECORDED at submit (talks = V2 photo,
   *  expressives = V4). Pollers key off this; never guess from id shapes.
   *  Typed as DidEngine (§6, 2026-08-31, lane M4): this field used to respell
   *  the union inline, leaving the named type below with no reader. */
  engine?: DidEngine
  /** D-ID talk/clip job ID for later polling */
  videoId: string
  /** Processing status at return time */
  status: "done" | "processing" | "error"
  /** Human-readable note (e.g. "B-roll compositing deferred to Sprint C") */
  note?: string
  /** Wave 80C — whether a keyed (alpha) result was actually REQUESTED, and in which container. */
  transparent?: boolean
  resultFormat?: "mp4" | "webm"
}

// ---------------------------------------------------------------------------
// D-ID helpers
// ---------------------------------------------------------------------------

// D-ID is a PLATFORM-owned connector (one DID_API_KEY; subscribers' avatars ride as request
// params). Egress goes through the single connector-gateway. Auth = HTTP Basic base64(key + ":").
function didKey(): string {
  const key = process.env.DID_API_KEY
  if (!key) throw new Error("DID_API_KEY is not configured")
  return key
}

async function didPost(path: string, body: unknown, speech: { sendExternalKey: boolean }): Promise<{ id: string }> {
  const res = await callConnector<{ id: string }>({
    connector: "did",
    baseUrl: DID_BASE,
    path,
    method: "POST",
    auth: { style: "basic", username: didKey(), password: "" },
    // OUR ElevenLabs key ONLY when the speech route chose it (wave 157, lane 157G — lib/did/speech-route.ts). The D-ID
    // reference: x-api-key-external is "your own ElevenLabs API key for TTS (IVC voices only)", consuming OUR ElevenLabs
    // quota — a second billed account. It was sent on EVERY submit: a stock/premade voice D-ID speaks from its own
    // integrated catalogue was billed to our ElevenLabs account too, and a clone with no key configured silently fell
    // back to D-ID's stock voice. The chooser now sends the key for an owned, licensed clone only, refuses a clone with no
    // key, and the ElevenLabs characters it costs are booked as their own row below.
    headers: speech.sendExternalKey ? externalKeyHeader() : {},
    body,
  })
  if (!res.ok || !res.data) {
    // Structured, per the published contract, so a 402/451/400 is legible and
    // the caller can tell "never going to work" from "try again".
    const failure = classifyDidError(res.status ?? null, (res as { data?: unknown }).data ?? { description: res.error })
    throw new Error(`D-ID ${failure.kind}: ${failure.userMessage}`)
  }
  return res.data
}

async function didGet(path: string): Promise<Record<string, unknown>> {
  const res = await callConnector<Record<string, unknown>>({
    connector: "did",
    baseUrl: DID_BASE,
    path,
    method: "GET",
    auth: { style: "basic", username: didKey(), password: "" },
  })
  if (!res.ok || !res.data) throw new Error(`D-ID poll error (${res.status ?? "—"}): ${res.error ?? "unknown"}`)
  return res.data
}

/**
 * The statuses that mean the job is still being worked on.
 *
 * DELIBERATELY AN ALLOW-LIST, not a deny-list of terminal states. The previous
 * loop continued on anything that was not exactly "done" or "error", so ANY
 * status this code does not know about — a rejection, a moderation block, a
 * cancellation, whatever the provider adds next — polled silently to the
 * timeout and then reported "still processing" for a job that would never
 * finish. Inverting it means an unrecognised status is surfaced immediately,
 * with its own name in the message, which is correct whatever the provider's
 * vocabulary turns out to be.
 */
const DID_IN_FLIGHT_STATUSES = new Set<string>(DID_STATUS_IN_FLIGHT)

/** Which endpoint holds a given job — known at SUBMIT time, never guessed. */
export type DidEngine = "talks" | "expressives"

/**
 * Poll until the job reaches a terminal state, or the deadline passes.
 * Returns null ONLY on timeout (genuinely still processing).
 *
 * The engine is a PARAMETER because the caller already knows it: generateVideo
 * computes it from the avatar id and returns it, and the poll cron records it
 * on the row as provider_metadata.mode. The old code threw that away and
 * probed — `try { GET /talks/id } catch { GET /expressives/id }` — which is
 * wrong in both directions: a transient 5xx or a rate-limit on /talks diverted
 * a healthy talks job to /expressives, where it 404s, and the 404 surfaced as
 * "D-ID poll failed" on a render that was fine.
 */
async function pollUntilDone(talkId: string, engine: DidEngine): Promise<string | null> {
  const deadline = Date.now() + POLL_TIMEOUT_MS
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS))
    const data = await didGet(`/${engine}/${talkId}`)
    const status = String(data.status ?? "")
    if (status === "done") {
      return (data.result_url as string) ?? null
    }
    if (DID_IN_FLIGHT_STATUSES.has(status)) continue
    // Terminal, and not success. "error" carries a description; anything else
    // is named verbatim so an unhandled provider state is legible rather than
    // silently indistinguishable from a slow render.
    throw new Error(
      status === "error"
        ? `D-ID ${engine} failed: ${String(data.error ?? "unknown error")}`
        : `D-ID ${engine} ended in status "${status || "(none)"}": ${String(data.error ?? "no description")}`,
    )
  }
  return null // timed out — still processing
}

// ---------------------------------------------------------------------------
// Avatar source resolution
// ---------------------------------------------------------------------------

/**
 * WHOSE FACE. Exactly two answers, both from the caller: the actor id the caller
 * resolved, or the photo the caller resolved. There is no third answer.
 *
 * There used to be two more, and both were wrong for the same reason.
 *
 *   · A BROKERAGE FALLBACK — brokerages.did_actor_id / did_avatar_url. Against
 *     the owner's rule that every user sets up their own avatar with no fallback
 *     to the brokerage, and dead besides: those columns were added by a schema
 *     reconciliation script and have NO writer anywhere in the app and no UI, so
 *     nothing could ever populate them. Live check: 0 of 2 brokerages had either
 *     set. The branch existed only to be skipped.
 *
 *   · AN "ULTIMATE FALLBACK" of returning {} and letting the request go out with
 *     neither actor_id nor source_url — which does not mean "no video". It means
 *     D-ID RENDERS WITH ITS OWN DEFAULT PRESENTER: a stock stranger. The job
 *     succeeded, the poller marked it done, and a contact received a talking-head
 *     video of someone who has never worked at the brokerage, under their agent's
 *     name. Nothing in the pipeline could tell that apart from a real render.
 *
 * That is the whole defect class in one branch — the OS collects the intent
 * (this agent's twin) and silently ships something else. Now the absence of a
 * face is a refusal the caller can act on, not a stranger.
 */
async function resolveAvatarSource(
  input: Pick<GenerateVideoInput, "avatarImageUrl" | "actorId">
): Promise<{ sourceUrl?: string; actorId?: string }> {
  if (input.actorId) return { actorId: input.actorId }
  if (input.avatarImageUrl) return { sourceUrl: input.avatarImageUrl }
  return {}
}

// ---------------------------------------------------------------------------
// Voice-only path — ElevenLabs TTS → Vercel Blob
// ---------------------------------------------------------------------------

async function generateAudioOnly(
  input: GenerateVideoInput
): Promise<GenerateVideoResult> {
  // MODEL + PACING + TENANT through the same three the avatar path below
  // uses (lane 77C): this leg named no model (so it rode the primitive's old
  // monolingual_v1 default), applied no natural-pause markup, and passed no
  // brokerageId — so its ElevenLabs characters were never metered to the
  // tenant while the sibling avatar path's were.
  // WHOSE VOICE (wave 157, lane 157G): the same ownership rule as the avatar path — a clone must be this tenant's and
  // licensed; no voice named for a speaker WITH a clone speaks in that clone, never the platform fallback voice.
  const { resolveVoiceOwnership, chooseSpeechRoute } = await import("./speech-route")
  const owned = await resolveVoiceOwnership(createServiceClient(), { voiceId: input.voiceId ?? null, speakerUserId: input.agentUserId ?? null, tenantId: input.brokerageId || null })
  const speech = chooseSpeechRoute({ voice: owned, tenantId: input.brokerageId || null, speakerUserId: input.agentUserId ?? null, elevenLabsKeyConfigured: !!(process.env.ELEVENLABS_API_KEY ?? "").trim(), didConfigured: true, needsAudioFile: true })
  if (!speech.ok) return { videoId: "", videoUrl: null, status: "error", note: speech.tenantMessage }
  const { elevenLabsModelForLane, withNaturalPauses } = await import("@/lib/video/realism-profile")
  const audioModel = elevenLabsModelForLane("api_voiceover")
  const ttsResult = await synthesizeSpeech({
    text: withNaturalPauses(input.script, audioModel),
    voiceId: speech.voiceId ?? input.voiceId ?? null,
    modelId: audioModel,
    brokerageId: input.brokerageId,
    voiceUse: "video_narration", speakerUserId: input.agentUserId ?? null, // wave 158 (158G)
  })

  if (!ttsResult.success || !ttsResult.audioBuffer) {
    return {
      videoId: `audio-failed-${Date.now()}`,
      videoUrl: null,
      status: "error",
      note: ttsResult.error ?? "ElevenLabs synthesis failed",
    }
  }

  // `video-assets` (public): D-ID fetches this MP3 by URL with no session of
  // ours, so a signed URL would expire mid-job.
  const slug = Math.random().toString(36).slice(2, 9)
  const audioUrl = await hostRenderedMedia(
    createServiceClient(),
    `workflow-audio/${slug}.mp3`,
    ttsResult.audioBuffer,
    "audio/mpeg",
  )

  return {
    videoId: `audio-${slug}`,
    videoUrl: audioUrl,
    status: "done",
    note: "Voice-only mode — audio file (no avatar rendering)",
  }
}

// ---------------------------------------------------------------------------
// Main export
// ---------------------------------------------------------------------------

/**
 * Generate a talking-head video via D-ID + ElevenLabs.
 *
 * Returns immediately with `status: "processing"` and a `videoId` if the
 * D-ID job does not complete within POLL_TIMEOUT_MS. The caller (video.ts
 * adapter) stores `videoId` in step_outputs so a Sprint F webhook handler
 * can finalize the result asynchronously.
 */
export async function generateVideo(
  input: GenerateVideoInput
): Promise<GenerateVideoResult> {
  // Voice-only path — skip D-ID rendering entirely
  if (input.voiceOnly) {
    return generateAudioOnly(input)
  }

  const notes: string[] = []
  if ((input.brollUrls?.length ?? 0) > 0) {
    // Applied post-render in the poll-did-videos cron via
    // compositeBrollCutaways() — timed full-frame cutaways while the
    // voice-over continues; the row carries them in b_roll_urls.
    notes.push("B-roll cutaways applied post-render by compositeBrollCutaways()")
  }
  if (input.introUrl || input.outroUrl) {
    // Applied post-render via concatIntroOutro() off the row's
    // intro_video_url / outro_video_url columns.
    notes.push("Intro/outro applied post-render by concatIntroOutro()")
  }
  if (input.logoUrl) {
    // Logo + attribution band overlay runs in the poll-did-videos cron via
    // lib/video/composite-attribution.ts. No deferral needed here.
    notes.push("Logo overlay applied post-render by compositeVideoAttribution()")
  }

  // ---------------------------------------------------------------------------
  // 1. Build D-ID /talks request body
  // ---------------------------------------------------------------------------

  const avatarSrc = await resolveAvatarSource(input)

  // NO FACE → NO RENDER. Refused here, before the budget gate and before a
  // single provider call, because a D-ID submit with neither actor_id nor
  // source_url does not fail — it renders a stock stranger and reports success.
  // Callers that legitimately have no face already have a path for it: pass
  // voiceOnly (partners-meeting does exactly this, degrading to audio), or
  // handle the error and degrade to a memo. Every caller already branches on
  // status === "error" / a null videoUrl, so this reaches them as a real
  // instruction instead of a silent substitution.
  if (!avatarSrc.actorId && !avatarSrc.sourceUrl) {
    return {
      videoId: "",
      videoUrl: null,
      status: "error",
      note:
        "No avatar to render with — this agent has no D-ID twin or photo configured. " +
        "Set one up in Settings → Voice & Avatar, or request voice-only output.",
    }
  }

  // agents.id, resolved once and reused below for the expression default AND
  // the consent gate (was previously resolved only inside the expression
  // branch, so the consent check below had no identity to check against).
  const svc = createServiceClient()
  let agentRecordId: string | null = null
  if (input.agentUserId) {
    try {
      const { resolveUserIdToAgentRecord } = await import("@/lib/kernel/agent-identity-resolver")
      agentRecordId = await resolveUserIdToAgentRecord(input.agentUserId, input.brokerageId)
    } catch { /* best-effort — treated as "no identity" below, which fails closed */ }
  }

  // ── VIDEO-SOURCED AVATAR CONSENT GATE (wave 72D — see lib/did/avatar-
  // consent-gate.ts's header for the full gap this closes) ──────────────────
  // A no-op for a resolved actor_id/V4 avatar_id (those passed
  // app/api/did/create-avatar's own consent gate when minted); it fires when
  // `avatarSrc.sourceUrl` is a video, or (round QZ) a photo that is one of the
  // speaking agent's stored faces, AND this agent has no verified
  // `agent_did_consents` row. A generated or stock headshot is not asked. Refused with the SAME
  // "needs_consent" shape app/api/did/create-avatar already returns, so a
  // caller that already understands that contract (or the generic
  // status==="error" branch every caller here has) handles it correctly.
  if (avatarSrc.sourceUrl) {
    const { requireConsentForVideoAvatarSource } = await import("./avatar-consent-gate")
    // The tenant too (lane MD2d, P0-2): a photo that is ANY agent of this tenant's stored face needs THAT agent's standing consent.
    const consentCheck = await requireConsentForVideoAvatarSource(svc, agentRecordId, avatarSrc.sourceUrl, { speakerNamed: !!input.agentUserId, tenantId: input.brokerageId || null })
    if (!consentCheck.ok) {
      return { videoId: "", videoUrl: null, status: "error", note: consentCheck.refusal.message }
    }
  }

  // ── WHOSE FACE, WHOSE VOICE, WHICH ACCOUNT PAYS (wave 157, lane 157G — lib/did/speech-route.ts) ─────────────────────
  // Both are refused here, BEFORE the budget gate and before any provider call. Every tenant's avatars and voice clones
  // live in the ONE platform D-ID / ElevenLabs account, so an id a caller hands in could be another tenant's agent.
  const { resolveVoiceOwnership, resolveLikenessOwnership, chooseSpeechRoute, speechReceiptPlan, avatarRenderPath, stampSpeechPlan, planBooks } = await import("./speech-route")
  const tenantId = input.brokerageId || null
  // WAVE 159 round QZ (lane QK — Z15/Z16): the FACE is judged for the same use as the voice. Before, the face was always asked as
  // `video_narration`, so a presentation chapter rendered a face whose grant covered personal videos only, and refused one granted
  // for presentation clips only — the voice was asked the right question (159V) and the face the wrong one.
  const renderUse = input.voiceUse ?? "video_narration"
  if (avatarSrc.actorId) {
    const likeness = await resolveLikenessOwnership(svc, { actorId: avatarSrc.actorId, tenantId, speakerUserId: input.agentUserId ?? null, use: renderUse })
    if (!likeness.ok) return { videoId: "", videoUrl: null, status: "error", note: likeness.tenantMessage }
  }
  const voiceOwnership = await resolveVoiceOwnership(svc, { voiceId: input.voiceId ?? null, speakerUserId: input.agentUserId ?? null, tenantId })
  const speech = chooseSpeechRoute({
    voice: voiceOwnership, tenantId, speakerUserId: input.agentUserId ?? null,
    use: input.voiceUse ?? "video_narration",
    elevenLabsKeyConfigured: !!(process.env.ELEVENLABS_API_KEY ?? "").trim(), didConfigured: !!(process.env.DID_API_KEY ?? "").trim(),
    // A text script: D-ID speaks it, so no hosted narration file is needed on this path.
    needsAudioFile: false,
  })
  if (!speech.ok) return { videoId: "", videoUrl: null, status: "error", note: speech.tenantMessage }
  // THE RECEIPT PLAN FOR THIS PATH (round QZ, lane QK — Z15): what this render's receipt says it is, and which voice rows it books.
  const avatarPath = input.avatarPath ?? avatarRenderPath(input.voiceUse)
  const speechPlan = speechReceiptPlan(avatarPath, { route: speech.route, avatar: true })
  const bookVoiceViaDid = planBooks(speechPlan, "video.did.render", "elevenlabs")
  // One rule, two readers: the header that hands D-ID our key and the row that books its characters must agree. If they ever
  // disagree nothing is sent (fail closed) — a key handed over with no row is unbilled spend; a row with no key is a false charge.
  if (bookVoiceViaDid !== speech.sendExternalKey) {
    return { videoId: "", videoUrl: null, status: "error", note: "This video's voice and its billing did not agree, so nothing was rendered or charged. Please try again, or contact support if it keeps happening." }
  }

  // ── ELEVENLABS MODEL + PACING (wave 72D realism parity) ────────────────────
  // lib/providers/dispatch.ts's outreach-email avatar path already upgraded to
  // elevenLabsModelForLane("avatar_narration", …) + withNaturalPauses (wave
  // 57) and ELEVENLABS_REALISM_VOICE_SETTINGS (wave 55) — this function (the
  // Director/autonomous render pipeline every other avatar-video call site
  // funnels through: partners-meeting, assistant-starter, the workflow video
  // adapter, avatar-track-submit, director-reel-render) had none of the
  // three: `voice_config` was still ElevenLabs' bare API defaults
  // (`stability: 0.5, similarity_boost: 0.75`, no `style`, no
  // `use_speaker_boost`), no `model_id` was ever sent (D-ID's ElevenLabs
  // integration fell back to whatever its own default model is, never eleven_v3),
  // and no natural-pause markup was applied. Same §6 "one vocabulary,
  // one constant" defect the realism-profile.ts header describes for the
  // stability/similarity_boost pair specifically — this closes it for the
  // pipeline that actually carries the most avatar-video volume.
  // `withNaturalPauses` only touches the copy of the script sent to D-ID's
  // TTS provider here; it never reaches a caption consumer because this
  // function returns no script text to its callers (GenerateVideoResult has
  // no script field) — same safety argument dispatch.ts's own wave-57 comment
  // makes for its call.
  const {
    elevenLabsModelForLane, withNaturalPauses,
    ELEVENLABS_REALISM_VOICE_SETTINGS, ELEVENLABS_TEXT_NORMALIZATION,
    DID_TALK_REALISM_CONFIG,
  } = await import("@/lib/video/realism-profile")
  const avatarTtsModel = elevenLabsModelForLane("avatar_narration")
  const pacedScript = withNaturalPauses(input.script, avatarTtsModel)

  const scriptBlock: Record<string, unknown> = {
    type: "text",
    input: pacedScript,
    ssml: false,
  }

  if (speech.voiceId) {
    scriptBlock.provider = {
      type: "elevenlabs",
      voice_id: speech.voiceId,
      model_id: avatarTtsModel,
      voice_config: ELEVENLABS_REALISM_VOICE_SETTINGS,
      apply_text_normalization: ELEVENLABS_TEXT_NORMALIZATION,
    }
  }

  // Resolve facial expression — caller > agent profile > SCRIPT-INFERRED
  // sentiment > platform default. agent_voice_profiles.agent_id FKs to
  // agents(id); agentRecordId was resolved above.
  //
  // WAVE 61 REALISM FIX — the SCRIPT-INFERRED rung. Before this, an agent
  // with no `default_expression` saved got a hardcoded "happy" for every
  // render regardless of what the script actually said — a price-drop
  // announcement and a closing-day celebration wore the identical avatar
  // expression. `inferScriptSentiment` (lib/video/realism-profile.ts) reads
  // the ACTUAL narration and only runs when neither the caller nor the
  // agent's own saved preference chose one — an explicit choice at either
  // level is never second-guessed.
  const { inferScriptSentiment } = await import("@/lib/video/realism-profile")
  let expression: string = input.expression ?? inferScriptSentiment(input.script)
  let intensity: number  = input.expressionIntensity ?? 0.7
  if (!input.expression && agentRecordId) {
    try {
      const { data: prof } = await svc
        .from("agent_voice_profiles")
        .select("default_expression, expression_intensity")
        .eq("agent_id", agentRecordId)
        .maybeSingle()
      if (prof?.default_expression) expression = prof.default_expression as string
      if (prof?.expression_intensity != null) intensity = Number(prof.expression_intensity)
    } catch { /* best-effort — keep defaults */ }
  }

  // REALISM PARITY (wave 72D): DID_TALK_REALISM_CONFIG is the ONE tuned
  // TalksConfig base (stitch/fluent/pad_audio/result_format — see
  // lib/video/realism-profile.ts's header for the research) that
  // lib/providers/dispatch.ts already spreads into BOTH of its D-ID branches.
  // This function spread only `result_format` + `stitch` inline and never
  // `fluent` (removes the jump-cut at the loop point) or `pad_audio` (settles
  // the mouth before the clip ends instead of freezing mid-viseme) — the same
  // "two different answers to the same realism concern" §6 defect the
  // dispatch.ts header describes, just between files instead of within one.
  const config: Record<string, unknown> = {
    ...DID_TALK_REALISM_CONFIG,
    driver_expressions: {
      expressions: [{ start_frame: 0, expression, intensity }],
    },
  }

  if (input.backgroundUrl) {
    config.background = {
      source_url: input.backgroundUrl,
    }
  }

  const bodyBase: Record<string, unknown> = {
    script: scriptBlock,
    config,
  }

  // Actor vs source_url. One of the two is guaranteed present — the no-face case
  // returned above, because "neither" is the branch where D-ID substitutes its
  // own default presenter and nothing downstream can tell.
  if (avatarSrc.actorId) {
    bodyBase.actor_id = avatarSrc.actorId
  } else {
    bodyBase.source_url = avatarSrc.sourceUrl
  }

  // ---------------------------------------------------------------------------
  // 2. Submit the D-ID job
  // ---------------------------------------------------------------------------

  // THE PAID DOOR (wave 156, lane 156S) — lib/vendor-governance/paid-egress.ts runPaidEgress: the vendor budget
  // BEFORE the submit (auto-pause when the brokerage is over its monthly platform-vendor ceiling), an action receipt,
  // and the spend (D-ID bills per submitted talk render) booked only once the submit succeeded, under the caller's
  // idempotency key — a retried submit replays the job it already bought.
  const { runPaidEgress } = await import("@/lib/vendor-governance/paid-egress")
  const { estimatePlatformVendorCost } = await import("@/lib/vendor-governance/meter-vendor")

  // V4 EXPRESSIVE (owner rule: personalized avatar video rides D-ID's newest
  // engine when the avatar supports it). Expressive avatar ids carry "@avt_"
  // (e.g. "public_amber_casual@avt_..."); those submit to /expressives with
  // avatar_id + a sentiment mapped from the resolved expression — the
  // diffusion engine aligns tone to the message. Photo-derived avatars keep
  // the proven /talks path with driver_expressions. One submit, two engines,
  // zero drift for callers.
  const isV4Expressive = typeof avatarSrc.actorId === "string" && avatarSrc.actorId.includes("@avt_")
  // WAVE 80C — the keyed presenter, ONE spelling (lib/did/contract.ts). The
  // plan asked for a PiP; V4 returns a webm with alpha, /talks cannot and the
  // reason rides the result so the caller records the fallback honestly.
  const keyed = transparentPresenterConfig(isV4Expressive ? "expressives" : "talks", input.transparentBackground === true)
  let talkId: string
  let paid: import("@/lib/vendor-governance/paid-egress").PaidEgressResult<{ id: string }>
  // ONE CHARGE PER SEPARATELY BILLED CALL (wave 157, 157G). The integrated route books the D-ID render and nothing else.
  // The external-key route ALSO consumes OUR ElevenLabs characters (D-ID calls ElevenLabs with our key): the budget is
  // asked for both before the submit, the D-ID row carries the render only, and the ElevenLabs characters get their own
  // row after the submit is accepted — under their own key, so a replay books neither again.
  const didCostUsd = estimatePlatformVendorCost("did", 1)
  const speechHeaders = { sendExternalKey: speech.sendExternalKey }
  const viaDidChars = bookVoiceViaDid ? pacedScript.length : 0
  const viaDidCostUsd = viaDidChars > 0 ? estimatePlatformVendorCost("elevenlabs", viaDidChars) : 0
  try {
    paid = await runPaidEgress<{ id: string }>({
      brokerageId: input.brokerageId || null, vendor: "did", usageType: "video_render", action: "video.did.render",
      estimatedCostUsd: didCostUsd + viaDidCostUsd, units: 1,
      // A DISTINCT RECEIPT PER PATH (round QZ, Z15): a presentation chapter's render is its own subject, and every receipt carries
      // the plan it was booked under (avatar_path, the planned receipts, the voice provider and the voice charges — never above 1).
      subject: { type: avatarPath === "slide_narrated_chapter" ? "presentation_chapter_talk" : "did_talk", id: null, ref: isV4Expressive ? "expressives" : "talks" },
      actor: input.agentUserId ? { type: "user", userId: input.agentUserId } : { type: "system" },
      idempotencyKey: input.idempotencyKey ?? null, systemSource: "video_generation",
      metadata: { speech_route: speech.route, billed_operations: speech.billedOperations.map((o) => `${o.vendor}:${o.via}`), plan_terms: speech.planTerms, ...stampSpeechPlan(speechPlan), voice_use: renderUse, ...(input.addresseeContactId ? { addressee_contact_id: input.addresseeContactId } : {}) },
    }, () => {
      if (isV4Expressive) {
        const sentimentFor: Record<string, string> = { happy: "happy", neutral: "neutral", serious: "serious", surprise: "surprise" }
        return didPost("/expressives", {
          avatar_id: avatarSrc.actorId,
          script: scriptBlock,
          sentiment_id: sentimentFor[expression] ?? "neutral",
          ...keyed.body,
          config: { result_format: "mp4", ...keyed.config },
        }, speechHeaders)
      }
      return didPost("/talks", bodyBase, speechHeaders)
    }, (created) => ({ ok: !!created?.id, providerRef: created?.id ?? null, costUsd: didCostUsd }))
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    throw new Error(`D-ID submit failed: ${msg}`)
  }
  if (!paid.ran) {
    if (paid.reason === "budget_refused") {
      throw new Error(`Vendor budget exceeded — D-ID render paused ($${paid.budget.spent}/$${paid.budget.budget})`)
    }
    // A REPLAY of a submit already bought under this key: continue on THAT job, never a second charge.
    if (!paid.providerRef) throw new Error(`D-ID submit not repeated: ${paid.detail}`)
    talkId = paid.providerRef
  } else {
    talkId = paid.result.id
    if (bookVoiceViaDid && viaDidChars > 0) {
      // The SECOND billed account on this route — booked once, only for a submit that ran and was accepted, never on a
      // replay (paid.ran is false there) and never on a route whose plan names no voice row (the integrated route, cached audio).
      const { meterVendorSpend } = await import("@/lib/vendor-governance/meter-vendor")
      const booked = await meterVendorSpend({
        vendorName: "elevenlabs", usageType: "voice_tts_via_did", cost: viaDidCostUsd, unitCount: viaDidChars,
        brokerageId: input.brokerageId || null, platformPaid: !input.brokerageId,
        idempotencyKey: `${input.idempotencyKey?.trim() || `did_talk:${talkId}`}:elevenlabs_via_did`,
        systemSource: "video_generation",
        metadata: {
          // Z15 (wave 159 Dec 23, lane MD): the row names the plan receipt it IS — `video.did.render:elevenlabs`, the voice charge
          // booked on the render (planBooks above) — so the booked set can be held to the plan. It was the one plan row with no
          // action, and read as an unplanned voice charge (test:wave159-qk "Z15 PLAN-EXACT").
          action: "video.did.render",
          via: "did_x_api_key_external", did_job: talkId, speech_route: speech.route, voice_id: speech.voiceId, ...stampSpeechPlan(speechPlan),
          evidence: "D-ID accepted a submit carrying x-api-key-external; per the D-ID reference it consumes our ElevenLabs quota",
          invoice_verified: false,
        },
      })
      if (!booked) console.error(`[D-ID] the ElevenLabs characters behind ${talkId} (external key) were not booked`)
    }
  }

  // ---------------------------------------------------------------------------
  // 3. Poll for completion (skipped in submitOnly mode — the async pipeline drives it)
  // ---------------------------------------------------------------------------

  if (keyed.fallbackReason) notes.push(`keyed presenter requested but ${keyed.fallbackReason}`)
  if (input.submitOnly) {
    return {
      videoId: talkId,
      videoUrl: null,
      status: "processing",
      engine: isV4Expressive ? "expressives" : "talks",
      transparent: keyed.resultFormat === "webm",
      resultFormat: keyed.resultFormat,
      note: [notes.length ? notes.join("; ") : undefined, `D-ID job ${talkId} submitted — poll-did-videos will complete it`].filter(Boolean).join("; "),
    }
  }

  let videoUrl: string | null = null
  try {
    videoUrl = await pollUntilDone(talkId, isV4Expressive ? "expressives" : "talks")
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    throw new Error(`D-ID poll failed: ${msg}`)
  }

  const note = notes.length > 0 ? notes.join("; ") : undefined

  if (videoUrl) {
    // D-ID returns a SIGNED URL that expires in ~24h. The bytes are pulled and
    // re-hosted in our own Supabase bucket so a downstream
    // {{step_N.video_url}} reference still resolves weeks later.
    //
    // ── WHY THE FALLBACK IS GONE ────────────────────────────────────────────
    // This ended with
    //
    //     } catch { /* fall through with D-ID URL — better than nothing */ }
    //     return { videoId: talkId, videoUrl, status: "done", … }
    //
    // …which returned the VENDOR URL with status "done" whenever the download
    // or the re-host failed. It is the same shape lib/remotion/media-host.ts
    // deleted from its own body on the owner's ruling that all file storage
    // lives in Supabase buckets, and it fails the same way: the caller records
    // a completed step whose video_url dies tomorrow, and no error is ever
    // raised, so a broken bucket is indistinguishable from success for exactly
    // as long as the vendor's signature lasts. "Better than nothing" is the
    // claim that cannot be checked — a link that 403s next week is worse than a
    // job the caller knows is unfinished, because only the second one gets
    // retried.
    //
    // The D-ID job is NOT lost by refusing here: `talkId` is returned either
    // way, and "processing" is the status this function already uses to say
    // "the render exists, ask again" — app/api/cron/poll-did-videos is the
    // async finalizer that completes it, and it re-hosts too.
    const dl = await callConnector<Buffer>({
      connector: "asset-download", baseUrl: "", path: "", url: videoUrl,
      method: "GET", auth: { style: "none" }, responseType: "arraybuffer", timeoutMs: 60_000,
    })
    if (dl.ok && dl.data) {
      try {
        const bytes = dl.data
        const { hostRenderedMedia, renderHostBucketFor } = await import("@/lib/remotion/media-host")
        // Wave 80C — a keyed (webm/alpha) result is hosted AS webm; naming it
        // .mp4 would strip nothing but would lie to every player and to
        // isWebmResult (lib/did/contract.ts), which is how the composition
        // knows to composite instead of ring-crop.
        const ext = keyed.resultFormat === "webm" ? "webm" : "mp4"
        // PERSONAL VIDEO PRIVACY (wave 156, lane 156S): a video addressed to ONE contact is hosted where the wave 146
        // survivor hosts every such video — the PRIVATE personal-videos bucket (renderHostBucketFor, the same rule the
        // poller / coordinator / re-host sweep use), so its stored value is a reference, never a public URL.
        const hosted = await hostRenderedMedia(createServiceClient(), `workflow-video/${talkId}.${ext}`, bytes, `video/${ext}`, renderHostBucketFor({ contact_id: input.addresseeContactId ?? null }))
        return { videoId: talkId, videoUrl: hosted, status: "done", engine: isV4Expressive ? "expressives" : "talks", transparent: keyed.resultFormat === "webm", resultFormat: keyed.resultFormat, note }
      } catch (hostErr: unknown) {
        const msg = hostErr instanceof Error ? hostErr.message : String(hostErr)
        return {
          videoId: talkId,
          videoUrl: null,
          status: "processing",
          engine: isV4Expressive ? "expressives" : "talks",
          note: [note, `D-ID job ${talkId} rendered but could not be stored in our bucket (${msg}) — poll-did-videos will retry the download`]
            .filter(Boolean).join("; "),
        }
      }
    }
    return {
      videoId: talkId,
      videoUrl: null,
      status: "processing",
      engine: isV4Expressive ? "expressives" : "talks",
      note: [note, `D-ID job ${talkId} rendered but its bytes could not be downloaded (${dl.error ?? `status ${dl.status}`}) — poll-did-videos will retry`]
        .filter(Boolean).join("; "),
    }
  }

  // Timed out — return partial result so caller can record and continue
  return {
    videoId: talkId,
    videoUrl: null,
    status: "processing",
    note: [note, `D-ID job ${talkId} still processing — poll for completion`]
      .filter(Boolean)
      .join("; "),
  }
}
