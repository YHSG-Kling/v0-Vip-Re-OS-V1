"use server"

/**
 * AVATAR / VOICE CATALOG + PHOTO VIDEO (platform-locked engine: D-ID + ElevenLabs).
 *
 * BUSINESS RULE: the avatar/explainer-video engine is D-ID + ElevenLabs ONLY —
 * HeyGen is NOT used and there is no HeyGen branch anywhere in this file.
 *
 * This file was app/actions/heygen-avatars.ts, and its exports were named
 * getHeyGenAvatars / listHeygenVoices / HeyGenAvatar / HeyGenVoice long after
 * the last HeyGen call was removed. The names were kept "for backward-compat
 * with existing importers" — but a name is not a compatibility surface, it is
 * what the next reader believes. getHeyGenAvatars reads agent_avatar_assets
 * (D-ID) and listHeygenVoices calls api.elevenlabs.io; anyone auditing which
 * vendors this platform pays, or grepping for HeyGen before an integration
 * decision, would have found a live-looking HeyGen surface that does not exist.
 * Renamed after what each one actually calls. Behaviour is unchanged — this was
 * a rename and nothing else.
 */
import { createClient } from "@/lib/supabase/server"
import { DEFAULT_LANGUAGE } from "@/lib/video/multilingual-reel"

export interface AvatarOption {
  avatar_id: string
  avatar_name: string
  preview_image_url: string | null
  gender: string | null
  is_public: boolean
}

/**
 * Render a talking-head video from a still photo. Delegates to D-ID photo mode
 * (the /talks endpoint animates the headshot; voice is ElevenLabs TTS).
 */
export async function createTalkingPhotoVideo(params: {
  photoUrl: string
  script: string
  voiceId: string
}): Promise<{ success: boolean; videoId?: string; error?: string; requiresConfiguration?: boolean }> {
  // D-ID only (wave 157, lane 157G): the voices this picker offers are ElevenLabs PREMADE voices, which D-ID speaks from
  // its own integrated catalogue — our ElevenLabs key is neither needed nor sent (lib/did/speech-route.ts).
  if (!(process.env.DID_API_KEY ?? "").trim()) {
    return {
      success: false,
      requiresConfiguration: true,
      error: "Avatar video isn't available yet — the video provider is not connected for this platform.",
    }
  }

  // THE SESSION'S PERSON AND TENANT (wave 159 Dec 23 round B, lane MD2d — P0-2). A "use server" export is a public endpoint: an
  // anonymous POST, or a seat whose tenant could not be read, reached D-ID with an empty tenant — and lib/did generateVideo's
  // consent gate judges a photo against the TENANT's agent face records (lib/did/avatar-consent-gate.ts tenantFaceOwners), so with
  // no tenant a withdrawn agent's stored headshot animated. Both are required now, from the session, and a refused read refuses.
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user?.id) return { success: false, error: "Sign in to make an avatar video." }
  const { data: userRow, error: userErr } = await supabase.from("users").select("brokerage_id").eq("id", user.id).maybeSingle()
  if (userErr) return { success: false, error: "Your account could not be read right now, so no avatar video was made. Please try again in a moment." }
  const brokerageId: string = userRow?.brokerage_id ?? ""
  if (!brokerageId) return { success: false, error: "Your account has no brokerage on file, so no avatar video was made." }

  const { generateVideo } = await import("@/lib/did")
  const result = await generateVideo({
    script: params.script,
    voiceId: params.voiceId && params.voiceId !== "default" ? params.voiceId : undefined,
    avatarImageUrl: params.photoUrl,
    brokerageId,
    // The session user speaks: a clone id in the body must be theirs (lib/did/speech-route.ts, wave 157 157G). Only
    // when a voice was NAMED — "default" is the person's explicit pick of D-ID's default voice, honoured as chosen (a speaker
    // named with no voice would be spoken in THEIR clone instead: resolveVoiceOwnership's speaker_profile rule). Lane MD2d (P0-2):
    // the FACE no longer depends on it — the photo is judged against every agent of the session tenant (brokerageId above), the
    // session user's own face records among them, so "default" no longer skips the consent gate.
    agentUserId: params.voiceId && params.voiceId !== "default" ? user.id : undefined,
  })
  if (result.status === "error") {
    return { success: false, error: result.note ?? "D-ID render failed" }
  }
  return { success: true, videoId: result.videoId }
}

