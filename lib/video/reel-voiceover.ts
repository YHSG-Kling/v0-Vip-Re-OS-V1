// lib/video/reel-voiceover.ts
// ─────────────────────────────────────────────────────────────────────────────
// QUEUE-TIME NARRATION for the reels (owner rule: voice on every video).
// One helper, every producer: synthesize the script through the canonical
// ElevenLabs primitive (the assistant's voice for internal reports, the
// agent's clone for contact-facing — the SAME voice ids the phone lane
// speaks with), host the mp3 on SUPABASE STORAGE, and return the URL the
// render coordinator muxes over the video (voiceover-mixer, before music).
//
// WORD-SYNCED CAPTIONS: the timestamped TTS path is PREFERRED — it returns
// the same mp3 plus per-character alignment, which buildCaptionPlan turns
// into word-accurate cues for the composition's CaptionLayer. Any failure
// falls back to plain synthesis (captions then even-distribute honestly).
// Best-effort at every step: no voice / TTS down / upload failure → null —
// the video ships silent rather than blocked or faked.
//
// ── REUSED, NOT RE-SYNTHESIZED (m310) ───────────────────────────────────────
// This used to synthesize on EVERY call and host the clip under a path ending
// in a fresh millisecond stamp, so the same script in the same voice cost a
// fresh paid ElevenLabs synthesis, a fresh stored object, and — the part that
// mattered structurally — a fresh URL every single time. voiceover_url is muxed
// into the finished video, so that per-call nonce made the render's artifact
// key un-repeatable: the render cache could never have hit, no matter how
// identical the content was.
//
// So this is one fix with two payoffs. Key the clip on (brokerage, voice,
// script hash), store it at a DERIVED path, and reuse it:
//   · identical narration stops costing money — retries, Asset Manager
//     restarts, and one market update narrated for a whole sphere all reuse a
//     single clip, and
//   · voiceover_url becomes stable, which is what lets the render cache work
//     at all.
//
// "Deterministic" here means semantically identical, said out loud: ElevenLabs
// does not return byte-identical audio for a repeated request. The same words
// in the same voice are what a viewer actually hears, and that is the thing
// being reused.

import type { CharacterAlignment } from "@/lib/video/caption-plan"
import { toSpokenText } from "@/lib/voice/spoken-values"
import { computeNarrationKey } from "@/lib/remotion/composition-cache"
import { DEFAULT_LANGUAGE } from "@/lib/video/multilingual-reel"
import { VOICEOVER_MAX_SCRIPT_CHARS } from "@/lib/video/duration-model"
import { elevenLabsModelForLane, withNaturalPauses, stripNaturalPauseMarkup, alignmentWithoutPauseMarkup } from "@/lib/video/realism-profile"
import { sentinelWrite } from "@/lib/kernel/write-sentinel"

export interface ReelVoiceover {
  url: string
  /** Per-character ElevenLabs alignment when the timestamped path succeeded —
   *  feed to buildCaptionPlan for word-accurate caption cues. */
  alignment: CharacterAlignment | null
  /** True when this clip came from narration_cache — no TTS call was made. */
  reused?: boolean
  /**
   * How long the narration actually runs.
   *
   * Free: the last entry of the alignment we already fetch for captions. The
   * render coordinator needs it because it muxes with -shortest — a script
   * longer than the composition's FIXED duration_frames was silently cut off
   * mid-sentence. NULL when the plain synthesis path returned no alignment, and
   * the mux then keeps its old behaviour rather than guessing a length.
   */
  durationSeconds?: number | null
  /**
   * Wave 158 (158G): set when the asked-for voice was a clone the cloned-voice gate refused (no live consent
   * for this use, revoked, expired, wrong tenant, held provider path). The clip is then in the neutral stock
   * voice, and this says so in words a viewer-facing surface can show — never passed off as the agent's voice.
   */
  neutralVoiceLabel?: string
}

/** The narration's length in seconds, from the alignment. Pure. */
// Module-private since 2026-09-08 — no importer outside this file (category B tranche).
function narrationDurationSeconds(
  alignment: CharacterAlignment | null | undefined,
): number | null {
  const ends = alignment?.character_end_times_seconds
  if (!Array.isArray(ends) || ends.length === 0) return null
  const last = ends[ends.length - 1]
  return Number.isFinite(last) && last > 0 ? Number(last.toFixed(3)) : null
}

/** The synthesis cap. Applied BEFORE hashing so the key names what is actually
 *  spoken, not what was asked for — two scripts differing only past the cap
 *  produce identical audio and must share one clip.
 *  TOMBSTONE (wave 78): the literal 2400 moved to lib/video/duration-model.ts
 *  VOICEOVER_MAX_SCRIPT_CHARS so the purpose word budget can respect the same
 *  cap the synthesis applies (§6 — one number, two readers). */
