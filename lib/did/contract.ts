// lib/did/contract.ts
// ─────────────────────────────────────────────────────────────────────────────
// THE D-ID CONTRACT, IN ONE PLACE, VERIFIED AGAINST THE PUBLISHED API.
//
// Four surfaces call D-ID — avatar creation, the avatar poll cron, the video
// poll cron, and the inline talks/expressives client — and each had grown its
// own partial understanding of the same API. The result was the failure mode
// this OS keeps producing: a provider says something specific, and we collapse
// it into "something went wrong".
//
// Everything here is transcribed from the D-ID API reference (docs.d-id.com,
// v4.2.1), NOT from memory. The three things that reference actually says, and
// that our code did not know:
//
// 1. ERRORS ARE STRUCTURED. Every endpoint returns `{ kind, description }` with
//    documented HTTP classes: 400 (BadRequestError | InvalidFileSizeError |
//    InvalidFaceError), 401 AuthorizationError, 402 InsufficientCreditsError,
//    403 PermissionError, 451 (ImageModerationError | CelebrityRecognizedError |
//    TextModerationError | AudioModerationError). We read only `description`
//    and threw the `kind` away — so an agent who uploaded a video with no
//    detectable face, a brokerage that ran out of credits, and a headshot that
//    tripped celebrity recognition all produced the same shrug. Those are three
//    completely different things for a human to do next, and only one of them
//    is worth retrying.
//
// 2. THE STATUS VOCABULARY IS CLOSED: created | started | error | done |
//    rejected. `rejected` is a real terminal state (it is in the published
//    SceneStatus enum), which is why the poller's allow-list is correct.
//
// 3. CREATION TAKES MORE THAN A URL. POST /scenes/avatars accepts source_url,
//    consent_id, name, webhook, user_data and is_greenscreen. We sent only
//    source_url — so every avatar is unnamed in the D-ID account (a brokerage
//    with fifty agents sees fifty untitled avatars), nothing correlates the job
//    back to our row except an id we happen to store, and no webhook is
//    registered so completion depends entirely on a polling cron.
//
// PURE — no I/O, no fetch. Callers do the request; this decides what it meant.

/**
 * The closed status vocabulary.
 *
 * The published SceneStatus/ClipStatus enums are created|started|error|done|
 * rejected, but AVATAR TRAINING carries a longer lifecycle that the avatar poll
 * cron already documents from live observation: draft, validating and
 * training-started all precede `started`. They are listed here because this
 * allow-list is what decides "keep waiting" versus "terminal" — omitting a real
 * in-flight state would fail a job that was simply still training.
 */
export const DID_STATUS_IN_FLIGHT = [
  "created", "started", "processing", "pending",
  "draft", "validating", "training-started", "training",
] as const
export const DID_STATUS_TERMINAL_OK = ["done"] as const
export const DID_STATUS_TERMINAL_BAD = ["error", "rejected"] as const

export type DidStatusClass = "in_flight" | "succeeded" | "failed" | "unknown"

/**
 * Classify a job status.
 *
 * ALLOW-LIST, not deny-list. Anything unrecognized is "unknown" and must be
 * treated as TERMINAL by the caller — the previous poller continued on any
 * status it did not know, so a `rejected` job polled to timeout and then
 * reported "still processing" for something that would never finish.
 */
export function classifyDidStatus(status: string | null | undefined): DidStatusClass {
  const s = String(status ?? "").toLowerCase()
  if ((DID_STATUS_IN_FLIGHT as readonly string[]).includes(s)) return "in_flight"
  if ((DID_STATUS_TERMINAL_OK as readonly string[]).includes(s)) return "succeeded"
  if ((DID_STATUS_TERMINAL_BAD as readonly string[]).includes(s)) return "failed"
  return "unknown"
}

// ─────────────────────────────────────────────────────────────────────────────
// Errors
// ─────────────────────────────────────────────────────────────────────────────

/** The documented `kind` values. Anything else falls through to the status class. */
export type DidErrorKind =
  | "BadRequestError" | "InvalidFileSizeError" | "InvalidFaceError"
  | "AuthorizationError" | "InsufficientCreditsError" | "PermissionError"
  | "ImageModerationError" | "CelebrityRecognizedError"
  | "TextModerationError" | "AudioModerationError"
  | "NotFoundError" | "RateLimitError" | "ProviderError"

export interface DidFailure {
  kind: DidErrorKind | "UnknownError"
  /** HTTP status, when the caller had one. */
  status: number | null
  /** TRUE when retrying could plausibly succeed without a human changing something. */
  retryable: boolean
  /**
   * What the AGENT is told. Never the raw provider string — these reach a
   * human who uploaded a video and is waiting, and "InvalidFaceError" is not
   * an instruction.
   */
  userMessage: string
  /** What goes in the row / the log. Carries the provider's own words. */
  operatorMessage: string
  /** Does a human have to do something before this can ever succeed? */
  needsHumanAction: boolean
}

/**
 * Turn a D-ID error response into a decision.
 *
 * The retryable split is the point. 402 (out of credits), 451 (moderation) and
 * 400 (bad input) are things no amount of re-polling fixes — retrying them
 * burns quota and hides the real answer from the person waiting. 429 and 5xx
 * genuinely are transient.
 */