export interface VoiceOption {
  voice_id: string
  name: string
  language: string
  gender: string | null
  /** ElevenLabs' own classification. Only "premade" ever reaches a caller. */
  category: string
  /** The label line a picker renders under the name, when ElevenLabs has one. */
  description: string | null
}

/**
 * List the ElevenLabs STOCK voices available to the platform.
 *
 * PREMADE ONLY — THIS IS A SAFETY FILTER, NOT A TIDY-UP. Every agent's Instant
 * Voice Clone is created through /api/elevenlabs/voice-clone against the ONE
 * platform ElevenLabs account, so GET /v1/voices returns this brokerage's
 * clones — and every other brokerage's — right alongside the stock library.
 * Rendering that list unfiltered in a picker would offer agent A the cloned
 * voice of agent B, which is the audio form of this platform's standing rule
 * that nobody else's likeness is ever used. ElevenLabs tags its own library
 * `category: "premade"` and everything created via /voices/add as "cloned" /
 * "generated" / "professional"; only "premade" is returned here, and a voice
 * with no category at all is dropped rather than assumed safe.
 *
 * HeyGen voice listing is removed — the only voice engine is ElevenLabs.
 */
export async function listElevenLabsVoices(): Promise<{ success: boolean; voices: VoiceOption[] }> {
  const apiKey = process.env.ELEVENLABS_API_KEY
  if (!apiKey) return { success: false, voices: [] }
  // GATE (wave 155, lane 155R5 — CLAUDE.md §4): a "use server" export is a public endpoint, and this one spent the ONE platform
  // ElevenLabs key on every anonymous POST. A signed-in seat is required before the provider is called; a refusal is the same
  // `{ success: false }` the caller already falls back from (Twin Studio keeps its static voice list).
  const { data: { user } } = await (await createClient()).auth.getUser()
  if (!user) return { success: false, voices: [] }
  // Official server SDK adapter (lib/providers/elevenlabs/client.ts) — same
  // GET /v1/voices endpoint, same price, no more hand-rolled response mapping.
  const { listVoices } = await import("@/lib/providers/elevenlabs/client")
  const res = await listVoices(apiKey)
  if (!res.ok || !res.data) return { success: false, voices: [] }
  const voices: VoiceOption[] = res.data
    .filter((v) => typeof v?.voiceId === "string" && v.category === "premade")
    .map((v) => ({
      voice_id: v.voiceId,
      name: v.name ?? v.voiceId,
      language: v.labels?.language ?? v.fineTuning?.language ?? DEFAULT_LANGUAGE,
      gender: v.labels?.gender ?? null,
      category: "premade",
      description: typeof v.description === "string" && v.description.trim()
        ? v.description.trim()
        : [v.labels?.accent, v.labels?.description].filter(Boolean).join(", ") || null,
    }))
  return { success: true, voices }
}

/**
 * List the D-ID avatars (agent_avatar_assets) available to the current agent.
 * Returns ready avatars only, mapped into the legacy AvatarOption shape so
 * existing UI consumers keep working without a structural change.
 */
export async function getDidAvatars(): Promise<{ success: boolean; avatars: AvatarOption[] }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user?.id) return { success: false, avatars: [] }

  const { data: agentRow } = await supabase
    .from("agents")
    .select("id")
    .eq("user_id", user.id)
    .maybeSingle()
  if (!agentRow?.id) return { success: true, avatars: [] }

  const { data: assets } = await supabase
    .from("agent_avatar_assets")
    .select("did_avatar_id, label, source_url, source_type, status")
    .eq("agent_id", agentRow.id)
    .eq("status", "ready")

  const avatars: AvatarOption[] = (assets ?? [])
    .filter((a: any) => a.did_avatar_id)
    .map((a: any) => ({
      avatar_id: a.did_avatar_id,
      avatar_name: a.label ?? "My Avatar",
      preview_image_url: a.source_type === "photo" ? (a.source_url ?? null) : null,
      gender: null,
      is_public: false,
    }))
  return { success: true, avatars }
}