// Exported (lane 78D): lib/video/memory-video-render.ts splits a chapter
// longer than this on sentence boundaries into parts, each its own clip, so a
// dictated history is never silently truncated at the cap.
export const MAX_SCRIPT_CHARS = VOICEOVER_MAX_SCRIPT_CHARS

export async function prepareReelVoiceover(
  p: {
    brokerageId: string; narration: string | null | undefined; voiceId: string | null | undefined; renderKey: string
    /**
     * THE MISSING READER (measured gap, lib/kernel/manager-registry.ts
     * `multilingual_reels` entry: "video_metadata.tts_model / tts_language_code
     * keys it stamps are read by nothing (lib/video/reel-voiceover.ts
     * synthesizes with no modelId/languageCode)"). The ElevenLabs-mapped
     * language code from lib/video/multilingual-reel.ts resolveContactLanguage
     * / localeToElevenLabsLanguage. ADDITIVE — omitted or DEFAULT_LANGUAGE
     * ("en") reproduces the prior call byte-for-byte (auto-detect from text).
     * A non-default value also switches the TTS model to MULTILINGUAL_TTS_MODEL
     * (see below) — the caller must pass an already-translated `narration`
     * (lib/video/multilingual-reel.ts translateReelScript) for this to speak
     * anything but English with a foreign accent.
     */
    languageCode?: string | null
    /**
     * Wave 158 (158G): what this narration is FOR, judged by the cloned-voice gate against the uses the voice's
     * owner granted. Default: both reel uses (presentation clips AND marketing reels) — a caller that cannot say
     * which must hold consent for both. Callers that know pass one.
     */
    voiceUse?: import("@/lib/did/contract").ClonedVoiceUse | readonly import("@/lib/did/contract").ClonedVoiceUse[]
  },
): Promise<ReelVoiceover | null> {
  const text = (p.narration ?? "").trim()
  if (!text || !p.voiceId) return null

  // ── Wave 158 (158G): THE GATE RUNS BEFORE THE CACHE ───────────────────────
  // At base a cached clip was replayed with no consent check at all: once the clone had narrated a script, a
  // revoked, expired or never-granted consent still played it forever. Now the gate decides the voice FIRST.
  // A refused clone is swapped for the neutral stock voice — the cache key is (voice, script), so the swap
  // can never hit the clone's cached clip. Fails CLOSED: a gate that cannot run returns null (silent video).
  const voiceUse = p.voiceUse ?? (["presentation_clips", "marketing_reels"] as const)
  let voiceId: string = p.voiceId
  let neutralVoiceLabel: string | undefined
  try {
    const { gateClonedVoice } = await import("@/lib/did/speech-route")
    const { createServiceClient } = await import("@/lib/supabase/service")
    // direct: the clip is synthesized through OUR ElevenLabs key, where an unrecorded id could be any tenant's clone.
    const gate = await gateClonedVoice(createServiceClient(), { voiceId: p.voiceId, tenantId: p.brokerageId, use: voiceUse, direct: true })
    if (!gate.allowed) {
      voiceId = gate.neutralVoiceId
      neutralVoiceLabel = gate.neutralVoiceLabel
    }
  } catch {
    return null
  }

  // The spoken-text step: what reaches the voice says numbers, prices and "DM" as a person would.
  const script = (p.languageCode && p.languageCode !== DEFAULT_LANGUAGE ? text : toSpokenText(text)).slice(0, MAX_SCRIPT_CHARS)
  // WAVE 57: the model is now resolved ONCE, up front — elevenLabsModelForLane
  // (lib/video/realism-profile.ts) returns eleven_v3 for every narration
  // (English included — the old English default was elevenlabs-tts.ts's own
  // fallback "eleven_monolingual_v1", the OLDEST/lowest-realism model in the
  // catalog, never a deliberate choice; see that file's research header).
  const model = elevenLabsModelForLane("reel_narration", p.languageCode)
  // The cache key is namespaced by BOTH language and model (§ narration cache
  // key namespaced by model when the model changes output — task item 1): a
  // model swap changes what a viewer actually hears, so it must never share a
  // cache row with audio synthesized under a different model. This also
  // namespaces English for the first time (it previously hashed the script
  // alone) — an intentional one-time cache invalidation, since English
  // narration is switching model (monolingual_v1 → v3) in this same wave.
  const scriptForHash = `${model}::${p.languageCode && p.languageCode !== DEFAULT_LANGUAGE ? p.languageCode : DEFAULT_LANGUAGE}::${script}`
  const scriptHash = computeNarrationKey(voiceId, scriptForHash)

  // ── Reuse before spend (only AFTER the gate chose the voice — see above) ─────
  const cached = await loadCachedNarration(p.brokerageId, voiceId, scriptHash)
  if (cached) {
    return {
      url: cached.url, alignment: cached.alignment, reused: true,
      durationSeconds: cached.durationSeconds ?? narrationDurationSeconds(cached.alignment),
      ...(neutralVoiceLabel ? { neutralVoiceLabel } : {}),
    }
  }

  try {
    const { synthesizeSpeech, synthesizeSpeechWithTimestamps } = await import("@/lib/voice/elevenlabs-tts")
    // brokerageId → the vendor budget gate rides every synthesis (over-ceiling
    // tenants ship silent video instead of an unbounded TTS bill).
    let audio: Buffer | null = null
    let alignment: CharacterAlignment | null = null
    // languageCode omitted for "en"/unset — synthesizeSpeechWithTimestamps
    // already treats an absent languageCode as "auto-detect", so this is a
    // no-op for every existing (English) caller.
    const languageCode = p.languageCode && p.languageCode !== "en" ? p.languageCode : undefined
    // WAVE 57: model is `model` (resolved above, always eleven_v3 — see the
    // wave-52 comment this replaces for why a model swap and not just a
    // language_code param is what actually changes what plays). v3 covers all
    // 23 locales this repo resolves (realism-profile.ts's research header), so
    // there is no language-conditional fallback to multilingual_v2 here
    // anymore — one model for every language this function is asked to speak.
    //
    // NATURAL PAUSES (task item 2): withNaturalPauses inserts v3 audio-tag
    // pacing at sentence/paragraph boundaries in the TEXT SENT TO SYNTHESIS
    // ONLY — never in what reaches captions. `script` (the original, tag-free
    // text) still keys the cache preview/row below; `pacedScript` is used
    // exclusively for the two synthesis calls.
    const pacedScript = withNaturalPauses(script, model)
    // INVARIANT (wave 57): pacing may only ADD markup, never change a word — the
    // inverse must give the original script back, or the captions (built from
    // `script`) and the audio (built from `pacedScript`) would disagree.
    if (stripNaturalPauseMarkup(pacedScript) !== script.replace(/\s+/g, " ").trim()) {
      console.error("[reel-voiceover] natural-pause pacing altered the script text; synthesizing the unpaced script instead")
    }
    const stamped = await synthesizeSpeechWithTimestamps({ text: pacedScript, voiceId, brokerageId: p.brokerageId, languageCode, modelId: model, voiceUse, onCloneRefused: "hold" })
    if (stamped.success && stamped.audioBuffer) {
      audio = stamped.audioBuffer
      // CAPTION SAFETY (task item 2 — "never inside the caption text, prove
      // it"): alignmentWithoutPauseMarkup strips any pause-markup characters
      // out of the alignment BEFORE it ever reaches buildCaptionPlan, so a
      // caption cue can never render a literal "[short pause]"/"<break…>"
      // span — see its own header for why this is written to be correct
      // whether or not ElevenLabs' alignment response actually echoes tag
      // characters.
      alignment = alignmentWithoutPauseMarkup(stamped.alignment as CharacterAlignment | null)
    } else {
      const tts = await synthesizeSpeech({ text: pacedScript, voiceId, brokerageId: p.brokerageId, languageCode, modelId: model, voiceUse, onCloneRefused: "hold" })
      if (!tts.success || !tts.audioBuffer || tts.audioBuffer.length === 0) return null
      audio = tts.audioBuffer
      // No alignment on this path — the even-distribution caption fallback
      // reads the SCRIPT text (buildCaptionPlan's other input), which is
      // `script`/`p.narration` upstream, already tag-free by construction
      // (withNaturalPauses' output never leaks past this function).
    }
    // SUPABASE STORAGE hosts our media (owner rule); Blob is the fallback.
    // The path is DERIVED FROM THE SCRIPT, not from the clock: hostRenderedMedia
    // upserts, so a re-synthesis of the same script overwrites its own object
    // rather than littering storage with near-duplicate mp3s.
    const { createServiceClient } = await import("@/lib/supabase/service")
    const { hostRenderedMedia } = await import("@/lib/remotion/media-host")
    const svc = createServiceClient()
    const url = await hostRenderedMedia(
      svc,
      `voiceovers/${p.brokerageId}/${scriptHash}.mp3`,
      audio, "audio/mpeg",
    )

    // Record it so the next identical script costs nothing. Best-effort: a
    // cache-write failure must not lose a clip we already paid for and hosted.
    const durationSeconds = narrationDurationSeconds(alignment)
    await storeCachedNarration({
      brokerageId: p.brokerageId, voiceId, scriptHash, script,
      audioUrl: url, alignment, renderKey: p.renderKey, durationSeconds,
    })

    return { url, alignment, reused: false, durationSeconds, ...(neutralVoiceLabel ? { neutralVoiceLabel } : {}) }
  } catch {
    return null
  }
}