export function classifyDidError(
  httpStatus: number | null,
  body: unknown,
): DidFailure {
  const b = (body ?? {}) as { kind?: unknown; description?: unknown; message?: unknown }
  const rawKind = typeof b.kind === "string" ? b.kind : ""
  const description = typeof b.description === "string" ? b.description
    : typeof b.message === "string" ? b.message : ""
  const operator = [rawKind, description].filter(Boolean).join(": ") || `HTTP ${httpStatus ?? "?"}`

  const mk = (
    kind: DidFailure["kind"], retryable: boolean, needsHumanAction: boolean, userMessage: string,
  ): DidFailure => ({ kind, status: httpStatus, retryable, userMessage, operatorMessage: operator, needsHumanAction })

  switch (rawKind) {
    case "InvalidFaceError":
      return mk("InvalidFaceError", false, true,
        "We couldn't find a clear, single face in that video. Re-record facing the camera in even lighting, with only you in frame.")
    case "InvalidFileSizeError":
      return mk("InvalidFileSizeError", false, true,
        "That file is outside the size D-ID accepts. Try a shorter clip — around 30–90 seconds is ideal.")
    case "CelebrityRecognizedError":
      return mk("CelebrityRecognizedError", false, true,
        "Automated checks flagged this footage as a recognized public figure, so it can't be used to build an avatar. Upload footage of yourself.")
    case "ImageModerationError":
    case "AudioModerationError":
    case "TextModerationError":
      return mk(rawKind as DidErrorKind, false, true,
        "Automated content moderation rejected this submission. If you believe that's wrong, contact support for a manual review.")
    case "InsufficientCreditsError":
      // Deliberately NOT retryable: re-polling a credit exhaustion just burns
      // cron ticks while the real fix is a billing action.
      return mk("InsufficientCreditsError", false, true,
        "The video provider account is out of credits. Your admin needs to top it up before new avatars or videos can render.")
    case "PermissionError":
      return mk("PermissionError", false, true,
        "This video feature isn't enabled on the current provider plan.")
    case "AuthorizationError":
      return mk("AuthorizationError", false, true,
        "The video provider rejected our credentials. An administrator needs to check the D-ID API key.")
    case "BadRequestError":
      return mk("BadRequestError", false, true,
        "The video provider rejected the request. The source file may be an unsupported format.")
  }

  // No documented kind — fall back to the HTTP class.
  if (httpStatus === 404) return mk("NotFoundError", false, false,
    "The provider no longer has this job. Please start it again.")
  if (httpStatus === 401 || httpStatus === 403) return mk("AuthorizationError", false, true,
    "The video provider rejected our credentials or plan permissions.")
  if (httpStatus === 402) return mk("InsufficientCreditsError", false, true,
    "The video provider account is out of credits.")
  if (httpStatus === 451) return mk("ImageModerationError", false, true,
    "Automated content moderation rejected this submission.")
  if (httpStatus === 429) return mk("RateLimitError", true, false,
    "The video provider is rate-limiting us. This will retry automatically.")
  if (httpStatus !== null && httpStatus >= 500) return mk("ProviderError", true, false,
    "The video provider had a temporary problem. This will retry automatically.")

  return mk("UnknownError", httpStatus === null, false,
    "The video provider returned an unexpected response. This has been logged.")
}

/** Should a poller try this job again on the next tick? */
export function isRetryable(f: DidFailure): boolean {
  return f.retryable
}

// ─────────────────────────────────────────────────────────────────────────────
// Requests
// ─────────────────────────────────────────────────────────────────────────────

export interface ExpressAvatarRequest {
  source_url: string
  name?: string
  consent_id?: string
  webhook?: string
  user_data?: string
  is_greenscreen?: boolean
}

/**
 * The COMPLETE POST /scenes/avatars body, per the published contract.
 *
 * `user_data` is the field D-ID designed for exactly the correlation problem we
 * had: it is echoed back on both the job response AND the webhook, so a
 * completion can be matched to our row without trusting an id we stored on a
 * separate write. Capped at 1000 chars and must not be blank, per the schema.
 *
 * `name` matters operationally rather than technically — without it a brokerage
 * with fifty agents has fifty untitled avatars in the D-ID account and no way
 * to tell whose is whose when something needs support.
 */
export function buildExpressAvatarRequest(input: {
  sourceUrl: string
  /** Our agent_avatar_assets row id — travels as user_data for correlation. */
  assetId?: string | null
  agentName?: string | null
  label?: string | null
  consentId?: string | null
  webhookUrl?: string | null
  isGreenscreen?: boolean
}): ExpressAvatarRequest {
  const req: ExpressAvatarRequest = { source_url: input.sourceUrl }

  const name = [input.agentName?.trim(), input.label?.trim()].filter(Boolean).join(" — ").slice(0, 120)
  if (name) req.name = name

  if (input.consentId?.trim()) req.consent_id = input.consentId.trim()
  // Webhook must be https per the schema pattern; an http dev URL is dropped
  // rather than sent and rejected.
  if (input.webhookUrl && /^https:\/\/\S+$/.test(input.webhookUrl)) req.webhook = input.webhookUrl
  if (input.assetId) req.user_data = `asset:${input.assetId}`.slice(0, 1000)
  if (input.isGreenscreen === true) req.is_greenscreen = true

  return req
}

// ─────────────────────────────────────────────────────────────────────────────
// Transparent (keyed) presenter — wave 80C
// ─────────────────────────────────────────────────────────────────────────────

/** The three engines this repo submits to; the transparency support differs per engine. */
export type DidSubmitEngine = "talks" | "clips" | "expressives"

export interface TransparentPresenterConfig {
  /** Whether the engine can return a keyed (alpha) clip at all. */
  supported: boolean
  /** Fields to spread into the request BODY (`background`). Empty when unsupported or not wanted. */
  body: Record<string, unknown>
  /** Fields to spread into `config` (`result_format`). Empty when unsupported or not wanted. */
  config: Record<string, unknown>
  /** The container the result will come back in. */
  resultFormat: "mp4" | "webm"
  /** Why the request stays opaque, when it does. */
  fallbackReason: string | null
}

