// lib/voice/render-voice-drop.ts
// ─────────────────────────────────────────────────────────────────────────────
// renderVoiceDrop — THE ONE "synthesize a short personalized voicemail and
// host it" primitive (§6). Built for wave 58's owner ruling: an outbound
// AI-ISA call that hits AMD (Twilio detects an answering machine) should not
// have Twilio's <Say> read a robotic line over the beep — it should PLAY a
// pre-rendered clip in the agent's own cloned voice, same as every other
// avatar/narration surface this repo already upgraded for realism (wave 57:
// "the video product...must not think it was made with ai" — the same bar
// applies to a voicemail).
//
// MODEL + PACING: elevenLabsModelForLane("voice_drop") (lib/video/
// realism-profile.ts) resolves to eleven_v3 — the narration-quality model, not
// the phone_realtime one — because a voice drop is scripted and never
// interrupted (see that lane's own header note for the full reasoning).
// withNaturalPauses paces sentence/paragraph boundaries with v3's audio tags
// before synthesis; ELEVENLABS_REALISM_VOICE_SETTINGS is the ONE voice_settings
// tuning every realism-tuned caller in this repo shares.
//
// STORAGE: hostRenderedMedia (lib/remotion/media-host.ts) — the SAME public,
// unauthenticated-fetchable media path already used for D-ID/Remotion renders
// and for the ringless-voicedrop rail (see the tombstone in
// lib/voicedrop/orchestrate-voicedrop-send.ts below) — a Twilio <Play> verb
// fetches this URL directly, with no session or bearer token, so it must be
// the public-hosted URL, never the tenant-scoped recording-playback proxy.
//
// ORPHAN DOCTRINE (§1 — DUPLICATE): lib/voicedrop/orchestrate-voicedrop-send.ts
// already had a private, unexported `synthVoicemail` doing the exact same
// "ElevenLabs → mp3 buffer → hostRenderedMedia" work for the ringless-drop
// rail — but hardcoded NO modelId (silently defaulting to the oldest
// `eleven_monolingual_v1`, never touched by the wave 55/57 realism upgrades)
// and no natural-pause pacing. This function is the SURVIVOR: that file's
// `synthVoicemail` now calls this one for the synthesize+host step (merged
// onto the survivor, tombstoned there) instead of repeating it — so the
// ringless-drop rail gets the SAME v3 upgrade for free, not a second one.
import "server-only"

export interface RenderVoiceDropInput {
  /** The words to speak — plain text; natural-pause markup is inserted here,
   *  the caller does not pre-tag it. */
  script: string
  /** The agent's/brokerage's ElevenLabs voice id. Omit/null to fall back to
   *  ElevenLabs' own stock voice (lib/voice/elevenlabs-tts.ts FALLBACK_VOICE_ID) —
   *  never a second hardcoded voice id here. */
  voiceId?: string | null
  /** Tenant — required for the vendor-spend ledger and the budget gate
   *  synthesizeSpeech already enforces. */
  brokerageId: string
  /** Namespacing hint for the storage key (a CallSid, a preset id, …) — pure
   *  cosmetics, collision-avoidance only. Falls back to a timestamp. */
  storageKeyHint?: string | null
  /** Wave 158 (158G): what the drop is FOR, for the cloned-voice gate. Default `ai_isa_phone` (the AMD voicemail on an AI-ISA
   *  call — this primitive's reason to exist); the ringless-drop rail passes the same. */
  voiceUse?: import("@/lib/did/contract").ClonedVoiceUse
  /** Wave 159 (Y8, DG-02): who wrote the words. Default `approved_template` (a drop is a fixed script with names filled in);
   *  a caller whose model wrote the drop says `model_generated`, and the grant must allow that. */
  scriptClass?: import("@/lib/did/contract").TwinScriptClass
}