/**
 * Cache read. Bumps hit_count so the saving is a counted fact on the Asset
 * Manager's cache board rather than an assertion in a comment.
 */
async function loadCachedNarration(
  brokerageId: string, voiceId: string, scriptHash: string,
): Promise<{ url: string; alignment: CharacterAlignment | null; durationSeconds: number | null } | null> {
  try {
    const { createServiceClient } = await import("@/lib/supabase/service")
    const svc = createServiceClient()
    const { data } = await svc.from("narration_cache")
      .select("id, audio_url, alignment, hit_count, duration_seconds")
      .eq("brokerage_id", brokerageId)
      .eq("voice_id", voiceId)
      .eq("script_hash", scriptHash)
      .maybeSingle()
    if (!data) return null
    const row = data as {
      id: string; audio_url: string; alignment: unknown
      hit_count: number; duration_seconds: number | null
    }
    if (!row.audio_url) return null
    await sentinelWrite(svc, svc.from("narration_cache")
      .update({ hit_count: (row.hit_count ?? 0) + 1, last_used_at: new Date().toISOString() })
      .eq("id", row.id), { table: "narration_cache", flow: "narration_cache_hit", reason: "cache hit counter; the cached audio is returned either way" })
    return {
      url: row.audio_url,
      alignment: (row.alignment as CharacterAlignment | null) ?? null,
      durationSeconds: row.duration_seconds ?? null,
    }
  } catch {
    return null
  }
}