/**
 * PURE — the ONE spelling of "ask D-ID for a transparent presenter" (§6),
 * shared by lib/did/index.ts generateVideo and lib/providers/dispatch.ts.
 *
 * Transcribed from the published contract (2026-09-23):
 *   · /clips (video-sourced, Express / Premium): `background.color: false`
 *     "to use transparent background in-case of webm result format" and
 *     `config.result_format: "webm"` (D-ID client SDK ClipConfig / clip.d.ts;
 *     docs.d-id.com getclip result_format enum mp4 | mov | webm);
 *   · Videos V4 /expressives: `background: ColorBackground |
 *     ExpressiveImageBackground | TransparentBackground` (docs.d-id.com
 *     createv4video) — sent as `{ type: "transparent" }` with a webm result;
 *   · /talks (photo-sourced V2): NO transparent output is documented — the
 *     background IS the photo. The request stays opaque and the composition
 *     falls back to the ring-cropped card (remotion/components/AvatarPIP.tsx).
 *
 * COST: D-ID bills per rendered second / credit whatever the container; no
 * transparency surcharge is documented. The webm is larger on disk and
 * Remotion decodes alpha a little slower (remotion.dev/docs/offthreadvideo:
 * PNG frame extraction ~40 % slower under <OffthreadVideo transparent>; the
 * @remotion/media <Video> path needs no flag) — a render-time cost, not a
 * provider one. Verify on the first invoice; nothing here assumes it is free.
 */
export function transparentPresenterConfig(engine: DidSubmitEngine, wanted: boolean): TransparentPresenterConfig {
  if (!wanted) return { supported: engine !== "talks", body: {}, config: {}, resultFormat: "mp4", fallbackReason: null }
  switch (engine) {
    case "clips":
      return { supported: true, body: { background: { color: false } }, config: { result_format: "webm" }, resultFormat: "webm", fallbackReason: null }
    case "expressives":
      return { supported: true, body: { background: { type: "transparent" } }, config: { result_format: "webm" }, resultFormat: "webm", fallbackReason: null }
    default:
      return { supported: false, body: {}, config: {}, resultFormat: "mp4", fallbackReason: "a photo-sourced /talks render has no transparent output (the photo is the background) — the composition shows the opaque presenter card instead" }
  }
}

