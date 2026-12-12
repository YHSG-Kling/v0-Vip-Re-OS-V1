/**
 * POST /api/elevenlabs/tts
 * Converts text to speech using ElevenLabs TTS.
 * Used as the voice input for D-ID avatar videos and listing voiceovers.
 *
 * Body: { text: string, voice_id: string, model_id?: string }
 * Returns: audio/mpeg stream OR { audio_url: string } if uploaded to storage
 */

import { type NextRequest, NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { requireAuth } from "@/lib/kernel/api-auth"
import { checkUsageCap } from "@/lib/usage/check-cap"
import { logMediaUsage } from "@/lib/usage/log-media-usage"
import { synthesizeSpeech } from "@/lib/voice/elevenlabs-tts"
import { elevenLabsModelForLane } from "@/lib/video/realism-profile"

// THE DEFAULT COMES FROM THE ONE SELECTOR (lane 77C). This was a bare
// `"eleven_turbo_v2_5"` literal — the deprecated Turbo synonym
// lib/video/realism-profile.ts documents as NEVER returned by the selector —
// so a caller that omitted model_id got the model the realism research
// retired. A caller MAY still name model_id explicitly (the route's contract),
// but the default is the narration register this route exists to serve
// ("voice input for D-ID avatar videos and listing voiceovers").
const DEFAULT_MODEL = elevenLabsModelForLane("api_voiceover")

export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient()
    const auth = await requireAuth(supabase)
    if (!auth.ok) return auth.response

    const body = await request.json()
    const { text, voice_id, model_id = DEFAULT_MODEL, upload_to_storage = false, idempotency_key } = body

    if (!text || !voice_id) {
      return NextResponse.json({ error: "Missing required fields: text, voice_id" }, { status: 400 })
    }

    // ─── THE CLONED-VOICE GATE: which use, and who is speaking (wave 158, lane 158G) ───────────────────────────────────
    // At base this route synthesized ANY voice id a signed-in caller named — another agent's clone, another TENANT's clone
    // (every tenant's clones live in our one ElevenLabs account) — with no ownership or consent check. The paid door now
    // gates every synthesis (lib/voice/elevenlabs-tts.ts gateTtsVoice → lib/did/speech-route.ts gateClonedVoice); this
    // route tells it WHAT the audio is for (`voice_use`, from a fixed list — anything else means "every use", the strictest
    // reading) and WHO speaks: the session seat, or — for office staff rendering FOR an agent (wave 157B) — the agent,
    // re-authorized HERE through the same authorizeDelegatedRender the D-ID route ran (never trusted from the body alone).
    // A refused clone is HELD (422), never swapped silently: this route's audio is muxed into someone's video.
    const { CLONED_VOICE_USES } = await import("@/lib/did/contract")
    const askedUses = (Array.isArray(body.voice_use) ? body.voice_use : [body.voice_use])
      .filter((u: unknown): u is (typeof CLONED_VOICE_USES)[number] => typeof u === "string" && (CLONED_VOICE_USES as readonly string[]).includes(u))
    const voiceUse = askedUses.length > 0 ? askedUses : CLONED_VOICE_USES
    let speakerUserId: string | null = auth.userId ?? null
    const forAgent = typeof body.for_agent_user_id === "string" ? body.for_agent_user_id.trim() : ""
    if (forAgent && forAgent !== auth.userId) {
      const approvedScript = typeof body.delegated_script === "string" ? body.delegated_script : ""
      // The spoken text must BE the agent-approved script (plus only the brokerage's verbal disclosure, which
      // lib/video/verbal-disclosure.ts appends after trimming the script's closing punctuation).
      const approvedHead = approvedScript.replace(/[.!?\s]+$/, "").trim()
      if (!approvedHead || !String(text).trim().startsWith(approvedHead)) {
        return NextResponse.json({ error: "The narration differs from the script the agent approved — nothing was generated or charged.", refused: "delegated_render_not_authorized" }, { status: 409 })
      }
      const { createServiceClient: svcFor } = await import("@/lib/supabase/service")
      const { authorizeDelegatedRender } = await import("@/lib/marketing/agent-delegated-work")
      const delegated = await authorizeDelegatedRender(svcFor() as never, {
        brokerageId: auth.brokerageId ?? "", staffUserId: auth.userId ?? "", principalUserId: forAgent,
        assetId: String(body.delegated_asset_id ?? ""), videoProjectId: String(body.video_project_id ?? ""), script: approvedScript,
      })
      if (!delegated.ok) return NextResponse.json({ error: delegated.error, refused: "delegated_render_not_authorized" }, { status: delegated.status })
      speakerUserId = delegated.speakerUserId
    }

    // ─── Usage cap on TTS characters ────────────────────────────────────────
    const charCount = text.length
    const cap = await checkUsageCap({
      brokerageId: auth.brokerageId,
      metric: "tts_characters",
      addQuantity: charCount,
    })
    if (!cap.allowed) {
      return NextResponse.json({ error: cap.message, capExceeded: true }, { status: 429 })
    }

    // ONE SYNTHESIS PATH. This route used to re-implement the same buffered
    // POST /text-to-speech/{voice} that lib/voice/elevenlabs-tts.ts already
    // makes through the connector gateway — same endpoint, same headers, and a
    // hardcoded { stability: 0.5, similarity_boost: 0.75 } that was a copy of
    // that module's DEFAULT_VOICE_SETTINGS. Two callers of one provider, and
    // the copy was the one missing everything the module does around the call:
    // the connector gateway (self-healing + credential resolution), the vendor
    // BUDGET GATE, the per-character vendor-spend ledger, and a structured
    // errorCode instead of a flat 500.
    const tts = await synthesizeSpeech({
      text,
      voiceId: voice_id,
      modelId: model_id,
      brokerageId: auth.brokerageId ?? undefined,
      // Wave 156 (156S round 4): a caller's unit of "once" (the D-ID route's render attempt) — PREFIXED with the SESSION
      // tenant, so a body-supplied key can never reach another tenant's receipt; a repeat returns the same audio, uncharged.
      idempotencyKey: typeof idempotency_key === "string" && idempotency_key.trim() ? `tts_route:${auth.brokerageId}:${idempotency_key.trim().slice(0, 200)}` : null,
      voiceUse, speakerUserId, onCloneRefused: "hold", // wave 158 (158G) — see the gate block above
    })

    // A refused clone (wave 158): said as THAT, with the gate's own tenant-facing reason — not as a generic TTS failure.
    if (tts.errorCode === "voice_consent_refused") {
      return NextResponse.json({ error: tts.error ?? "That cloned voice can't be used for this.", errorCode: "voice_consent_refused", voiceGate: tts.voiceGate ?? null }, { status: 422 })
    }

    if (!tts.success || !tts.audioBuffer) {
      console.error("[ElevenLabs] TTS error:", tts.error)
      // The module's own error classes reach the caller: a quota pause and a
      // bad voice id are different problems and were both a 500 before.
      // THIS month's vendor budget is spent (the paid door refused before ElevenLabs): 402 + budgetExceeded, its own reason.
      if (tts.budgetExceeded) return NextResponse.json({ error: tts.error ?? "This month's vendor budget is used up — no audio was generated.", errorCode: tts.errorCode ?? "quota", budgetExceeded: true }, { status: 402 })
      const status = tts.errorCode === "quota" || tts.errorCode === "rate_limit" ? 429
        : tts.errorCode === "no_api_key" ? 503
        : tts.errorCode === "voice_not_found" ? 422
        : 500
      return NextResponse.json(
        { error: tts.error ?? "ElevenLabs TTS failed", errorCode: tts.errorCode ?? "unknown" },
        { status },
      )
    }

    // ─── Log TTS character usage on success ─────────────────────────────────
    // NOT on a replay (wave 157, lane 157G): a replay is the SAME audio a keyed earlier call already bought — no provider
    // call, no vendor charge — so the tenant's tts_characters meter must not count it a second time either.
    if (!tts.replayed) logMediaUsage({
      brokerageId: auth.brokerageId,
      metric: "tts_characters",
      quantity: charCount,
      agentId: auth.agentId,
      userId: auth.userId,
      sessionRef: voice_id,
      feature: "elevenlabs_tts",
    }).catch(() => {})

    const audioBuffer = tts.audioBuffer

    if (!upload_to_storage) {
      // Hand the bytes straight back to the caller.
      return new NextResponse(new Uint8Array(audioBuffer), {
        headers: {
          "Content-Type": "audio/mpeg",
          "Content-Disposition": 'attachment; filename="voiceover.mp3"',
        },
      })
    }

    // Upload to Supabase Storage for use in D-ID / listing voiceover pipeline.
    //
    // ONE MEDIA HOST. This was a bare `.storage.from("video-assets").upload(...)`
    // followed by a bare `.getPublicUrl(...)` — the only TTS byte in the tree
    // that did not ride lib/remotion/media-host.ts#hostRenderedMedia, while
    // lib/direct-mail/render-letter-audio.ts, lib/video/reel-voiceover.ts,
    // lib/podcast/auto-producer.ts and lib/voicedrop/orchestrate-voicedrop-send.ts
    // all do. Two things it therefore skipped: lib/storage/file-limits.ts
    // #checkUpload, so an oversized clip failed as an opaque storage refusal
    // instead of a readable ceiling; and lib/storage/document-buckets.ts
    // #issueBucketObjectUrl, so this call site decided a URL's class by itself.
    // `video-assets` is public-media, so the URL is unchanged — the point is
    // that nothing was checking, and a reclassification would have moved every
    // other TTS call site and silently missed this one.
    //
    // hostRenderedMedia THROWS on refusal (the Vercel Blob fallback that used to
    // swallow it is retired), so the failure is caught here and answered with
    // the same 500 the previous shape returned.
    const fileName = `tts/${auth.brokerageId}/${Date.now()}.mp3`
    let audioUrl: string
    try {
      const { hostRenderedMedia } = await import("@/lib/remotion/media-host")
      audioUrl = await hostRenderedMedia(supabase, fileName, audioBuffer, "audio/mpeg", "video-assets")
    } catch (uploadError: any) {
      console.error("[ElevenLabs] storage upload error:", uploadError?.message ?? uploadError)
      return NextResponse.json({ error: "Failed to upload audio to storage" }, { status: 500 })
    }

    return NextResponse.json({ success: true, audio_url: audioUrl, ...(tts.replayed ? { replayed: true } : {}) })
  } catch (error: any) {
    console.error("[ElevenLabs] tts error:", error)
    return NextResponse.json({ error: error.message ?? "Internal server error" }, { status: 500 })
  }
}