async function storeCachedNarration(p: {
  brokerageId: string; voiceId: string; scriptHash: string; script: string
  audioUrl: string; alignment: CharacterAlignment | null; renderKey: string
  durationSeconds: number | null
}): Promise<void> {
  try {
    const { createServiceClient } = await import("@/lib/supabase/service")
    const svc = createServiceClient()
    // Upsert on the unique (brokerage, voice, script_hash): two producers can
    // race on the same script, and the loser must UPDATE the row rather than
    // fail the whole synthesis on a constraint violation.
    await sentinelWrite(svc, svc.from("narration_cache").upsert({
      brokerage_id: p.brokerageId,
      voice_id: p.voiceId,
      script_hash: p.scriptHash,
      script_preview: p.script.slice(0, 200),
      script_chars: p.script.length,
      audio_url: p.audioUrl,
      alignment: p.alignment as unknown as Record<string, unknown> | null,
      first_render_key: p.renderKey,
      duration_seconds: p.durationSeconds,
      last_used_at: new Date().toISOString(),
    }, { onConflict: "brokerage_id,voice_id,script_hash" }), { table: "narration_cache", flow: "narration_cache_store", reason: "cache write; the synthesized audio is returned either way" })
  } catch { /* the clip is already hosted; the cache row is the optimization */ }
}

// ── WAVE 159 (159V) — THE RENDER DOOR RE-ASKS THE VOICE ─────────────────────
// prepareReelVoiceover gates the clone when the narration is SYNTHESIZED, and a
// withdrawal (lib/did/voice-consent.ts revokeAgentLikenessEverywhere) purges the
// cache and deletes the provider voice. Neither reaches a render that was QUEUED
// before the withdrawal: its input_props already carry a hosted voiceoverUrl in
// the clone's voice, and the Remotion worker muxed it into the finished video,
// which the drip then sent. The consent was gone; the voice still spoke. The
// render door (app/api/internal/remotion/render-composition/route.ts) now asks
// the ONE gate again, at the moment of rendering, for the voice the narration
// was synthesized in (input_props.narrationVoiceId, stamped by the section
// narration write-back) and the PURPOSE the composition serves.
//
// Verdicts: null = render; terminal = cancel (re-granting consent means
// re-narrating anyway, so a retry could only refuse again); not terminal = the
// gate could not RUN (ownership or consent unreadable) — fail the row so the
// requeue retries it, never render on an unanswered question.
// STATED BLIND SPOT: a staged voiceoverUrl with no narrationVoiceId (a producer
// that never stamped the voice) cannot be re-asked here; it is judged at
// synthesis only.

/** Compositions whose narration speaks under the `presentation_clips` consent. Every other reel: `marketing_reels`. */
const PRESENTATION_NARRATED_COMPOSITIONS = new Set(["ListingSectionReel", "ListingPresentationSlide", "FullListingPresentation"])

/** The voice codes that mean "the gate could not answer", not "the gate said no". */
const GATE_COULD_NOT_RUN = new Set(["voice_ownership_unreadable", "voice_consent_unverifiable"])

