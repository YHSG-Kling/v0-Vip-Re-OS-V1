import { NextRequest, NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { synthesizeSpeechStream, FALLBACK_VOICE_ID } from "@/lib/voice/elevenlabs-tts"
import { resolveSelfVoice, type ResolvedVoice } from "@/lib/voice/voice-resolver"
import { resolveVideoIdentity } from "@/lib/video/video-identity"
import { resolveOpenSimliSession, claimSimliSpeechTurn } from "@/lib/did/live-session-metering"
import { elevenLabsModelForLane, ELEVENLABS_REALISM_VOICE_SETTINGS } from "@/lib/video/realism-profile"

/**
 * Voice TTS endpoint — streams ElevenLabs audio in the agent's cloned voice.
 * Defaults to mp3; `format: "pcm_16000"` returns raw PCM16 mono 16kHz
 * instead (wave 62 — the Simli live-agent fail-over leg feeds this straight
 * to simli-client's sendAudioData, which requires exactly that format; no
 * other caller sets it, so every existing caller is byte-for-byte
 * unaffected).
 *
 * Used by the InternalAIAssistant to speak responses in the agent's own
 * voice (instead of the browser's generic SpeechSynthesis voice), and by
 * SimliFaceSession for the Simli fail-over leg. Falls back gracefully —
 * caller checks status and uses browser TTS / same-brain text chat on
 * failure.
 *
 * TWO AUTH BRANCHES (lane 63B — anonymous embed/site visitors 401'd on the
 * Simli fail-over leg before this landed, because the route was gated on a
 * Supabase session with no other door in):
 *
 *   · `liveSessionId` present — the Simli face-render leg, portal contact OR
 *     anonymous embed/site visitor alike. Tenant/agent are resolved OFF THE
 *     `live_agent_sessions` ROW via resolveOpenSimliSession (CLAUDE.md §4:
 *     never from the body) — same open+fresh+provider==='simli' proof
 *     app/api/live-agent/simli-turn/route.ts requires for the brain relay,
 *     shared from lib/did/live-session-metering.ts rather than copied here.
 *     The voice is the assigned agent's — resolveVideoIdentity(purpose:
 *     "contact_facing"), the SAME resolver every other client-facing surface
 *     uses (lib/voice/voice-resolver.ts's own header names it the survivor);
 *     never resolveSelfVoice, which is SELF-listening only and would resolve
 *     to nothing for a contact/anonymous caller who is not an agent.
 *   · No `liveSessionId` — BYTE-IDENTICAL to the pre-existing path: Supabase
 *     session required, resolveSelfVoice(user.id) for the signed-in agent
 *     talking to their OWN InternalAIAssistant.
 *
 * POST /api/internal/voice-tts
 *   body: { text: string, format?: "pcm_16000", liveSessionId?: string, speechTurnId?: string }
 *   (with liveSessionId, `text` must be the reply simli-turn issued under `speechTurnId`: R2C-04, wave 159)
 *   returns: audio/mpeg (default) or audio/pcm stream OR 401/404/409/500 with reason
 */
export async function POST(req: NextRequest) {
  let body: { text?: string; format?: string; liveSessionId?: string; speechTurnId?: string } = {}
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 })
  }

  const text = (body.text ?? "").trim()
  if (!text) {
    return NextResponse.json({ error: "Missing text" }, { status: 400 })
  }
  if (text.length > 2000) {
    return NextResponse.json({ error: "Text too long (max 2000 chars)" }, { status: 400 })
  }
  // WHITELISTED, not passed through raw — an unrecognized format falls back
  // to mp3 rather than forwarding an arbitrary string to ElevenLabs.
  const outputFormat = body.format === "pcm_16000" ? ("pcm_16000" as const) : undefined
  const liveSessionId = (body.liveSessionId ?? "").trim() || null

  let resolved: ResolvedVoice
  // Wave 158 (158G): WHO is listening. The signed-in branch is the voice's own owner hearing their own assistant;
  // the Simli branch is a contact or visitor — no speaker, so the gate judges the clone by its consent alone.
  let speakerUserId: string | null = null
  // Wave 159 (159M): THE TENANT OF THE SIMLI LEG'S SPEECH — read off the session row, never the body. It was never passed
  // to the voice door, so (a) the cloned-voice gate judged every agent's clone against NO tenant and refused it
  // ("voice_not_yours" — lib/did/speech-route.ts decideCloneEligibility requires the tenant), which is why the backup live
  // face never spoke in the agent's voice: every turn came back 502; and (b) the characters were booked as platform spend
  // with no tenant ceiling and no tenant receipt. The signed-in branch now reads the SESSION user's own tenant (159A4).
  let ttsBrokerageId: string | null = null
  if (liveSessionId) {
    // ── Simli fail-over leg: session-scoped, no Supabase session required ──
    const svc = createServiceClient()
    const openSession = await resolveOpenSimliSession(svc, liveSessionId)
    if (!openSession.ok) {
      return NextResponse.json({ error: openSession.error }, { status: openSession.status })
    }
    // ── ONLY THE BRAIN'S OWN REPLY, ONCE (wave 159, lane 159F4 — R2C-04) ─────────────────────────────────────────────────
    // This branch needs no Supabase session, and the embed door hands a live session id to any visitor, so a caller-supplied
    // free text spoke in the agent's CLONED voice. Now the text must be the reply app/api/live-agent/simli-turn produced for
    // this session's current turn (its sha256, under the turn id it issued), and the turn is claimed (a counted compare-and-set,
    // exactly one row) BEFORE the voice is resolved or any provider is reached. Anything else is refused: nothing synthesized.
    const claim = await claimSimliSpeechTurn(svc, openSession.session.id, (body.speechTurnId ?? "").trim() || null, text)
    if (!claim.ok) {
      return NextResponse.json({ error: claim.error, code: "speech_turn_refused" }, { status: claim.status })
    }
    const { agentId, brokerageId } = openSession.session
    ttsBrokerageId = brokerageId
    if (!agentId) {
      return NextResponse.json({ error: "session has no agent assigned" }, { status: 409 })
    }
    const { data: agentRow, error: agentErr } = await svc
      .from("agents")
      .select("user_id")
      .eq("id", agentId)
      .maybeSingle()
    if (agentErr || !agentRow?.user_id) {
      return NextResponse.json({ error: "assigned agent not found" }, { status: 404 })
    }
    const identity = await resolveVideoIdentity(svc, {
      brokerageId,
      agentUserId: agentRow.user_id,
      purpose: "contact_facing",
    })
    resolved = identity.voiceId
      ? { voiceId: identity.voiceId, source: "agent_clone" }
      : { voiceId: FALLBACK_VOICE_ID, source: "platform_fallback" }
  } else {
    // ── Existing signed-in path — the pre-lane-63B shape, plus the session user's own tenant (wave 159) ──
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }
    // WAVE 159 (159A4, handed over by 159M): the signed-in speech's tenant is the SESSION user's own brokerage — read off their
    // users row, never a body. It passed `brokerageId: null`, so the cloned-voice gate (which requires the tenant) refused the
    // agent's OWN assistant clone on every turn — the same defect 159M fixed on the Simli leg — and the characters were booked
    // with no tenant ceiling. A refused read refuses (no speech on an unknown tenant).
    const { data: me, error: meErr } = await supabase.from("users").select("brokerage_id").eq("id", user.id).maybeSingle()
    if (meErr) {
      return NextResponse.json({ error: "Your account could not be read — no speech was produced." }, { status: 503 })
    }
    ttsBrokerageId = (me as { brokerage_id: string | null } | null)?.brokerage_id ?? null
    // Resolve self-voice (honors voice_preference: clone vs generic choice) —
    // the SAME resolver for both formats; a Simli turn speaks in the same
    // cloned voice the browser-TTS path already uses, never a second identity.
    resolved = await resolveSelfVoice(user.id)
    speakerUserId = user.id
  }

  // WAVE 58: model + voice_settings resolved via the ONE selectors (§6) —
  // elevenLabsModelForLane("phone_realtime") (this is real-time, interactive
  // TTS: the agent is waiting for the assistant to start talking, same
  // register as the phone receptionist's live turn) and
  // ELEVENLABS_REALISM_VOICE_SETTINGS (lib/video/realism-profile.ts) — instead
  // of a hand-rolled literal that SILENTLY OVERRODE the tuned realism default
  // synthesizeSpeechStream already falls back to (its own DEFAULT_VOICE_SETTINGS
  // IS ELEVENLABS_REALISM_VOICE_SETTINGS) with the untuned, pre-wave-55 numbers.
  const result = await synthesizeSpeechStream({
    text,
    voiceId: resolved.voiceId,
    // wave 158 (158G): the cloned-voice gate's use + speaker. The Simli leg is the live avatar agent speaking.
    voiceUse: liveSessionId ? "live_avatar_agent" : "standalone_tts", speakerUserId,
    brokerageId: ttsBrokerageId,
    modelId: elevenLabsModelForLane("phone_realtime"),
    voiceSettings: ELEVENLABS_REALISM_VOICE_SETTINGS,
    outputFormat,
  })

  if (!result.success || !result.response) {
    return NextResponse.json(
      { error: result.error ?? "TTS failed", code: result.errorCode },
      { status: 502 }
    )
  }

  // Pipe ElevenLabs response straight to client
  return new Response(result.response.body, {
    status: 200,
    headers: {
      "Content-Type": outputFormat ? "audio/pcm" : "audio/mpeg",
      "Cache-Control": "no-store",
      "X-Voice-Source": resolved.source,
    },
  })
}