/** True when a hosted result URL is a webm (alpha-capable) container. PURE. */
export function isWebmResult(url: string | null | undefined): boolean {
  return typeof url === "string" && /\.webm(\?|#|$)/i.test(url)
}

/** Parse the correlation id back out of a job's user_data. */
export function assetIdFromUserData(userData: unknown): string | null {
  if (typeof userData !== "string") return null
  const m = /^asset:([0-9a-fA-F-]{36})$/.exec(userData.trim())
  return m ? m[1] : null
}

/**
 * The header that makes OUR ElevenLabs voice clones work.
 *
 * The reference is explicit: "Use your own ElevenLabs API key for TTS (IVC
 * voices only), consuming your ElevenLabs quota." Our agent voices ARE IVC
 * (instant voice clones) created in our own ElevenLabs account, so without this
 * header D-ID resolves voice_id against ITS account, where our clones do not
 * exist. Documented on /talks, /clips and /scenes alike.
 *
 * Returns {} when no key is configured, so the caller simply gets D-ID's own
 * stock voices rather than a failed request.
 */
export function externalKeyHeader(elevenLabsKey?: string | null): Record<string, string> {
  const key = (elevenLabsKey ?? process.env.ELEVENLABS_API_KEY ?? "").trim()
  if (!key) return {}
  return { "x-api-key-external": JSON.stringify({ elevenlabs: key }) }
}

// ─────────────────────────────────────────────────────────────────────────────
// Consent (pure half) — the server I/O lives in lib/did/consent.ts
// ─────────────────────────────────────────────────────────────────────────────

/** The languages D-ID accepts for a consent script. */
export const CONSENT_LANGUAGES = [
  "english", "spanish", "french", "german", "italian", "portuguese", "dutch",
  "polish", "turkish", "swedish", "indonesian", "filipino", "czech",
  "romanian", "danish", "malay", "slovak", "croatian",
] as const
export type ConsentLanguage = (typeof CONSENT_LANGUAGES)[number]

export function normalizeConsentLanguage(input?: string | null): ConsentLanguage {
  const v = (input ?? "").trim().toLowerCase()
  return (CONSENT_LANGUAGES as readonly string[]).includes(v) ? (v as ConsentLanguage) : "english"
}

/**
 * Does this avatar source require a verified consent?
 *
 * EVERY twin kind does (wave 159 round QZ, lane VT — owner: "a twin needs the provider's spoken consent first"). VIDEO is
 * a V3 Instant Avatar, the flow D-ID's consent process was built to police; a PHOTO twin is the same person's face backing
 * generated video, so it records the same passcode consent before it is built. This was `sourceType === "video"`, and the
 * twin wizard skipped the consent step for a photo twin (components/twin-wizard.tsx) — a twin made without consent. The
 * create door (app/api/did/create-avatar) refuses either kind without it, so a twin that never consented stays 'pending'
 * and twinPresenterReadiness (lib/video/media-variant-contract.ts) refuses every use of it.
 */
export function consentRequiredFor(sourceType: "photo" | "video"): boolean {
  return sourceType === "photo" || sourceType === "video"
}

/**
 * The on-screen instruction set, here so every surface says the same thing —
 * and so the capture component (a client component) can read it without
 * pulling in the server-only D-ID client.
 */
export const CONSENT_INSTRUCTIONS = [
  "Look straight at the camera in a well-lit room, with only you in frame.",
  "Read the three words on screen aloud, clearly and at a normal pace.",
  "Recording must be done here on camera — an uploaded file cannot be accepted.",
] as const

// ─────────────────────────────────────────────────────────────────────────────
// VOICE-CLONE CONSENT (pure half, wave 157 lane 157G) — the server I/O lives in lib/did/voice-consent.ts
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The consent wording VERSION a person is shown before their voice is cloned (or confirmed for a clone enrolled earlier).
 *
 * THE WORDING IS HELD UNTIL VIPAgents.ai APPROVES IT. `approval` stays "PENDING APPROVAL BY VIPAgents.ai" (the privacy notice's
 * spelling of the same label, lib/privacy/privacy-notice-evidence.ts PRIVACY_NOTICE_PENDING_LABEL; WORDING MOVED 2026-12-30, owner
 * ruling "clear the counsel wording", was "PENDING OWNER / COUNSEL APPROVAL") and every recorded consent carries wording_status
 * 'pending_owner_counsel_approval' (a stored CHECK value, m1125, kept) until the owner approves the wording — then the version is
 * bumped and `approval` set to "APPROVED". `attestation` is the plain statement of fact the person ticks (that it is their
 * own voice and they agree to its use for them); it is always shown WITH the pending label, never as final terms.
 * A consent recorded under an older version stays valid until withdrawn — re-consent on a new version is the owner's call.
 */
export const VOICE_CONSENT_WORDING = {
  version: "voice-consent-2026-11-30.pending",
  approval: "PENDING APPROVAL BY VIPAgents.ai" as "PENDING APPROVAL BY VIPAgents.ai" | "APPROVED",
  attestation: "This is my own voice, and I agree to it being used to speak on my behalf in my videos and live agent.",
}

/** The wording's shape — clients receive the wording as a PROP from their server page and name only this type (an `import type`
 *  is erased), so no browser bundle loads this module, which reads ELEVENLABS_API_KEY (wave 157, lane 157P). */
export type VoiceConsentWording = typeof VOICE_CONSENT_WORDING

/** The recorded wording_status for the current wording (m1125 CHECK vocabulary). */
export function voiceConsentWordingStatus(): "pending_owner_counsel_approval" | "approved" {
  return VOICE_CONSENT_WORDING.approval === "APPROVED" ? "approved" : "pending_owner_counsel_approval"
}

// ─────────────────────────────────────────────────────────────────────────────
// WAVE 158 (lane 158G) — WHAT A CLONED VOICE MAY BE USED FOR, AND WHAT EACH PROVIDER REQUIRES THE OWNER TO SAY
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The separately granted uses of a cloned voice. A consent names the uses its owner granted; the gate
 * (lib/did/speech-route.ts gateClonedVoice / chooseSpeechRoute) refuses any other. `live_avatar_agent` is the live D-ID
 * Agent (app/api/did/custom-llm) — a route of its own, so a grant of its own.
 */
export const CLONED_VOICE_USES = [
  "video_narration", "presentation_clips", "marketing_reels", "standalone_tts", "ai_isa_phone", "live_avatar_agent",
] as const
export type ClonedVoiceUse = (typeof CLONED_VOICE_USES)[number]

export const CLONED_VOICE_USE_LABELS: Record<ClonedVoiceUse, string> = {
  video_narration: "Video narration",
  presentation_clips: "Listing presentation clips",
  marketing_reels: "Marketing reels",
  standalone_tts: "Spoken audio on its own (briefs, voice notes, mailers)",
  ai_isa_phone: "The AI ISA's phone calls and voicemails",
  live_avatar_agent: "Your live video agent",
}

/**
 * The uses a consent recorded BEFORE wave 158 covers — read from the words its owner agreed to (VOICE_CONSENT_WORDING
 * attestation: "…to speak on my behalf in my videos and live agent"). Videos and the live agent; never standalone audio and
 * never the phone, which that wording did not mention. Such a consent must be re-confirmed with those uses ticked.
 */
export const LEGACY_CONSENT_USES: readonly ClonedVoiceUse[] = ["video_narration", "presentation_clips", "marketing_reels", "live_avatar_agent"]

/** PURE. The granted uses on a consent row: the stored list (filtered to the vocabulary), or the legacy reading. */
export function grantedVoiceUses(stored: unknown): ClonedVoiceUse[] {
  if (!Array.isArray(stored)) return [...LEGACY_CONSENT_USES]
  return stored.filter((u): u is ClonedVoiceUse => (CLONED_VOICE_USES as readonly string[]).includes(String(u)))
}

/**
 * FOUR CONSENTS ARE FOUR THINGS. None implies another — a gate that holds one never reads it as another.
 *   voice_clone_owner    — the clone's OWNER agreed their voice may speak for the named uses (agent_voice_consents).
 *   contact_opt_in       — a contact agreed to hear from the brokerage on a channel (the contact's consent records).
 *   marketing_call_tcpa  — prior express (written) consent to a marketing call in an ARTIFICIAL voice — an AI or cloned
 *                          voice on a call is one (FCC, 2024 declaratory ruling) — checked by the calling rail's TCPA gate.
 *   site_privacy         — acceptance of the site's privacy notice (privacy_acceptances).
 */
export const CONSENT_KINDS = ["voice_clone_owner", "contact_opt_in", "marketing_call_tcpa", "site_privacy"] as const
export type ConsentKind = (typeof CONSENT_KINDS)[number]
// TOMBSTONE (wave 158, integration) — `consentKindSatisfies(held, required)` stood here: `held === required`, called by no
// product path (two guards asked it 16 tautologies). SURVIVORS — the rule is held by SEPARATE GATES reading SEPARATE stores, so
// no code path ever holds one kind and is asked for another: the clone owner's consent is lib/did/speech-route.ts:472
// gateClonedVoice (agent_voice_consents only); the contact's opt-in and the marketing-call consent are
// lib/kernel/compliance/require-contact-consent.ts:536 decidePromotionalContact (the contact's own records only); the wording
// each form shows carries exactly one kind (lib/kernel/compliance/consent-component.ts CONSENT_WORDING_STORE consentKind).

/**
 * What a PROVIDER requires the voice owner to say (or confirm) before a clone, VERSIONED. Seeded ONLY from what
 * research/PROVIDER-EVIDENCE.md (Wave 158, working notes E, retrieved 2026-12-03) marks VERIFIED on the provider's own page —
 * never a universal script. Where the provider generates the challenge, the product shows THE PROVIDER'S challenge at capture
 * time and stores what was shown and the provider's own response; nothing here is a stand-in for it.
 *
 * `usableInPlatform` is the deterministic answer to "may a clone made this way speak for a tenant here": false = the path is
 * HELD, with `heldReason` (the cloned voice is refused and the permitted neutral voice speaks, labelled as such).
 */
export type ProviderChallengeKind = "fixed_statement" | "provider_generated_challenge" | "provider_attestation"
export interface VoiceCloneProviderRequirement {
  provider: "did" | "elevenlabs"
  product: "clone_voice" | "ivc" | "pvc"
  version: string
  kind: ProviderChallengeKind
  retrievedAt: string
  url: string
  /** The provider's own words, verbatim, per language — present only for a fixed statement / attestation that was VERIFIED. */
  statements: Partial<Record<string, string>>
  /** Does the provider let one account clone ANOTHER person's voice with consent? */
  delegatedCloneAllowed: boolean
  usableInPlatform: boolean
  heldReason: string | null
  /** A row recorded under an older version of this entry must be re-confirmed before it speaks. */
  supersedes: string[]
}

export const VOICE_CLONE_PROVIDER_REQUIREMENTS: readonly VoiceCloneProviderRequirement[] = [
  {
    // E1 — docs.d-id.com/reference/clonevoice: "The voice recording must contain the pronounced consent at the beginning of
    // the recording." Static, one phrase per language; only the ENGLISH row was transcribed and verified.
    provider: "did", product: "clone_voice", version: "did-clone-voice-consent-2026-12-03", kind: "fixed_statement",
    retrievedAt: "2026-12-03", url: "https://docs.d-id.com/reference/clonevoice",
    statements: {
      english: "I hereby confirm that the voice recorded is mine, or that I have all the necessary rights to submit the voice recording, and I agree to the provisions in D-ID's Terms of Use for my user submission",
    },
    // The phrase lets a submitter with "all the necessary rights" clone; THIS platform is stricter (the owner speaks it).
    delegatedCloneAllowed: true,
    usableInPlatform: true, heldReason: null, supersedes: [],
  },
  {
    // E3/E4/E5 — ElevenLabs PVC: a captcha IMAGE ElevenLabs generates per voice, read aloud by the voice owner and POSTed back.
    // "Even with their consent, you cannot clone someone else's voice": a PVC lives on the OWNER's own account and is shared.
    provider: "elevenlabs", product: "pvc", version: "elevenlabs-pvc-captcha-2026-12-03", kind: "provider_generated_challenge",
    retrievedAt: "2026-12-03", url: "https://elevenlabs.io/docs/eleven-api/guides/how-to/voices/professional-voice-cloning",
    statements: {},
    delegatedCloneAllowed: false,
    // THE ONLY PERMITTED PVC PATH: the voice owner creates and verifies it in THEIR OWN ElevenLabs account and shares it by
    // their private link. A PVC made in the platform's (or a brokerage's) account on an agent's behalf is refused with
    // DELEGATED_PVC_REFUSAL. (Whether a shared voice is usable through the recipient's API is NOT STATED by ElevenLabs — the
    // first live use is an owner-held verification.)
    usableInPlatform: true,
    heldReason: null,
    supersedes: [],
  },
  {
    // E4/E6 — ElevenLabs IVC (the clone this platform makes, POST /v1/voices/add): NO consent parameter in the API and NO spoken
    // challenge documented; the provider's requirement is to "confirm that you have the right and consent to clone the voice".
    provider: "elevenlabs", product: "ivc", version: "elevenlabs-ivc-attestation-2026-12-03", kind: "provider_attestation",
    retrievedAt: "2026-12-03", url: "https://elevenlabs.io/docs/eleven-creative/voices/voice-cloning/instant-voice-cloning",
    // VERBATIM provider words (E6). Shown as "ElevenLabs asks you to …" — never re-written into a first-person script.
    statements: { english: "confirm that you have the right and consent to clone the voice" },
    delegatedCloneAllowed: true,
    // A WEAKER EVIDENCE CLASS — a ticked "right and consent" box, no spoken check, no provider verification. Whether it is
    // enough for an agent's cloned voice here is the OWNER's decision: HELD by default (IVC_OWNER_DECISION below).
    usableInPlatform: false,
    heldReason: "an Instant Voice Clone carries only a ticked \"right and consent\" box — ElevenLabs runs no spoken check for it — and whether that is enough for an agent's cloned voice is waiting on VIPAgents.ai's decision",
    supersedes: [],
  },
]

/**
 * THE OWNER'S SWITCH for ElevenLabs Instant Voice Clones (W158-13; integrator note 2026-12-03: "held by default,
 * owner-liftable"). "held": an IVC clone — including every consent recorded before wave 158, which were all IVC — does not
 * speak; the permitted neutral voice speaks instead, labelled. "allowed": the owner/counsel accepted the attestation class,
 * and an IVC consent recorded with ElevenLabs' attestation words (or a pre-158 consent) speaks for its granted uses.
 * Changing it is a code change the owner signs; nothing in a tenant's settings can lift it.
 */
export const IVC_OWNER_DECISION = "held" as "held" | "allowed"

/** ElevenLabs' own sentence, used verbatim when a delegated Professional Voice Clone is refused (§6, E5). */
export const DELEGATED_PVC_REFUSAL = "Even with their consent, you cannot clone someone else's voice."

/** PURE. The current requirement for a provider product (null = none registered → held). */
export function providerRequirementFor(provider: string | null | undefined, product: string | null | undefined): VoiceCloneProviderRequirement | null {
  const r = VOICE_CLONE_PROVIDER_REQUIREMENTS.find((x) => x.provider === provider && x.product === product) ?? null
  if (r && r.product === "ivc" && IVC_OWNER_DECISION === "allowed") return { ...r, usableInPlatform: true, heldReason: null }
  return r
}

/** PURE. The provider's own statement for a language, or null when that language was not verified (held). */
export function providerStatementFor(req: VoiceCloneProviderRequirement, language?: string | null): string | null {
  return req.statements[(language ?? "english").trim().toLowerCase()] ?? null
}

// ─────────────────────────────────────────────────────────────────────────────
// WAVE 159 (round Y, lane Y8 — DG-02) — THE DIGITAL-TWIN GRANT: WHERE, TO WHOM AND WITH WHAT WORDS A TWIN MAY SPEAK OR APPEAR
// ─────────────────────────────────────────────────────────────────────────────
//
// ONE VOCABULARY (CLAUDE.md §6). The addendum's four PURPOSES are not a second spelling of what a voice may be used for — they
// are CLONED_VOICE_USES (above), grouped. What DG-02 adds is the REACH of a use: the CHANNEL it goes out on, the WEBSITE it is
// embedded in, the RECIPIENTS who hear it, and WHO WROTE the words. A grant (agent_voice_consents, the survivor ledger; m1406
// adds the columns) names all four, and the gate (lib/did/speech-route.ts decideCloneEligibility / checkTwinGrant) refuses any
// use outside them — at render, at call and at playback.

/** Where the twin's output goes out. `website_embed` is the only channel that also needs a named website (a domain). */
export const TWIN_CHANNELS = [
  "in_app", "client_portal", "email", "text_message", "phone_inbound", "phone_outbound", "website_embed", "social_post", "print_qr_page",
] as const
export type TwinChannel = (typeof TWIN_CHANNELS)[number]
export const TWIN_CHANNEL_LABELS: Record<TwinChannel, string> = {
  in_app: "Inside this app",
  client_portal: "Your clients' portal",
  email: "Email",
  text_message: "Text messages",
  phone_inbound: "Phone calls people make to you (customer service)",
  phone_outbound: "Phone calls placed to people (outbound calls and voicemail drops)",
  website_embed: "A chat or video widget on a website you name",
  social_post: "Social media posts",
  print_qr_page: "A page opened from a printed QR code",
}

/** Who hears or sees it — ORDERED narrowest first. A grant of a wider class covers every narrower one. */
export const TWIN_RECIPIENT_CLASSES = ["self", "own_team", "known_contacts", "leads", "public"] as const
export type TwinRecipientClass = (typeof TWIN_RECIPIENT_CLASSES)[number]
export const TWIN_RECIPIENT_CLASS_LABELS: Record<TwinRecipientClass, string> = {
  self: "Only me",
  own_team: "My own team and brokerage staff",
  known_contacts: "My existing clients and contacts",
  leads: "New leads who have not worked with me yet",
  public: "Anyone (public posts and websites)",
}

/** Who wrote the words — ORDERED most-reviewed first. Allowing words a model writes covers a template and a reviewed script. */
export const TWIN_SCRIPT_CLASSES = ["reviewed_by_person", "approved_template", "model_generated"] as const
export type TwinScriptClass = (typeof TWIN_SCRIPT_CLASSES)[number]
export const TWIN_SCRIPT_CLASS_LABELS: Record<TwinScriptClass, string> = {
  reviewed_by_person: "Only words a person has read and approved",
  approved_template: "Approved templates (fixed wording with names and details filled in)",
  model_generated: "Words the AI writes on its own, live (chat, calls)",
}

/** Where the ledger is asked. Every one of the three asks at USE time — never "it was allowed when it was queued". */
export const TWIN_USE_PHASES = ["render", "call", "playback"] as const
export type TwinUsePhase = (typeof TWIN_USE_PHASES)[number]

/**
 * THE WIDEST REACH a use may have when its caller does not say where it is going. An unlabelled caller is judged as if its output
 * reaches all of it, so a narrower grant can never be stretched by omission (the same rule as VoiceUseRequest's list form).
 * `website_embed` is never assumed: it needs a named site, so only a caller that states the channel AND the domain can reach it.
 */
export const USE_REACH: Record<ClonedVoiceUse, { channels: readonly TwinChannel[]; recipientClass: TwinRecipientClass; scriptClass: TwinScriptClass }> = {
  video_narration: { channels: ["in_app", "client_portal", "email", "text_message", "social_post"], recipientClass: "public", scriptClass: "model_generated" },
  presentation_clips: { channels: ["in_app", "client_portal", "email", "text_message"], recipientClass: "leads", scriptClass: "model_generated" },
  marketing_reels: { channels: ["social_post", "email", "text_message", "in_app"], recipientClass: "public", scriptClass: "model_generated" },
  standalone_tts: { channels: ["in_app", "client_portal", "email", "text_message", "print_qr_page"], recipientClass: "public", scriptClass: "model_generated" },
  ai_isa_phone: { channels: ["phone_inbound", "phone_outbound"], recipientClass: "leads", scriptClass: "model_generated" },
  live_avatar_agent: { channels: ["in_app", "client_portal"], recipientClass: "leads", scriptClass: "model_generated" },
}

/**
 * The addendum's four PURPOSES (DG-02), as the uses and channels they are made of — the crosswalk the grant form groups its
 * choices by. Not a second vocabulary: a grant stores uses (CLONED_VOICE_USES) and channels (TWIN_CHANNELS), never these keys.
 */
export const DG02_PURPOSES: Record<"personal_clip" | "presentation_narration" | "customer_service" | "outbound_calls", { label: string; uses: readonly ClonedVoiceUse[]; channels: readonly TwinChannel[] }> = {
  personal_clip: { label: "Personal video clips and spoken messages", uses: ["video_narration", "marketing_reels", "standalone_tts"], channels: ["in_app", "email", "text_message", "social_post", "print_qr_page"] },
  presentation_narration: { label: "Narrating listing presentations", uses: ["presentation_clips"], channels: ["in_app", "client_portal", "email", "text_message"] },
  customer_service: { label: "Answering questions (live video agent, chat widget, inbound calls)", uses: ["live_avatar_agent", "ai_isa_phone"], channels: ["in_app", "client_portal", "phone_inbound", "website_embed"] },
  outbound_calls: { label: "Outbound calls and voicemail drops", uses: ["ai_isa_phone"], channels: ["phone_outbound"] },
}

/**
 * The grant's wording VERSION. Counsel's text, not ours — the same rule as VOICE_CONSENT_WORDING: pending until approved, and a
 * grant recorded under any other version is not honored (the person grants again). `deviceNotice` is shown beside the button,
 * because the grant records the network address and device it was given from (the evidence the ledger keeps).
 */
export const TWIN_GRANT_WORDING = {
  version: "twin-grant-2026-12-09.pending",
  approval: "PENDING APPROVAL BY VIPAgents.ai" as "PENDING APPROVAL BY VIPAgents.ai" | "APPROVED",
  attestation: "This is my own voice and likeness. I allow my digital twin to speak or appear for me only on the channels, websites, audiences and kinds of script I have ticked, until the end date I set or until I withdraw it.",
  deviceNotice: "When you confirm, we keep a record of this grant: the time, your account, the network address and the device you confirmed from, and a fingerprint of exactly what you agreed to.",
}
export type TwinGrantWording = typeof TWIN_GRANT_WORDING
/** Every grant version the gate honors. A row under any other version is refused (a re-grant). */
export const TWIN_GRANT_VERSIONS: readonly string[] = [TWIN_GRANT_WORDING.version]

/**
 * THE OWNER'S SWITCH for consents recorded BEFORE the grant ledger (every row with no `twin_grant`). "honoured_within_wording":
 * such a row speaks exactly as it did before DG-02 — for its uses, on the channels those uses reach — but NEVER on a named
 * website (website_embed needs a grant that names the site). "regrant_required": no pre-ledger row speaks; every owner grants
 * again under TWIN_GRANT_WORDING. A code change the owner signs.
 */
export const PRE_LEDGER_CONSENT_DECISION = "honoured_within_wording" as "honoured_within_wording" | "regrant_required"

/** How a grant was captured. Staff may RECORD evidence (`staff_recorded_evidence`); only the person's own action grants. */
export const TWIN_GRANT_RECORDING_METHODS = ["grantor_in_app_click", "grantor_enrollment", "staff_recorded_evidence"] as const
export type TwinGrantRecordingMethod = (typeof TWIN_GRANT_RECORDING_METHODS)[number]

/** The terms one grant row carries (m1406 `twin_grant`). Everything here is part of the evidence fingerprint. */
export interface TwinGrantTerms {
  grantVersion: string
  channels: TwinChannel[]
  /** Exact website hosts (normalizeGrantDomain) — required for `website_embed`. */
  domains: string[]
  recipientClasses: TwinRecipientClass[]
  scriptClasses: TwinScriptClass[]
  /** How the grantor's identity was established at the moment of the grant. */
  identity: { method: "authenticated_session"; userId: string }
  recordingMethod: TwinGrantRecordingMethod
  /** users.id of the person who pressed the button (the grantor, or the staff member who recorded evidence). */
  recordedByUserId: string
  /** The network address and device the grant came from, recorded under TWIN_GRANT_WORDING.deviceNotice. */
  device: { ip: string | null; userAgent: string | null; noticeVersion: string }
  /** Staff-recorded evidence only: what was witnessed (a signed release, an in-person recording) — never a consent. */
  evidenceNote?: string | null
}

/** PURE. A website host as the grant stores it: lower case, no scheme / path / port / leading "www." — or null if not a host. */
export function normalizeGrantDomain(input: string | null | undefined): string | null {
  let s = String(input ?? "").trim().toLowerCase()
  if (!s) return null
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, "").split(/[/?#]/)[0].replace(/:\d+$/, "").replace(/\.$/, "").replace(/^www\./, "")
  if (!/^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(s)) return null
  return s
}

/** PURE. The terms as stored, filtered to the vocabulary (anything else is dropped, so it can only NARROW a grant). */
export function twinGrantTermsOf(raw: unknown): TwinGrantTerms | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const r = raw as Record<string, any>
  const pick = <T extends string>(xs: unknown, vocab: readonly T[]): T[] => (Array.isArray(xs) ? xs.filter((x): x is T => (vocab as readonly string[]).includes(String(x))) : [])
  const identity = r.identity && typeof r.identity === "object" && typeof r.identity.userId === "string" ? { method: "authenticated_session" as const, userId: r.identity.userId as string } : null
  if (!identity || typeof r.grantVersion !== "string" || typeof r.recordedByUserId !== "string") return null
  return {
    grantVersion: r.grantVersion,
    channels: pick(r.channels, TWIN_CHANNELS),
    domains: (Array.isArray(r.domains) ? r.domains : []).map((d: unknown) => normalizeGrantDomain(String(d))).filter((d: string | null): d is string => !!d),
    recipientClasses: pick(r.recipientClasses, TWIN_RECIPIENT_CLASSES),
    scriptClasses: pick(r.scriptClasses, TWIN_SCRIPT_CLASSES),
    identity,
    // An unknown method reads as staff evidence — the reading that can never grant (fail closed).
    recordingMethod: (TWIN_GRANT_RECORDING_METHODS as readonly string[]).includes(r.recordingMethod) ? r.recordingMethod : "staff_recorded_evidence",
    recordedByUserId: r.recordedByUserId,
    device: { ip: typeof r.device?.ip === "string" ? r.device.ip : null, userAgent: typeof r.device?.userAgent === "string" ? r.device.userAgent : null, noticeVersion: String(r.device?.noticeVersion ?? "") },
    evidenceNote: typeof r.evidenceNote === "string" ? r.evidenceNote : null,
  }
}

/** What a use is being asked for: the dimensions DG-02 judges. Omitted = the widest reach of the use (USE_REACH). */
export interface TwinUseContext {
  channel?: TwinChannel | null
  domain?: string | null
  recipientClass?: TwinRecipientClass | null
  scriptClass?: TwinScriptClass | null
  phase?: TwinUsePhase | null
}

export type TwinGrantGap = "grant_version" | "channel" | "domain" | "recipient_class" | "script_class" | "grantor"

const rankIn = <T extends string>(vocab: readonly T[], x: T) => vocab.indexOf(x)

/**
 * PURE. Does this grant cover this use, here, for these people, with these words? Every dimension the caller states is checked;
 * every one it leaves out is checked at the widest reach of the use. null = covered. `grantorUserId` is the person whose voice /
 * face it is: a grant counts only when that person's own session gave it (staff-recorded evidence never does).
 * @proofSeam scripts/wave159-y8-guard.ts calls twinGrantGap directly on fixture terms; production caller: lib/did/speech-route.ts decideCloneEligibility, checkTwinGrant.
 */
export function twinGrantGap(
  terms: TwinGrantTerms, uses: readonly ClonedVoiceUse[], ctx: TwinUseContext, grantorUserId: string | null,
): { gap: TwinGrantGap; tenantMessage: string } | null {
  if (!TWIN_GRANT_VERSIONS.includes(terms.grantVersion)) {
    return { gap: "grant_version", tenantMessage: "This twin grant was recorded under wording that has since changed, so it can't be used. The owner grants it again in Settings → Twin Studio. Nothing was rendered, sent or charged." }
  }
  if (!grantorUserId || terms.identity.userId !== grantorUserId || terms.recordedByUserId !== grantorUserId || terms.recordingMethod === "staff_recorded_evidence") {
    return { gap: "grantor", tenantMessage: "This twin grant was not given by the person whose voice or face it is (staff recorded evidence, which is not consent). The owner confirms it themselves in Settings → Twin Studio. Nothing was rendered, sent or charged." }
  }
  const channels = ctx.channel ? [ctx.channel] : [...new Set(uses.flatMap((u) => USE_REACH[u].channels))]
  const missing = channels.filter((c) => !terms.channels.includes(c))
  if (missing.length) {
    return { gap: "channel", tenantMessage: `The owner of this twin hasn't allowed it on: ${missing.map((c) => TWIN_CHANNEL_LABELS[c].toLowerCase()).join("; ")}. They can add it in Settings → Twin Studio; until then a standard AI voice is used, labelled as such, or nothing is sent. Nothing was charged.` }
  }
  if (channels.includes("website_embed")) {
    const host = normalizeGrantDomain(ctx.domain)
    if (!host || !terms.domains.includes(host)) {
      return { gap: "domain", tenantMessage: `The owner of this twin hasn't allowed it on ${host ? `the website ${host}` : "a website it can't identify"}. A twin appears only on the websites its owner named in Settings → Twin Studio. Nothing was shown or charged.` }
    }
  }
  const widest = <T extends string>(vocab: readonly T[], xs: T[], fallback: T): T => xs.sort((a, b) => rankIn(vocab, b) - rankIn(vocab, a))[0] ?? fallback
  const wantRecipients = ctx.recipientClass ?? widest(TWIN_RECIPIENT_CLASSES, uses.map((u) => USE_REACH[u].recipientClass), "public")
  if (!terms.recipientClasses.some((g) => rankIn(TWIN_RECIPIENT_CLASSES, g) >= rankIn(TWIN_RECIPIENT_CLASSES, wantRecipients))) {
    return { gap: "recipient_class", tenantMessage: `The owner of this twin hasn't allowed it to reach ${TWIN_RECIPIENT_CLASS_LABELS[wantRecipients].toLowerCase()}. They can widen it in Settings → Twin Studio. Nothing was rendered, sent or charged.` }
  }
  const wantScript = ctx.scriptClass ?? widest(TWIN_SCRIPT_CLASSES, uses.map((u) => USE_REACH[u].scriptClass), "model_generated")
  if (!terms.scriptClasses.some((g) => rankIn(TWIN_SCRIPT_CLASSES, g) >= rankIn(TWIN_SCRIPT_CLASSES, wantScript))) {
    return { gap: "script_class", tenantMessage: `The owner of this twin hasn't allowed it to say ${TWIN_SCRIPT_CLASS_LABELS[wantScript].toLowerCase()}. They can widen it in Settings → Twin Studio. Nothing was rendered, sent or charged.` }
  }
  return null
}

/**
 * PURE. The canonical text the evidence fingerprint (`evidence_sha256`, m1406) is taken over: who, whose, what, where, until
 * when, under which wording — keys sorted, arrays sorted, so the same grant always hashes the same and any change does not.
 */
export function twinGrantEvidenceText(a: {
  brokerageId: string; agentId: string | null; voiceId: string | null; likenessIds: readonly string[]; grantorUserId: string
  uses: readonly ClonedVoiceUse[]; expiresAt: string | null; consentVersion: string; terms: TwinGrantTerms; recordedAt: string
}): string {
  const sortDeep = (v: unknown): unknown => Array.isArray(v) ? v.map(sortDeep).sort((x, y) => JSON.stringify(x).localeCompare(JSON.stringify(y)))
    : v && typeof v === "object" ? Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, sortDeep((v as Record<string, unknown>)[k])])) : v ?? null
  return JSON.stringify(sortDeep({ ...a, likenessIds: [...a.likenessIds], uses: [...a.uses] }))
}