export async function stagedVoiceoverRefusal(
  svc: import("@supabase/supabase-js").SupabaseClient<any, any, any>,
  row: { brokerage_id: string; agent_user_id: string | null; composition_id: string; input_props: Record<string, unknown> | null },
  now?: Date,
): Promise<{ terminal: boolean; reason: string } | null> {
  const props = row.input_props ?? {}
  const voiceoverUrl = typeof props.voiceoverUrl === "string" ? props.voiceoverUrl.trim() : ""
  const voiceId = typeof props.narrationVoiceId === "string" ? props.narrationVoiceId.trim() : ""
  if (!voiceoverUrl || !voiceId) return null
  const use = PRESENTATION_NARRATED_COMPOSITIONS.has(row.composition_id) ? "presentation_clips" as const : "marketing_reels" as const
  try {
    const { gateClonedVoice } = await import("@/lib/did/speech-route")
    const verdict = await gateClonedVoice(svc, { voiceId, tenantId: row.brokerage_id, speakerUserId: row.agent_user_id, use, now })
    if (verdict.allowed) return null
    if (GATE_COULD_NOT_RUN.has(verdict.code)) {
      return { terminal: false, reason: `The narration voice's permission could not be checked, so this video was held and will be tried again. ${verdict.tenantMessage}` }
    }
    return { terminal: true, reason: `The narration was recorded in a cloned voice that may no longer be used for this, so the video was not rendered. ${verdict.tenantMessage}` }
  } catch (e) {
    return { terminal: false, reason: `The narration voice's permission could not be checked (${(e as Error).message}), so this video was held and will be tried again.` }
  }
}

// ── WAVE 159 Dec 23 round B (lane MD2, P0-1) — THE RENDER DOOR RE-ASKS THE FACE ─────────────────────────────────────────────
// stagedVoiceoverRefusal above re-asks a staged narration's VOICE. Nothing re-asked the FACE: a render queued (or retried, or
// queued later as a chapter's 9:16 child, or merged from a finished D-ID clip) after its owner withdrew the twin still put
// that face in the frames. This asks it, at the moment of rendering, through the SAME survivors checkTwinGrant composes
// (lib/did/speech-route.ts resolveLikenessOwnership for the face, gateClonedVoice for the avatar clip's voice) — never a second
// consent system. Which face, and under which reach, is read off the props by the ONE reader
// (lib/remotion/composition-geometry.ts stagedLikenessOf):
//   · the avatar track (`likenessId`, `narrationVoiceId`, `likenessUse` — stamped by lib/video/avatar-render-orchestrator.ts from
//     the D-ID project that rendered the clip) → the use the D-ID render was judged under (lib/did/index.ts: presentation_clips
//     for a presentation chapter, else video_narration), no channel named — the same question lib/did/index.ts asked;
//   · the Video Studio presenter (`presenter.faceId` / `presenter.voiceId`) → STUDIO_PRESENTER_GRANT_REACH (the studio's own reach);
//   · a render that shows an avatar but names NO face (queued before the stamp) → the agent's presenter, read by the resolver the
//     D-ID submit used (lib/video/presenter-media.ts): a D-ID avatar id through resolveLikenessOwnership; a PHOTO or VIDEO url
//     (no avatar id) through the gate lib/did/index.ts asked at submit (requireConsentForVideoAvatarSource — the agent's verified
//     on-camera consent), an agent who left, and a photo twin whose voice consent was withdrawn (lane MD2b, P1-1). No agent, no
//     agent record, or no avatar at all → TERMINAL, saying what the agent must do (it would never answer otherwise). A presenter
//     staged as `ai_stock` (never the agent) is not judged on the agent's face (lane MD2b, P2-1).
// Verdicts as stagedVoiceoverRefusal: null = render; terminal = cancel; not terminal = a read could not run — the row fails and
// the bounded requeue asks again.
// WITHDRAWN ON-CAMERA CONSENT (lane MD2c — owner ruling 2026-12-23, closing the gap MD2b reported): an agent withdraws their
// photo-presenter consent from Twin Studio (app/actions/twin-studio.ts withdrawMyOnCameraConsent), stamped on agent_did_consents
// as revoked_at / revoked_by_user_id (m1597, the vocabulary of agent_voice_consents); the gate reads it as no consent and this
// door ends the render. Until m1597 is applied the read is refused and the door HOLDS (never "consented").
// WHICH PHOTO (lane MD2c, P2-d): a photo clip has no D-ID face id, so the submit records the photo it was made from
// (`provider_metadata.presenter_source`, lib/video/avatar-track-submit.ts and app/api/cron/director-reel-render) and the avatar
// orchestrator stamps it as `likenessSource`; the door judges THAT photo — its on-camera consent, its twin's grant, and that it is
// still one of the agent's face records (a twin removed since → terminal).
// A CLIP THAT NAMES NO FACE (lane MD2d, P1-3 — the header used to promise more than the cancel did): a render whose avatar clip
// names neither a face (`likenessId`) nor its photo (`likenessSource`) — every clip submitted before lane MD2c, and a Partners'
// Meeting show the agent fronts — is judged on the agent's CURRENT presenter. A withdrawn on-camera consent refuses EVERY presenter
// the agent has (a photo through the gate below; a D-ID avatar through resolveLikenessOwnership, which reads the same consent for
// an agent's avatar — lane MD2d, P1-2), so the withdrawn photo cannot render through a newer avatar either. And the withdrawal's
// render cancel (lib/remotion/registry.ts cancelQueuedRendersForLikeness, `everyFaceOfOwners`) cancels the agent's queued or
// failed render that shows an avatar and names no face, whatever its voice and whatever the agent's presenter is now.
// STATED BLIND SPOT: such a clip judged on a presenter that is NOT the agent's own face (none is resolved for an agent today) would
// not be caught here — the cancel at the withdrawal is then the only stop.