export type RenderVoiceDropResult =
  /** `neutralVoiceLabel` (wave 158): the clone was refused by the consent gate and the drop speaks in the neutral stock voice. */
  | { ok: true; audioUrl: string; neutralVoiceLabel?: string }
  | { ok: false; error: string }

/**
 * Synthesize a short personalized voicemail in a cloned (or stock) ElevenLabs
 * voice and host it at a public, Twilio-<Play>-fetchable URL. Never throws —
 * every failure (no API key, budget exceeded, synthesis error, storage
 * refusal) degrades to `{ ok: false }` so a caller can fall back to a plain
 * `<Say>` of the same script rather than breaking the call.
 */
export async function renderVoiceDrop(input: RenderVoiceDropInput): Promise<RenderVoiceDropResult> {
  const script = (input.script ?? "").trim()
  if (!script) return { ok: false, error: "renderVoiceDrop: empty script" }

  const { elevenLabsModelForLane, withNaturalPauses } = await import("@/lib/video/realism-profile")
  const modelId = elevenLabsModelForLane("voice_drop")
  const paced = withNaturalPauses(script, modelId)

  const { synthesizeSpeech, FALLBACK_VOICE_ID } = await import("@/lib/voice/elevenlabs-tts")
  // Wave 159 (Y8, DG-02): THE GRANT LEDGER, asked at RENDER time. A voicemail drop goes out on an outbound call, to leads, in
  // words a template wrote: a clone whose grant does not cover that is NOT rendered — the neutral stock voice speaks instead,
  // labelled, and the drop is never passed off as the agent's own voice. A check that cannot run degrades the same way.
  let voiceId = (input.voiceId ?? "").trim() || null
  let ledgerLabel: string | undefined
  if (voiceId) {
    try {
      const { checkTwinGrant } = await import("@/lib/did/speech-route")
      const { createServiceClient } = await import("@/lib/supabase/service")
      const d = await checkTwinGrant(createServiceClient() as never, {
        voiceId, tenantId: input.brokerageId, use: input.voiceUse ?? "ai_isa_phone", direct: true,
        phase: "render", channel: "phone_outbound", scriptClass: input.scriptClass ?? "approved_template",
      })
      if (!d.allowed) { voiceId = d.neutralVoiceId; ledgerLabel = d.neutralVoiceLabel }
    } catch {
      voiceId = null
      ledgerLabel = "a standard AI voice (not the agent's own voice)"
    }
  }
  const result = await synthesizeSpeech({
    text: paced,
    voiceId: voiceId || FALLBACK_VOICE_ID,
    modelId,
    brokerageId: input.brokerageId,
    // Wave 158 (158G): the clone speaks only under its owner's live consent for the phone; otherwise the neutral stock voice
    // leaves the message, and the result carries the label — a voicemail is never passed off as the agent's own voice.
    voiceUse: input.voiceUse ?? "ai_isa_phone",
    onCloneRefused: "neutral",
  })
  const neutralVoiceLabel = ledgerLabel ?? (result.voiceGate && result.voiceGate.decision === "neutral_substituted" ? result.voiceGate.label : undefined)
  if (!result.success || !result.audioBuffer) {
    return { ok: false, error: result.error ?? `renderVoiceDrop synthesis failed (${result.errorCode ?? "unknown"})` }
  }

  try {
    const { hostRenderedMedia } = await import("@/lib/remotion/media-host")
    const { createServiceClient } = await import("@/lib/supabase/service")
    const key = `voice-drops/${input.brokerageId}/${(input.storageKeyHint ?? "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 60) || Date.now()}.mp3`
    const audioUrl = await hostRenderedMedia(createServiceClient(), key, result.audioBuffer, "audio/mpeg", "media")
    return { ok: true, audioUrl, ...(neutralVoiceLabel ? { neutralVoiceLabel } : {}) }
  } catch (e: any) {
    return { ok: false, error: `renderVoiceDrop storage upload failed: ${e?.message ?? "unknown"}` }
  }
}
