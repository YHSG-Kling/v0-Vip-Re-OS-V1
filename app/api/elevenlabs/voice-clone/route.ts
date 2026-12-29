/**
 * POST /api/elevenlabs/voice-clone
 * Clones an agent's voice via ElevenLabs Instant Voice Clone API.
 * Much cheaper than HeyGen voice cloning for high-volume TTS.
 *
 * Body: { name: string, sample_audio_urls: string[], profile_id: string }
 * Returns: { elevenlabs_voice_id: string }
 */

import { bestEffort } from "@/lib/db/best-effort"
import { type NextRequest, NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { requireAuth } from "@/lib/kernel/api-auth"
import { requireStaffCaller } from "@/lib/auth/require-caller"
import { checkUsageCap } from "@/lib/usage/check-cap"
import { logMediaUsage } from "@/lib/usage/log-media-usage"
import { callConnector } from "@/lib/agentic-os/connector-gateway"
import { isAdminOrBroker } from "@/lib/auth/resolve-user-role"

const EL_API_BASE = "https://api.elevenlabs.io/v1"

/** app/actions/twin-studio-upload.ts VOICE_BUCKET — where every voice sample this platform records is stored. */
const VOICE_SAMPLE_BUCKET = "twin-voice-samples"

/**
 * R3-02 (wave 159, 159F4): a sample URL is admitted only when it is this platform's own storage, in the voice-sample bucket,
 * under `<session tenant>/<scope>/` (scope = the caller's agent id, or "isa" for the tenant ISA voice). No storage URL
 * configured → nothing is admitted (fail closed). Not exported: a route module may export only its handlers.
 */
function isOwnVoiceSampleUrl(raw: unknown, brokerageId: string, scope: string): boolean {
  if (typeof raw !== "string" || !brokerageId || !scope) return false
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL
  if (!base) return false
  let u: URL, b: URL
  try { u = new URL(raw); b = new URL(base) } catch { return false }
  if (u.protocol !== "https:" && !(u.protocol === "http:" && b.protocol === "http:")) return false
  if (u.origin !== b.origin || u.username || u.password) return false
  const prefix = `/storage/v1/object/public/${VOICE_SAMPLE_BUCKET}/${brokerageId}/${scope}/`
  return u.pathname.startsWith(prefix) && u.pathname.length > prefix.length && !u.pathname.slice(prefix.length).includes("/")
}

export async function POST(request: NextRequest) {
  // Hoisted so the outer catch can still fail the training job — an unexpected
  // throw is exactly the case where a 'queued' row would otherwise be stranded.
  let trainingIdForCleanup: string | undefined
  let trainingScopeForCleanup: { brokerageId: string; profileId: string } | undefined
  try {
    const supabase = await createClient()
    const auth = await requireAuth(supabase)
    if (!auth.ok) return auth.response
    // wave 159 (159F6 pass 2): the staff-seat floor — a client or vendor seat is refused before any read, write, send or spend
    const seat = await requireStaffCaller()
    if (!seat.ok) return NextResponse.json({ error: seat.error }, { status: seat.reason === "unauthenticated" ? 401 : 403 })

    const apiKey = process.env.ELEVENLABS_API_KEY
    if (!apiKey) {
      return NextResponse.json({ error: "ElevenLabs API key not configured" }, { status: 503 })
    }

    const body = await request.json()
    const { name, sample_audio_urls, profile_id, training_id, twin_id, isa_default } = body as {
      name: string
      sample_audio_urls: string[]
      /** Legacy: writes the clone to agent_voice_profiles (per-agent default). */
      profile_id?: string
      /** Guided capture: the voice_clone_training row this render belongs to.
       *  When present the outcome is RECONCILED onto that job (which is what
       *  promotes the profile + fires the kernel's VOICE_CLONE_READY), instead
       *  of the profile being flipped behind the job's back. */
      training_id?: string
      /** Twin Studio: writes the clone to a specific agent_avatar_assets row. */
      twin_id?: string
      /** ISA voice settings: saves the clone as the brokerage's default ISA voice
       *  (brokerages.default_isa_voice_id). Broker/admin only. */
      isa_default?: boolean
    }

    if (!name || !Array.isArray(sample_audio_urls) || sample_audio_urls.length < 1) {
      return NextResponse.json(
        { error: "Missing required fields: name, sample_audio_urls (min 1)" },
        { status: 400 }
      )
    }
    if (!profile_id && !twin_id && !isa_default) {
      return NextResponse.json(
        { error: "One of profile_id (legacy), twin_id (Twin Studio), or isa_default is required" },
        { status: 400 }
      )
    }
    // VOICE CONSENT AT ENROLLMENT (wave 157, lane 157G round 2 — m1125, lib/did/voice-consent.ts). The page sends the
    // wording VERSION the person was shown and their confirmation; it is checked HERE, before any spend, and recorded
    // once the clone exists. Absent → the clone is still made (the existing pages keep working) but cannot SPEAK until its
    // owner confirms consent (lib/did/speech-route.ts refuses it with the one-step fix). A wrong / stale version is refused.
    const consentIn = (body as { voice_consent?: { version?: unknown; confirmed?: unknown } }).voice_consent
    if (consentIn !== undefined) {
      const { VOICE_CONSENT_WORDING } = await import("@/lib/did/contract")
      if (consentIn?.confirmed !== true || consentIn?.version !== VOICE_CONSENT_WORDING.version) {
        return NextResponse.json({ error: "Please tick the voice consent box (the wording on the page has been updated — reload if it persists). No voice was cloned.", consentRequired: true }, { status: 400 })
      }
    }
    if (training_id && !profile_id) {
      return NextResponse.json(
        { error: "training_id must be sent with the profile_id the job belongs to" },
        { status: 400 }
      )
    }

    // A guided-capture job is already sitting at 'queued' when this route is
    // called. Every failure path below has to move it to 'failed', or the
    // profile is stranded at 'training' forever and the agent is told to wait
    // for a job that will never finish.
    trainingIdForCleanup = training_id

    // WAVE 155 (lane 155S1): the training-job writer is no longer a public "use server" export — it lives in the plain server
    // module lib/voice/voice-clone-training.ts and takes THIS session's tenant and the profile the request names, so a
    // training_id of another tenant (or of another profile) is refused there with nothing written.
    const trainingScope = { brokerageId: auth.brokerageId, profileId: String(profile_id ?? "") }
    trainingScopeForCleanup = trainingScope
    const failJob = async (message: string) => {
      if (!training_id) return
      try {
        const { updateTrainingJobStatus } = await import("@/lib/voice/voice-clone-training")
        await updateTrainingJobStatus(training_id, "failed", undefined, message, trainingScope)
      } catch (err) {
        console.error("[voice-clone] could not mark training job failed:", err)
      }
    }
    // Setting the brokerage-wide default ISA voice is a broker/admin action.
    if (isa_default && !isAdminOrBroker({ user_type: auth.userType })) {
      return NextResponse.json({ error: "Only broker / admin can set the default ISA voice" }, { status: 403 })
    }

    // ─── WHOSE VOICE (wave 159, 159F4 — R3-02), decided BEFORE any download, cap, budget or provider call ───────────────
    // THE DATABASE HALF is lane 159B2's packet supabase/migrations/m1387-a-voice-profile-is-written-only-by-the-person-whose-voice-it-is.sql
    // (written, not applied). The one session-client write kept here is the caller's own profile row, which that packet admits.
    // requireAuth says who is calling, not whose profile or twin this is. The profile branch wrote `.eq("id", profile_id)`
    // on a client whose row policy is tenant-wide, then set agents.voice_id for whatever agent that profile named — so agent
    // A could put a voice A chose on agent B. Nobody clones a voice FOR another person (not a tenant admin either): the
    // spoken consent the provider requires is the person's own. The profile / twin must be in the SESSION tenant and belong
    // to the caller's own agent row (agents.user_id = the session user, resolved by requireAuth). The training job is
    // scoped to that profile (lib/voice/voice-clone-training.ts), so it follows. A refusal touches nothing — not even the
    // other person's training job.
    const notYours = () => NextResponse.json(
      { error: "That voice profile is not yours. A voice can only be cloned by the person whose voice it is. No voice was cloned." },
      { status: 404 },
    )
    if (profile_id) {
      if (!auth.agentId) return notYours()
      const { data: ownProfile, error: ownProfileErr } = await supabase
        .from("agent_voice_profiles")
        .select("id, agent_id, brokerage_id")
        .eq("id", profile_id)
        .eq("brokerage_id", auth.brokerageId)
        .maybeSingle()
      if (ownProfileErr) return NextResponse.json({ error: "Your voice profile could not be read. No voice was cloned." }, { status: 503 })
      if (!ownProfile || ownProfile.agent_id !== auth.agentId) return notYours()
    }
    if (twin_id) {
      if (!auth.agentId) return NextResponse.json({ error: "Twin not found" }, { status: 404 })
      const { data: ownTwin, error: ownTwinErr } = await supabase
        .from("agent_avatar_assets")
        .select("id, agent_id")
        .eq("id", twin_id)
        .eq("brokerage_id", auth.brokerageId)
        .maybeSingle()
      if (ownTwinErr) return NextResponse.json({ error: "Your twin could not be read. No voice was cloned." }, { status: 503 })
      // 404 rather than 403: a distinct "forbidden" would confirm the twin id exists.
      if (!ownTwin || ownTwin.agent_id !== auth.agentId) return NextResponse.json({ error: "Twin not found" }, { status: 404 })
    }
    // SAMPLES (R3-02): only this tenant's own voice-sample storage, under the caller's own folder (the paths
    // app/actions/twin-studio-upload.ts writes: <tenant>/<agent>/… and, for the tenant ISA voice, <tenant>/isa/…). An arbitrary
    // URL was fetched server-side — another person's recording, or an internal address (an SSRF shape).
    const sampleScope = isa_default ? "isa" : (auth.agentId ?? "")
    if (!sampleScope || !sample_audio_urls.every((u) => isOwnVoiceSampleUrl(u, auth.brokerageId, sampleScope))) {
      return NextResponse.json(
        { error: "Voice samples must be recordings you uploaded here. Record or upload them again on this page. No voice was cloned." },
        { status: 400 },
      )
    }

    // ─── Usage cap on voice clone creation ──────────────────────────────────
    const cap = await checkUsageCap({
      brokerageId: auth.brokerageId,
      metric: "voice_clones_created",
      addQuantity: 1,
    })
    if (!cap.allowed) {
      await failJob(cap.message ?? "Voice clone usage cap reached")
      return NextResponse.json({ error: cap.message, capExceeded: true }, { status: 429 })
    }

    // Download and attach audio samples as multipart/form-data
    const formData = new FormData()
    formData.append("name", name)
    formData.append("description", `Agent voice clone for ${auth.user.email}`)

    for (const url of sample_audio_urls) {
      const audioRes = await fetch(url)
      if (!audioRes.ok) {
        await failJob(`Failed to fetch audio sample: ${url}`)
        return NextResponse.json({ error: `Failed to fetch audio sample: ${url}` }, { status: 400 })
      }
      const blob = await audioRes.blob()
      formData.append("files", blob, "sample.mp3")
    }

    // Through Connection OS. Multipart is a first-class bodyType on the gateway
    // (m333) rather than a raw fetch: this is a real egress that spends money
    // and creates a durable asset, so it belongs in the same place as every
    // other one — self-healing on a field rename, credential resolution, and
    // connector-health attribution.
    // THE PAID DOOR (wave 156, lane 156S) — lib/vendor-governance/paid-egress.ts runPaidEgress: the SESSION tenant's
    // vendor budget before ElevenLabs is reached (an over-budget tenant mints no new paid asset), a receipt, the clone
    // booked once on success (its price is plan-included, so it books as a unit at price_state 'unknown', never a guess),
    // and ONE clone per training job — a retried job replays the voice it already created.
    const { runPaidEgress } = await import("@/lib/vendor-governance/paid-egress")
    type CloneRes = import("@/lib/agentic-os/connector-gateway").GatewayResponse<{ voice_id?: string; detail?: { message?: string } }>
    const paid = await runPaidEgress<CloneRes>({
      brokerageId: auth.brokerageId, vendor: "elevenlabs", usageType: "voice_clone", action: "voice.clone.create",
      estimatedCostUsd: 0, units: 1, priceUnknown: true,
      subject: { type: "voice_clone", id: null, ref: training_id ? String(training_id) : null },
      actor: { type: "user", userId: auth.userId },
      idempotencyKey: training_id ? `voice_clone:${training_id}` : null, systemSource: "voice_clone",
    }, () => callConnector<{ voice_id?: string; detail?: { message?: string } }>({
      connector: "elevenlabs",
      baseUrl: EL_API_BASE,
      path: "/voices/add",
      method: "POST",
      auth: { style: "header", name: "xi-api-key", value: apiKey },
      bodyType: "multipart",
      body: formData,
    }), (r) => ({ ok: r.ok && !!r.data?.voice_id, providerRef: r.data?.voice_id ?? null, error: r.ok ? null : (r.error ?? null) }))
    if (!paid.ran && paid.reason === "budget_refused") {
      await failJob("Vendor budget exceeded — voice clone paused")
      return NextResponse.json({ error: "Your plan's monthly vendor budget is used up — the voice was not cloned.", budgetExceeded: true }, { status: 402 })
    }
    const elRes: CloneRes = paid.ran ? paid.result : { ok: !!paid.providerRef, status: 200, data: { voice_id: paid.providerRef ?? undefined }, headers: {}, drift: null, error: paid.providerRef ? null : paid.detail }

    const elData = elRes.data ?? {}

    if (!elRes.ok || !elData.voice_id) {
      console.error("[ElevenLabs] voice clone error:", elRes.error ?? elData)
      const message = elData.detail?.message ?? elRes.error ?? "ElevenLabs voice clone failed"
      await failJob(message)
      return NextResponse.json({ error: message }, { status: 500 })
    }

    const elevenlabs_voice_id: string = elData.voice_id
    // Records the consent given with THIS sample (the session user; the voice's agent = the session agent, or none for the
    // tenant's ISA voice). A refused record does not undo the clone — it reports "not_recorded" and the voice stays
    // unusable until confirmed, which is the safe direction.
    const recordEnrollmentConsent = async (agentId: string | null): Promise<"recorded" | "not_recorded" | "not_given"> => {
      if (consentIn === undefined) return "not_given"
      const { createServiceClient } = await import("@/lib/supabase/service")
      const { recordVoiceConsent } = await import("@/lib/did/voice-consent")
      // Wave 158 (158G): the uses the person ticked ride in `voice_consent.uses` (lib/did/contract.ts CLONED_VOICE_USES —
      // recordVoiceConsent refuses anything outside it); the voice OWNER is the session user who recorded the sample.
      // No provider challenge is attached: this door makes an ElevenLabs INSTANT clone (/v1/voices/add) in the platform
      // account, whose provider evidence class is HELD (contract.ts IVC_OWNER_DECISION) — the row is recorded, and the gate
      // keeps the voice from speaking until the owner lifts the hold or the voice is re-made on a permitted path.
      const uses = (consentIn as { uses?: unknown } | undefined)?.uses
      const r = await recordVoiceConsent(createServiceClient(), {
        brokerageId: auth.brokerageId, agentId, voiceId: elevenlabs_voice_id, consentedByUserId: auth.userId,
        version: String(consentIn?.version ?? ""), source: "enrollment",
        voiceOwnerUserId: auth.userId,
        ...(Array.isArray(uses) ? { allowedUses: uses.filter((u): u is import("@/lib/did/contract").ClonedVoiceUse => typeof u === "string") } : {}),
      })
      if (!r.ok) console.error("[voice-clone] voice consent not recorded:", r.error)
      return r.ok ? "recorded" : "not_recorded"
    }
    const sample_url = sample_audio_urls[0] ?? null

    // ISA voice path: save the clone as the brokerage's default ISA voice, so the
    // AI ISA speaks in this custom voice when no per-agent clone applies.
    if (isa_default) {
      await bestEffort(supabase
        .from("brokerages")
        .update({ default_isa_voice_id: elevenlabs_voice_id })
        .eq("id", auth.brokerageId), "the clone exists and is returned; the brokerage default can be set again from voice settings")

      logMediaUsage({
        brokerageId: auth.brokerageId,
        metric: "voice_clones_created",
        quantity: 1,
        agentId: auth.agentId,
        userId: auth.userId,
        sessionRef: elevenlabs_voice_id,
        feature: "isa_default_voice",
        metadata: { isa_default: true },
      }).catch(() => {})

      return NextResponse.json({ success: true, elevenlabs_voice_id, voice_consent: await recordEnrollmentConsent(null) })
    }

    // Twin Studio path: bind the clone to a specific twin row.
    // The twin's voice is promoted to agents.voice_id only when the user
    // sets the twin as default (handled in app/actions/twin-studio.ts).
    if (twin_id) {
      const { data: twin } = await supabase
        .from("agent_avatar_assets")
        .select("id, agent_id")
        .eq("id", twin_id)
        .eq("brokerage_id", auth.brokerageId)
        .maybeSingle()
      // OWNERSHIP CHECK. requireAuth establishes WHO is calling but says nothing
      // about whether this twin is theirs, and `agent_id` was selected above and
      // then never compared — so any authenticated agent could bind a voice
      // clone onto another agent's twin (an IDOR on a voice identity, and it
      // spends the victim's ElevenLabs quota to do it).
      //
      // app/actions/twin-studio.ts::attachVoiceToTwin — the server action that
      // does the same job — has always had this guard
      // (`twin.agent_id !== ctx.agentId`). This route is the survivor the UI
      // actually calls, and it was the one missing it.
      //
      // 404 rather than 403, deliberately: a distinct "forbidden" would confirm
      // that a twin id exists, which is itself the enumeration this closes.
      if (!twin || twin.agent_id !== auth.agentId) {
        return NextResponse.json({ error: "Twin not found" }, { status: 404 })
      }
      const { error: voiceLinkErr } = await supabase
        .from("agent_avatar_assets")
        .update({
          voice_id: elevenlabs_voice_id,
          voice_sample_url: sample_url,
          updated_at: new Date().toISOString(),
        })
        .eq("id", twin_id)
      if (voiceLinkErr) return NextResponse.json({ error: `The voice was cloned but could not be attached to the twin: ${voiceLinkErr.message}` }, { status: 500 })

      logMediaUsage({
        brokerageId: auth.brokerageId,
        metric: "voice_clones_created",
        quantity: 1,
        agentId: auth.agentId,
        userId: auth.userId,
        sessionRef: elevenlabs_voice_id,
        feature: "twin_studio",
        metadata: { twin_id },
      }).catch(() => {})

      return NextResponse.json({ success: true, elevenlabs_voice_id, voice_consent: await recordEnrollmentConsent(auth.agentId ?? null) })
    }

    // Per-agent profile path.
    //
    // training_status MUST reach 'ready' as part of recording the voice id.
    // ElevenLabs Instant Voice Clone is SYNCHRONOUS — /voices/add returned the
    // voice_id above — so the moment the id is saved the clone IS usable, and
    // there is no later provider callback to promote it. The row is created
    // 'not_started' and every reader gates on training_status = 'ready', so
    // writing the id alone leaves a working clone permanently invisible.
    //
    // TWO WAYS IN, ONE OUTCOME:
    //   · guided capture sends training_id → the outcome is reconciled onto the
    //     voice_clone_training row, which promotes the profile, writes the
    //     lifecycle events and fires VOICE_CLONE_READY through the kernel.
    //   · quick upload sends profile_id alone → the profile is promoted here.
    if (training_id) {
      try {
        const { updateTrainingJobStatus } = await import("@/lib/voice/voice-clone-training")
        await updateTrainingJobStatus(training_id, "completed", {
          voice_id: elevenlabs_voice_id,
          sample_count: sample_audio_urls.length,
        }, undefined, trainingScope)
      } catch (err: any) {
        console.error("[voice-clone] training reconciliation failed:", err)
        return NextResponse.json(
          { error: `Voice was cloned but could not be saved: ${err?.message ?? "reconciliation failed"}` },
          { status: 500 },
        )
      }
    } else {
      // R3-02: the caller's own profile in the session tenant only (re-asserted on the write), counted — zero rows is a failure.
      const { data: promoted, error: profileError } = await supabase
        .from("agent_voice_profiles")
        .update({ elevenlabs_voice_id, training_status: "ready" })
        .eq("id", profile_id!)
        .eq("agent_id", auth.agentId!)
        .eq("brokerage_id", auth.brokerageId)
        .select("id")
      if (!profileError && (!Array.isArray(promoted) || promoted.length !== 1)) {
        return NextResponse.json({ error: "Voice was cloned but could not be saved to your voice profile." }, { status: 500 })
      }
      if (profileError) {
        // The clone exists at ElevenLabs but we could not record it. Say so —
        // reporting success here would strand a voice nothing can find.
        console.error("[voice-clone] profile update failed:", profileError.message)
        return NextResponse.json(
          { error: `Voice was cloned but could not be saved: ${profileError.message}` },
          { status: 500 },
        )
      }
    }

    // R3-02: the voice is promoted onto the CALLER'S OWN agent row in the session tenant — never the agent a profile id names.
    try {
      if (auth.agentId) {
        const { syncAgentVoiceId } = await import("@/lib/voice/sync-voice-id")
        const synced = await syncAgentVoiceId({ agentId: auth.agentId, brokerageId: auth.brokerageId, elevenlabsVoiceId: elevenlabs_voice_id })
        if (!synced.success) console.warn("[elevenlabs/voice-clone] sync to agents.voice_id refused:", synced.error)
      }
    } catch (err) {
      console.warn("[elevenlabs/voice-clone] sync to agents.voice_id failed:", err)
    }

    logMediaUsage({
      brokerageId: auth.brokerageId,
      metric: "voice_clones_created",
      quantity: 1,
      agentId: auth.agentId,
      userId: auth.userId,
      sessionRef: elevenlabs_voice_id,
      feature: training_id ? "voice_guided_capture" : "voice_quick_upload",
      metadata: { profile_id, training_id: training_id ?? null, sample_count: sample_audio_urls.length },
    }).catch(() => {})

    return NextResponse.json({ success: true, elevenlabs_voice_id, voice_consent: await recordEnrollmentConsent(auth.agentId ?? null) })
  } catch (error: any) {
    console.error("[ElevenLabs] voice-clone error:", error)
    if (trainingIdForCleanup) {
      try {
        if (!trainingScopeForCleanup) throw new Error("no session scope was resolved before the failure")
        const { updateTrainingJobStatus } = await import("@/lib/voice/voice-clone-training")
        await updateTrainingJobStatus(
          trainingIdForCleanup,
          "failed",
          undefined,
          error?.message ?? "Internal server error",
          trainingScopeForCleanup,
        )
      } catch (cleanupErr) {
        console.error("[voice-clone] could not mark training job failed:", cleanupErr)
      }
    }
    return NextResponse.json({ error: error.message ?? "Internal server error" }, { status: 500 })
  }
}