export async function stagedLikenessRefusal(
  svc: import("@supabase/supabase-js").SupabaseClient<any, any, any>,
  row: { brokerage_id: string; agent_user_id: string | null; composition_id: string; input_props: Record<string, unknown> | null; used_did_avatar?: boolean | null },
  now?: Date,
): Promise<{ terminal: boolean; reason: string } | null> {
  const held = (why: string) => ({ terminal: false, reason: `The face on this video could not be checked (${why}), so it was held and will be tried again. Nothing was rendered.` })
  try {
    const { stagedLikenessOf, STUDIO_PRESENTER_GRANT_REACH } = await import("@/lib/remotion/composition-geometry")
    const s = stagedLikenessOf(row.input_props)
    const showsAvatar = s.avatarTrack || row.used_did_avatar === true
    if (!showsAvatar && s.faceIds.length === 0) return null
    const { CLONED_VOICE_USES } = await import("@/lib/did/contract")
    type Use = (typeof CLONED_VOICE_USES)[number]
    const stampedUse = s.avatar.use && (CLONED_VOICE_USES as readonly string[]).includes(s.avatar.use) ? (s.avatar.use as Use) : null
    const didReach = { use: (stampedUse ?? (PRESENTATION_NARRATED_COMPOSITIONS.has(row.composition_id) ? "presentation_clips" : "video_narration")) as Use, context: {} }
    const studioReach = { use: STUDIO_PRESENTER_GRANT_REACH.use as Use, context: { channel: STUDIO_PRESENTER_GRANT_REACH.channel, recipientClass: STUDIO_PRESENTER_GRANT_REACH.recipientClass, scriptClass: STUDIO_PRESENTER_GRANT_REACH.scriptClass, phase: "render" as const } }
    // Each face and voice with the reach its own writer judged it under.
    const faces: Array<{ id: string; reach: typeof didReach | typeof studioReach }> = []
    const voices: Array<{ id: string; reach: typeof didReach | typeof studioReach }> = []
    if (s.avatar.faceId) faces.push({ id: s.avatar.faceId, reach: didReach })
    if (s.presenter?.faceId) faces.push({ id: s.presenter.faceId, reach: studioReach })
    // The avatar clip SPEAKS in its own voice — asked here unless the voice check above already asked it as the narration.
    if (s.avatar.voiceId && s.avatar.voiceId !== s.narratedVoiceId && showsAvatar) voices.push({ id: s.avatar.voiceId, reach: didReach })
    if (s.presenter?.voiceId && s.presenter.voiceId !== s.narratedVoiceId) voices.push({ id: s.presenter.voiceId, reach: studioReach })
    // AN AVATAR WITH NO FACE NAMED (queued before the stamp) is the AGENT's presenter — unless it is staged as an AI stock
    // presenter, who is never the agent (lane MD2b, P2-1: an in-flight director stock clip was judged on the agent's face).
    if (showsAvatar && !s.avatar.faceId && !s.presenter?.faceId && s.presenter?.mode !== "ai_stock") {
      // Lane MD2b (P1-1): every answer that the same inputs would give again is TERMINAL and says what the agent must do — a
      // hold here is only a read that could not run. Before, a photo presenter (no D-ID avatar id) and a row with no agent were
      // held, so every retry gave the same answer and the row ended failed, never told why.
      const ended = (why: string) => ({ terminal: true, reason: `This video shows an avatar, but ${why} Nothing was rendered.` })
      if (!row.agent_user_id) return ended("it names no face and no agent, so whose face it would show can never be known. Re-create it from the agent's own account, with their twin chosen in Settings → Twin Studio.")
      const ag = await svc.from("agents").select("id, is_active").eq("user_id", row.agent_user_id).eq("brokerage_id", row.brokerage_id).maybeSingle()
      if (ag.error) return held(`the agent's record could not be read: ${ag.error.message}`)
      const agent = ag.data as { id: string; is_active: boolean | null } | null
      if (!agent) return ended("the agent who made it is no longer on this account, so whose face it would show can't be known. Re-create it from an active agent's account.")
      // AN AGENT WHO LEFT TAKES THEIR FACE — resolveLikenessOwnership's rule, asked here for a face it cannot be handed by id.
      if (agent.is_active === false) return ended("it belongs to an agent who is no longer active here, so their face can't be used.")
      const { resolveAgentPresenterMedia } = await import("./presenter-media")
      const { bareMediaUrl } = await import("@/lib/remotion/composition-geometry")
      // The agents row was just read here, tenant-pinned and error-checked, so it is handed in and the identity resolver's
      // instance cache is not asked; a read the presenter resolver could not make HOLDS the row — it is never read as "no avatar"
      // (lane MD2c, P2-b: one refused asset read used to cancel the video for good).
      const media = await resolveAgentPresenterMedia({ agentUserId: row.agent_user_id, brokerageId: row.brokerage_id, agentRecordId: agent.id }, svc as never)
      if (media.unreadable) return held(media.unreadable)
      // WHICH PHOTO (lane MD2c, P2-d): a clip that recorded the photo it was made from (`likenessSource`) is judged on THAT photo,
      // never on the agent's current presenter — a new default photo, or a D-ID avatar set up since the clip was made.
      const recorded = s.photoSource
      if (media.actorId && !recorded) faces.push({ id: media.actorId, reach: didReach })
      else {
        const [twins, profiles] = await Promise.all([
          svc.from("agent_avatar_assets").select("source_url, voice_id").eq("agent_id", agent.id).eq("brokerage_id", row.brokerage_id),
          svc.from("agent_voice_profiles").select("did_photo_url, did_video_url").eq("agent_id", agent.id),
        ])
        if (twins.error || profiles.error) return held(`the agent's avatar records could not be read: ${(twins.error ?? profiles.error)?.message}`)
        const url = recorded ?? media.avatarImageUrl
        if (!url) return ended("the agent has no avatar set up any more, so there is no face to show. Set up a twin in Settings → Twin Studio, then re-create the video.")
        if (recorded) {
          // The recorded photo must still be one of the agent's own face records — a twin removed since takes its photo with it.
          const known = new Set([
            ...((twins.data ?? []) as Array<{ source_url: string | null }>).map((t) => bareMediaUrl(t.source_url)),
            ...((profiles.data ?? []) as Array<{ did_photo_url: string | null; did_video_url: string | null }>).flatMap((p) => [bareMediaUrl(p.did_photo_url), bareMediaUrl(p.did_video_url)]),
          ].filter((x): x is string => !!x))
          // Lane MD2d (P2-6): said as it is — the photo is no longer among the agent's face records (a twin removed, or the profile
          // photo replaced since), so whose face it shows can't be confirmed. Not "its twin was removed" when it was a new headshot.
          if (!known.has(bareMediaUrl(recorded) ?? "")) return ended("the photo it was made from is no longer one of the agent's face records (its twin was removed, or the profile photo was replaced since), so whose face it shows can't be confirmed. Re-create the video from the agent's current photo or twin in Settings → Twin Studio.")
        }
        // A PHOTO / VIDEO PRESENTER: the decision lib/did/index.ts generateVideo asked before this clip was made (the agent's
        // VERIFIED on-camera consent, lib/did/avatar-consent-gate.ts) — the url came from the agent's own face records.
        const { requireConsentForVideoAvatarSource } = await import("@/lib/did/avatar-consent-gate")
        const gate = await requireConsentForVideoAvatarSource(svc as never, agent.id, url, { agentsOwnFace: true })
        if (!gate.ok) {
          // That gate reads its row fail-closed (a refused read is "no consent"), so WHY it refused is asked through the same one
          // read (lib/did/consent.ts readOnCameraConsent): a read that could not run — the withdrawal columns not applied yet among
          // them — HOLDS; a consent withdrawn by its owner (lane MD2c) or never recorded ends it. Only a definite answer is final.
          const { readOnCameraConsent } = await import("@/lib/did/consent")
          const why = await readOnCameraConsent(svc as never, agent.id)
          if (why.state === "unreadable") return held(`the agent's on-camera consent could not be read: ${why.detail}`)
          if (why.state === "verified") return held("the agent's on-camera consent changed while it was being checked")
          if (why.state === "withdrawn") return ended("its face is the agent's own photo or video, and the agent withdrew their on-camera consent, so it can't be used. Record a new consent in Settings → Twin Studio, then re-create the video.")
          return ended(`its face is the agent's own photo or video. ${gate.refusal.message}`)
        }
        // THE TWIN IS ONE TWIN (resolveLikenessOwnership's rule, keyed here by the twin's source rather than a D-ID id): a photo
        // twin whose cloned voice's consent was withdrawn — what Twin Studio's withdrawal stamps for a twin with no D-ID face —
        // takes its face with it.
        const { liveAgentSpeaksThroughOurKey } = await import("@/lib/did/speech-route")
        const twinVoices = [...new Set(((twins.data ?? []) as Array<{ source_url: string | null; voice_id: string | null }>)
          .filter((t) => !!t.source_url && bareMediaUrl(t.source_url) === bareMediaUrl(url)).map((t) => (t.voice_id ?? "").trim())
          .filter((v) => v.length > 0 && liveAgentSpeaksThroughOurKey(v)))]
        if (twinVoices.length) {
          const { readVoiceConsent } = await import("@/lib/did/voice-consent")
          for (const v of twinVoices) {
            const c = await readVoiceConsent(svc as never, v, { brokerageId: row.brokerage_id, now })
            if (c.state === "unreadable") return held(`the twin's consent could not be read${c.detail ? `: ${c.detail}` : ""}`)
            if (c.state === "revoked" || c.state === "expired") return ended("its face is a twin whose owner withdrew their consent (or it has ended), so the face can't be used. A new twin, granted in Settings → Twin Studio, can front it.")
          }
          // The clip SPEAKS in its own twin's voice: a recorded photo's twin voice is asked under the clip's use below (the agent's
          // current default, and so media.voiceId, may be another twin's).
          if (recorded) for (const v of twinVoices) if (v !== s.narratedVoiceId && v !== s.avatar.voiceId) voices.push({ id: v, reach: didReach })
        }
      }
      if (!recorded && media.voiceId && !s.avatar.voiceId && media.voiceId !== s.narratedVoiceId) voices.push({ id: media.voiceId, reach: didReach })
    }
    const { resolveLikenessOwnership, gateClonedVoice } = await import("@/lib/did/speech-route")
    for (const f of faces) {
      const face = await resolveLikenessOwnership(svc, { actorId: f.id, tenantId: row.brokerage_id, speakerUserId: row.agent_user_id, use: f.reach.use, context: f.reach.context, now })
      if (face.ok) continue
      if (face.unreadable) return held(face.tenantMessage)
      return { terminal: true, reason: `The face on this video may no longer be used for this, so the video was not rendered. ${face.tenantMessage}` }
    }
    for (const v of voices) {
      const verdict = await gateClonedVoice(svc, { voiceId: v.id, tenantId: row.brokerage_id, speakerUserId: row.agent_user_id, use: v.reach.use, now, context: v.reach.context })
      if (verdict.allowed) continue
      if (GATE_COULD_NOT_RUN.has(verdict.code)) return held(verdict.tenantMessage)
      return { terminal: true, reason: `The avatar on this video speaks in a cloned voice that may no longer be used for this, so the video was not rendered. ${verdict.tenantMessage}` }
    }
    return null
  } catch (e) {
    return held((e as Error).message)
  }
}

// ── A PERSON'S OWN NARRATION (wave 160 pilot B) ──────────────────────────────
// An uploaded recording plus its script and word timings, filed beside each other under the tenant's own folder
// (written by app/actions/twin-studio-upload.ts uploadNarrationRecording). The render speaks it instead of a synthesis.

export const SUPPLIED_NARRATION_BUCKET = "twin-voice-samples"
export const suppliedNarrationPath = (brokerageId: string, targetId: string, ext: string) => `${brokerageId}/narration/${targetId}.${ext}`

export interface TimedWord { text: string; start: number; end: number }

/** PURE — do the timed words say this script? Compared on letters and digits, with the spoken form accepted. */
export function wordsSayScript(words: TimedWord[], script: string): boolean {
  const plain = (t: string) => t.replace(/\[[^\]]*\]/g, " ").toLowerCase().replace(/[^a-z0-9]+/g, "")
  const said = plain(words.map((w) => w.text).join(" "))
  return said.length > 0 && (said === plain(script) || said === plain(toSpokenText(script)))
}

/** PURE — word timings as the character alignment the caption planner takes. */
export function alignmentFromWords(words: TimedWord[]): CharacterAlignment {
  const characters: string[] = [], starts: number[] = [], ends: number[] = []
  words.forEach((w, i) => {
    if (i) { characters.push(" "); starts.push(words[i - 1].end); ends.push(w.start) }
    for (const c of w.text) { characters.push(c); starts.push(w.start); ends.push(w.end) }
  })
  return { characters, character_start_times_seconds: starts, character_end_times_seconds: ends }
}

/** The supplied narration for one render target, or null when none was uploaded. A read that fails for any other
 *  reason, or a recording whose words do not say its script, throws: nothing is rendered on a guess. */
export async function loadSuppliedNarration(svc: { storage: { from: (b: string) => any } }, brokerageId: string, targetId: string): Promise<(ReelVoiceover & { script: string }) | null> {
  const bucket = svc.storage.from(SUPPLIED_NARRATION_BUCKET)
  const { data, error } = await bucket.download(suppliedNarrationPath(brokerageId, targetId, "json"))
  if (error) {
    if (/not.?found|does not exist|404/i.test(`${error.message} ${(error as { statusCode?: unknown }).statusCode ?? ""}`)) return null
    throw new Error(`the supplied narration could not be read: ${error.message}`)
  }
  const m = JSON.parse(await (data as Blob).text()) as { script?: string; words?: TimedWord[]; audio?: string }
  if (!m.script || !m.audio || !m.words?.length || !wordsSayScript(m.words, m.script)) throw new Error("the supplied narration's words do not say its script: no video is rendered")
  const alignment = alignmentFromWords(m.words)
  return { url: bucket.getPublicUrl(m.audio).data.publicUrl, alignment, reused: true, durationSeconds: narrationDurationSeconds(alignment), script: m.script }
}
