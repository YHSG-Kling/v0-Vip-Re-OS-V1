/**
 * lib/listing-presentation/section-narration-orchestrator.ts
 *
 * Wave 39 — turns each section's AI script into the agent's spoken voice (and,
 * when available, their D-ID talking-head avatar) — then drops the result into
 * the queued section render so the dripped video narrates itself.
 *
 * GRACEFUL DEGRADATION is the whole point: a brokerage may have NO voice clone
 * and NO avatar yet. The pipeline must still produce a valid, branded video:
 *
 *   voice clone + avatar → avatar_narrated  (talking head + cloned voiceover)
 *   voice clone, no avatar → voice_only      (cloned voiceover + static-photo PIP)
 *   neither                → on_screen_only   (on-screen copy + static-photo PIP)
 *
 * planSectionNarrationJob() is pure (unit-tested — proves all three paths).
 * narratePresentationSections() executes it best-effort: ElevenLabs voice via
 * the metered gateway, audio uploaded to Blob and wired into the queued render's
 * input_props.voiceoverUrl; the avatar is requested via the existing D-ID →
 * Remotion handoff (target_composition_id). Never throws.
 */
import { createServiceClient } from "@/lib/supabase/service"
import { findPrivateNarrationTerms } from "@/lib/cma/customer-facing-guard"
import { sectionNarrationBudget } from "@/lib/listing-presentation/section-narration"
import { fitNarrationToBudget } from "@/lib/video/script-structure"

export type NarrationMode = "avatar_narrated" | "voice_only" | "on_screen_only"
export interface NarrationPlan { voiceover: boolean; avatar: boolean; mode: NarrationMode }

/** What an agent actually has to narrate with. Both halves are optional and
 *  independently absent — see the graceful-degradation table in the header. */
export interface AgentNarrationAssets {
  /** ElevenLabs voice id from agent_voice_profiles, or null. */
  voiceId: string | null
  /** D-ID avatar id from the agent's DEFAULT, READY avatar asset, or null. */
  avatarSource: string | null
  /**
   * The AGENTS-class id behind the user (agents.id — the row the two asset
   * lookups above are keyed by). Returned because the avatar request write
   * needs it: ai_video_projects.agent_id FKs agents(id)
   * (scripts/schema-fk-map.ts), and this function is the one place the
   * users→agents cross is already performed — a caller re-deriving it is the
   * §6 defect, and a caller writing the users-class id instead is a 23503
   * (the exact dormant bug fixed 2026-09-01: the insert below wrote
   * `agent_user_id` into that FK and only never fired because
   * agent_avatar_assets held zero live rows).
   */
  agentRecordId: string | null
}

/**
 * Resolve the agent's voice clone + avatar source. ONE spelling (§6).
 *
 * ── THE IDENTITY-CLASS TRAP THIS FUNCTION EXISTS TO CONTAIN ────────────────
 * pass 12: `agent_voice_profiles.agent_id` and `agent_avatar_assets.agent_id`
 * both FK `agents(id)`, but every listing-presentation row carries
 * `agent_user_id`, which is the USERS class — and CLAUDE.md §3 records that
 * `agents.id` and `users.id` are DISJOINT. Filtering the asset tables by a user
 * id therefore matches NOTHING and reports it as "this agent has no clone",
 * which is byte-identical to the truth and silently degraded every section to
 * on-screen. The cross through `agents.user_id` is the fix, and it is written
 * ONCE here because the marketing-system resolver now needs the same answer for
 * a different reason: it must not promise a seller a video series in an agent's
 * cloned voice when that agent has no clone. Two callers deriving "does this
 * agent have a voice" from two hand-rolled queries is exactly the §6 defect —
 * one of them would eventually be written against `agent_user_id` again.
 */
export async function resolveAgentNarrationAssets(
  supabase: ReturnType<typeof createServiceClient>,
  agentUserId: string | null | undefined,
  /** WAVE 157 (157M.3): the tenant the narration is FOR (the presentation's / caller's own brokerage) — the seat is pinned to it.
   *  REQUIRED: every caller holds a presentation row and so knows its tenant. A missing tenant resolves NO assets (the written
   *  part goes instead) — it never decays into "this user's seat in any tenant" (test:conditional-tenant-predicate). */
  brokerageId: string | null | undefined,
): Promise<AgentNarrationAssets> {
  const none: AgentNarrationAssets = { voiceId: null, avatarSource: null, agentRecordId: null }
  if (!agentUserId) return none
  if (!brokerageId) {
    console.warn(`[section-narration] narration assets for user ${agentUserId} were asked for without a tenant — none resolved`)
    return none
  }

  const { data: agentRow, error: agentError } = await supabase.from("agents").select("id").eq("user_id", agentUserId).eq("brokerage_id", brokerageId).maybeSingle()
  // §3 — supabase-js RESOLVES refusals. A refused read is NOT "no such agent";
  // reporting it as absent assets is the honest degrade, but it must be visible.
  if (agentError) {
    console.warn(`[section-narration-orchestrator] could not resolve agent for user ${agentUserId}: ${agentError.message}`)
    return none
  }
  const agentId = (agentRow as { id?: string } | null)?.id ?? null
  if (!agentId) return none

  const [vp, av] = await Promise.all([
    supabase.from("agent_voice_profiles").select("elevenlabs_voice_id").eq("agent_id", agentId).maybeSingle(),
    supabase.from("agent_avatar_assets").select("did_avatar_id")
      .eq("agent_id", agentId).eq("status", "ready").eq("is_default", true).maybeSingle(),
  ])
  if (vp.error) console.warn(`[section-narration-orchestrator] voice profile read refused: ${vp.error.message}`)
  if (av.error) console.warn(`[section-narration-orchestrator] avatar asset read refused: ${av.error.message}`)

  return {
    voiceId:      (vp.data as { elevenlabs_voice_id?: string | null } | null)?.elevenlabs_voice_id ?? null,
    avatarSource: (av.data as { did_avatar_id?: string | null } | null)?.did_avatar_id ?? null,
    agentRecordId: agentId,
  }
}

/**
 * Pure: decide what a section's narration job should produce given what the
 * agent actually has. No script → nothing to say (on-screen only); no clone →
 * no voiceover; no avatar source → no talking head.
 */
export function planSectionNarrationJob(opts: {
  hasScript:       boolean
  hasVoiceClone:   boolean
  hasAvatarSource: boolean
}): NarrationPlan {
  const voiceover = opts.hasScript && opts.hasVoiceClone
  // An avatar talking head needs something to say — the cloned voiceover, or at
  // minimum the script (D-ID can voice it). No avatar source → static-photo PIP.
  const avatar = opts.hasAvatarSource && opts.hasScript
  const mode: NarrationMode = avatar ? "avatar_narrated" : voiceover ? "voice_only" : "on_screen_only"
  return { voiceover, avatar, mode }
}

export interface NarrateResult {
  sections:      number
  avatarNarrated: number
  voiceOnly:     number
  onScreenOnly:  number
  hasVoiceClone: boolean
  hasAvatarSource: boolean
  /** D-ID talking-head jobs actually SUBMITTED and linked to a pollable row. */
  avatarSubmitted: number
  /**
   * Sections that planned an avatar and did not get one, with the reason.
   *
   * `avatarNarrated` counts the PLAN; this counts the OUTCOME, and the two used
   * to be conflated because nothing ever submitted anything — the plan was the
   * only number there was, and it reported a talking head for every section of
   * a lane that has never produced one.
   */
  avatarSkipped: Array<{ renderId: string; reason: string }>
  /**
   * Every REFUSED read or write on the way, with where it happened (lane R3-A,
   * 2026-09-03). §3 — supabase-js RESOLVES refusals, and this function used to
   * drop three of them: the presentation read returned `empty` on a refusal
   * (byte-identical to "no such presentation"), the queued-renders read reported
   * `sections: 0` (byte-identical to "nothing queued"), and the voiceover
   * write-back was a bare await — so an mp3 could be PAID FOR and hosted while
   * the row kept the untrimmed script and no voiceoverUrl, the only record of
   * what the voice said disagreeing with its audio, silently. A refusal is now a
   * fact on the result; section-drip's receipt line carries it, and a refused
   * READ returns with the refusal set rather than a clean-looking zero.
   */
  refusals: Array<{ renderId: string | null; step: NarrationRefusalStep; reason: string }>
}

export type NarrationRefusalStep =
  | "private_terms"
  | "presentation_read"
  | "renders_read"
  | "voiceover_synthesis"
  | "voiceover_write_back"
  | "trimmed_script_write_back"
  | "voice_consent"

/**
 * Synthesize voice (and request avatar) for every queued section render of a
 * presentation. Best-effort: a missing clone/avatar, missing keys, or a vendor
 * failure degrades the section to a lower mode — the video still renders.
 */
export async function narratePresentationSections(
  presentationId: string,
  client?: ReturnType<typeof createServiceClient>,
  /**
   * WAVE 159 (round Y, lane Y1B — G159-N04; integrator: "Narrate ONLY from getApprovedDeck(...).sections[].narrationSource").
   * `deckNarration` is the approved deck's narration source per drip section key (section-drip deckNarrationBySectionKey). When
   * it is given, the ONLY words a voice speaks for a section are those — a section with no approved words is narrated by no one
   * (on-screen only) and the render's own script is never voiced. Every production caller (section-drip materialize and rebuild)
   * passes it, and only once a person has approved the deck; scripts/wave159-y1b-guard.ts reads both call sites.
   */
  opts: { deckNarration?: Record<string, string> | null } = {},
): Promise<NarrateResult> {
  const supabase = client ?? createServiceClient()
  const empty: NarrateResult = { sections: 0, avatarNarrated: 0, voiceOnly: 0, onScreenOnly: 0, hasVoiceClone: false, hasAvatarSource: false, avatarSubmitted: 0, avatarSkipped: [], refusals: [] }

  const { data: pres, error: presError } = await supabase
    .from("listing_presentations")
    .select("brokerage_id, agent_user_id")
    .eq("id", presentationId)
    .maybeSingle()
  // §3 — a REFUSED read is not "no such presentation". It used to fall through
  // to `return empty`, which is the same value a missing row returns, so a
  // tenant predicate refusing (or the table being unreadable) rendered as a
  // presentation with nothing to narrate. Returned as a refusal instead.
  if (presError) {
    console.warn(`[section-narration-orchestrator] presentation ${presentationId} read REFUSED: ${presError.message}`)
    return { ...empty, refusals: [{ renderId: null, step: "presentation_read", reason: presError.message }] }
  }
  if (!pres?.brokerage_id) return empty

  // Resolve the agent's voice clone + avatar source (both optional). The cross
  // from the USERS class to agents.id, and the reason it is mandatory, live in
  // resolveAgentNarrationAssets above — ONE spelling, shared with the
  // marketing-system resolver (§6).
  const assets = await resolveAgentNarrationAssets(supabase, pres.agent_user_id, pres.brokerage_id)
  const { agentRecordId } = assets
  // WAVE 158 (158E) — THE AGENT'S AVATAR NARRATES ONLY UNDER THE RECORDED CONSENT. The ONE gate (lib/did/voice-consent.ts
  // readVoiceConsent) is asked before any voice is synthesized or any avatar submitted: anything but `live` (revoked, missing,
  // or a refused read) narrates nothing in the agent's likeness — the section ships on-screen only and the refusal is said.
  let voiceId: string | null = assets.voiceId
  let avatarSource: string | null = assets.avatarSource
  let consentRefusal: string | null = null
  if (voiceId) {
    const { readVoiceConsent } = await import("@/lib/did/voice-consent")
    const consent = await readVoiceConsent(supabase as never, voiceId)
    if (consent.state !== "live") consentRefusal = `the agent's voice consent is ${consent.state}${consent.detail ? ` (${consent.detail})` : ""} — no cloned voice or avatar narrates this presentation`
  } else if (avatarSource) consentRefusal = "the agent has an avatar but no consented cloned voice — the avatar does not narrate"
  if (consentRefusal) { console.warn(`[section-narration-orchestrator] presentation ${presentationId} — ${consentRefusal}`); voiceId = null; avatarSource = null }

  // Queued section renders carry the narration script in input_props.
  const { data: renders, error: rendersError } = await supabase
    .from("remotion_composition_renders")
    .select("id, composition_id, agent_user_id, input_props")
    .eq("brokerage_id", pres.brokerage_id)
    .eq("entity_type", "listing_presentation")
    .eq("entity_id", presentationId)
    .eq("render_status", "queued")
  // §3 — same shape: a refused queue read used to report `sections: 0`, which is
  // exactly what an empty queue reports, so every section shipped un-narrated
  // with a receipt that said there was nothing to narrate.
  if (rendersError) {
    console.warn(`[section-narration-orchestrator] presentation ${presentationId} queued-render read REFUSED: ${rendersError.message}`)
    return {
      ...empty,
      hasVoiceClone: !!voiceId,
      hasAvatarSource: !!avatarSource,
      refusals: [{ renderId: null, step: "renders_read", reason: rendersError.message }],
    }
  }
  const list = (renders ?? []) as Array<{ id: string; composition_id: string; agent_user_id: string | null; input_props: Record<string, unknown> | null }>

  // `refusals` is a fresh array, not `empty`'s — the pushes below must not
  // reach back into the sentinel.
  const result: NarrateResult = { ...empty, sections: list.length, hasVoiceClone: !!voiceId, hasAvatarSource: !!avatarSource, refusals: consentRefusal ? [{ renderId: null, step: "voice_consent", reason: consentRefusal }] : [] }

  // THE VIDEO METER (lane 88D). Each avatar-narrated section is a paid D-ID render
  // submitted with no one clicking (the listing booking started it), and none was
  // counted against the tier's video_minutes or the overage invoice. The SAME meter
  // lib/kernel/content-creators.ts createVideoProject uses (lib/video/video-metering.ts):
  // gated once per presentation — the ONE refusal is a tier that excludes video, and
  // then the section ships on its voice/on-screen fallback, never un-rendered — and
  // each section COUNTED once D-ID has the job (below).
  let videoMeter: import("@/lib/video/video-metering").VideoMeterDecision | null = null
  let meterVideoCreation: typeof import("@/lib/video/video-metering").meterVideoCreation | null = null
  if (avatarSource && agentRecordId && list.length > 0) {
    const vm = await import("@/lib/video/video-metering")
    meterVideoCreation = vm.meterVideoCreation
    videoMeter = await vm.gateVideoCreation({ brokerageId: pres.brokerage_id, plannedSeconds: 60 * list.length })
  }

  for (const r of list) {
    const props = (r.input_props ?? {}) as Record<string, unknown>
    // THE LAST POINT BEFORE THE VOICE IS PAID FOR AND BAKED IN.
    // The script was written by section-render against THIS composition's word
    // budget — but these rows are read from the QUEUE, so a row enqueued before
    // that cap existed still carries an uncapped script, and the synthesized mp3
    // lands in input_props.voiceoverUrl: an <Audio> INSIDE the composition,
    // against a FIXED durationInFrames, which the m313 tpad does NOT rescue
    // (it pads only the different key, input_props.voiceover_url). So the budget
    // is re-derived from the composition THIS row actually renders on, and an
    // overrun is trimmed at a sentence boundary and logged rather than cut
    // mid-word. Idempotent: a script already within budget passes through
    // untouched, so this is a no-op for every row written after the cap.
    const deckWords = opts.deckNarration ? (opts.deckNarration[String(props.sectionKey ?? "")] ?? "").trim() : null
    const rawScript = deckWords !== null ? deckWords : ((props.narrationScript as string | undefined)?.trim() ?? "")
    const fit = fitNarrationToBudget(rawScript, sectionNarrationBudget(r.composition_id))
    if (fit.note) console.warn(`[section-narration-orchestrator] render ${r.id} — ${fit.note}`)
    // THE SELLER'S PRIVATE TERMS ARE NEVER VOICED (wave 160 F6): a script that states them narrates nothing — the section ships
    // on screen only and the refusal is said.
    const privateHits = findPrivateNarrationTerms(fit.script)
    let script = fit.script
    if (privateHits.length > 0) {
      script = ""
      result.refusals.push({ renderId: r.id, step: "private_terms", reason: `the narration states private listing terms (${privateHits.join("; ")}) — not voiced` })
      console.warn(`[section-narration-orchestrator] render ${r.id} — private listing terms in the script; not voiced`)
    }
    const plan = planSectionNarrationJob({ hasScript: !!script, hasVoiceClone: !!voiceId, hasAvatarSource: !!avatarSource })

    // ── ONE VOICE, NOT TWO ────────────────────────────────────────────────────
    // `plan.voiceover` and `plan.avatar` are independently true when the agent
    // has BOTH a clone and an avatar — which is the normal, fully-configured
    // case — and this branch used to synthesize the mp3 anyway and stage it on
    // `input_props.voiceoverUrl`. ListingSectionReel plays that as a bare
    // `<Audio src=…>` (remotion/ListingSectionReel.tsx:63) while the D-ID track
    // arrives as an UNMUTED `<Video src={avatarVideoUrl}>` inside the slide
    // (remotion/ListingPresentationSlide.tsx:324) — so the finished section
    // would have spoken the same sentence twice, over itself. It never happened
    // only because the avatar was never submitted; lighting the lane is what
    // makes it reachable, so it is closed in the same change.
    //
    // The avatar carries the audio, and in the agent's OWN cloned voice: the
    // ElevenLabs voice id goes to D-ID at submit time. So the separate
    // synthesis is not merely redundant, it is a second ElevenLabs charge for
    // audio nobody should hear. `planSectionNarrationJob` already ranks the
    // modes this way (avatar wins over voice_only) and is left untouched — the
    // fix belongs in the consumer, which is what disagreed with the plan.
    const synthesizeVoiceover = plan.voiceover && !plan.avatar

    let voiceoverUrl: string | null = null
    if (synthesizeVoiceover && voiceId) {
      try {
        // TOMBSTONE (lane 77D): a private `synthesizeSpeech({ text, voiceId,
        // brokerageId })` + its own hostRenderedMedia upload stood here — the
        // LAST video lane still on a bare synthesis call. With no modelId it
        // fell to elevenlabs-tts.ts's own default (eleven_monolingual_v1, the
        // oldest model in the catalog — realism-profile.ts's research header),
        // hosted under a per-render path so an identical section script paid
        // for a fresh clip on every re-narration, and returned no alignment,
        // so ListingSectionReel's CaptionLayer only ever had the even-
        // distribution ESTIMATE to work from. Survivor: lib/video/reel-
        // voiceover.ts prepareReelVoiceover — eleven_v3 through the ONE
        // selector (elevenLabsModelForLane), natural pauses, the vendor budget
        // gate, the (brokerage, voice, script-hash) narration cache (m310), a
        // Supabase-hosted URL, and the per-character alignment that makes the
        // captions word-accurate. Same move render-just-listed and
        // render-newsletter-video made in lane 76D.
        const { prepareReelVoiceover } = await import("@/lib/video/reel-voiceover")
        // WAVE 158 (integration of lanes 158E × 158G): these are PRESENTATION CLIPS — the seller-prep chapters the
        // agent's avatar narrates (owner, 2026-12-03). Naming the use makes the cloned-voice gate ask for exactly the
        // consent the voice's owner gave for it; unnamed, the door asks for presentation clips AND marketing reels,
        // so an agent who consented to presentation clips only was narrated by the neutral voice on their own listing.
        const voiceover = await prepareReelVoiceover({
          brokerageId: pres.brokerage_id, narration: script, voiceId, renderKey: r.id, voiceUse: "presentation_clips",
        })
        if (voiceover) {
          voiceoverUrl = voiceover.url
          // WORD-SYNCED CAPTIONS, for free: the alignment the primitive already
          // returns, planned against the geometry THIS row renders on. The row's
          // captionScript (staged by section-render.ts) stays as the fallback;
          // CaptionLayer prefers `cues` when both are present. No alignment (the
          // plain-synthesis fallback inside the primitive) → no cues staged, the
          // even-distribution estimate stands, honestly labelled by the planner.
          const { geometryFor } = await import("@/lib/remotion/composition-geometry")
          const { buildCaptionPlan } = await import("@/lib/video/caption-plan")
          // THE SECTION IS AS LONG AS ITS NARRATION (wave 78, lib/video/
          // duration-model.ts): the measured length rides the row so
          // calculateMetadata sizes ListingSectionReel to it, and the cues are
          // planned against that duration rather than the registered cap.
          const { spokenSecondsProps, planDurationForProps } = await import("@/lib/video/duration-model")
          const spoken = spokenSecondsProps({ measuredSeconds: voiceover.durationSeconds ?? null, narration: script, compositionId: r.composition_id })
          const geo = geometryFor(r.composition_id)
          const planned = planDurationForProps(r.composition_id, { ...props, ...spoken, narrationScript: script })
          const cues = geo && voiceover.alignment
            ? buildCaptionPlan(voiceover.alignment, planned.durationInFrames, geo.fps, { maxWordsPerCue: 4 }).cues
            : []
          // narrationScript is written back as the script that was ACTUALLY
          // spoken. Leaving the pre-trim text beside the trimmed audio would
          // make the row disagree with its own mp3, and this column is the only
          // record of what the voice said.
          //
          // §3 — this was a bare await. A refused UPDATE resolves, so the mp3
          // above is already paid for and hosted while the row keeps the
          // untrimmed script and no voiceoverUrl: the section renders silent
          // and the record of what the voice said is wrong, with nothing
          // anywhere saying so. The error is read and surfaced on the result.
          const { error: writeBackError } = await supabase.from("remotion_composition_renders")
            .update({
              input_props: { ...props, narrationScript: script, voiceoverUrl, narrationVoiceId: voiceId, ...spoken, ...(cues.length > 0 ? { captionsCues: cues } : {}) },
              used_voiceover: true,
            })
            .eq("id", r.id)
          if (writeBackError) {
            console.error(`[section-narration-orchestrator] render ${r.id} — voiceover write-back REFUSED (${writeBackError.message}); the mp3 at ${voiceoverUrl} is hosted but the row still carries the pre-trim script and no voiceoverUrl`)
            result.refusals.push({ renderId: r.id, step: "voiceover_write_back", reason: writeBackError.message })
          }
        } else {
          // prepareReelVoiceover never throws — it RETURNS null on every
          // failure (no key, budget ceiling, vendor error, hosting). Degrading
          // to on-screen is still the right outcome; degrading without a trace
          // is not.
          const reason = "prepareReelVoiceover returned no clip (budget gate, synthesis, or hosting)"
          console.warn(`[section-narration-orchestrator] render ${r.id} — voiceover NOT synthesized (${reason}); section ships on-screen only`)
          result.refusals.push({ renderId: r.id, step: "voiceover_synthesis", reason })
        }
      } catch (e) {
        // Voice synth is best-effort → falls back to on-screen. WAS `catch {}`,
        // which erased what went wrong (a thrown host upload, a missing module);
        // the section still degrades, the reason now rides on the result.
        const reason = e instanceof Error ? e.message : String(e)
        console.warn(`[section-narration-orchestrator] render ${r.id} — voiceover pass threw (${reason}); section ships on-screen only`)
        result.refusals.push({ renderId: r.id, step: "voiceover_synthesis", reason })
      }
    }

    if (plan.avatar && avatarSource && agentRecordId && videoMeter && !videoMeter.allowed) {
      // The tier excludes video: no D-ID spend; the staged render ships as the photo PIP.
      console.warn(`[section-narration-orchestrator] render ${r.id} ships as the photo PIP — ${videoMeter.reason}`)
      result.avatarSkipped.push({ renderId: r.id, reason: videoMeter.reason })
    } else if (plan.avatar && avatarSource && agentRecordId) {
      // ── THE LANE WAS DARK, AND THIS IS WHERE IT STOPPED ────────────────────
      // This block used to INSERT the request at status='draft' with no
      // provider_job_id and no D-ID submit anywhere in the tree.
      // poll-did-videos adopts only (status='generating' AND provider_job_id IS
      // NOT NULL AND provider_metadata->>provider='did'); director-reel-render
      // adopts only (status='queued' AND video_metadata.director_key AND
      // provider_metadata.composition_id). The row matched NEITHER, so it sat
      // forever — a writer with no reader — and every narrated presentation
      // section has shipped as the static-photo PIP since the lane was built,
      // while this function reported `avatarNarrated` for each one.
      //
      // The submit now happens, through the ONE shared path
      // (lib/video/avatar-track-submit.ts) the seller-update and buyer-
      // consultation lanes also call. On completion,
      // enqueueAvatarCompositionForProject reads target_render_id and merges
      // the avatar into THIS staged row (or repoints the section at a fresh
      // avatar-led render when the staged one is already terminal) — a reader
      // that, until now, had never once executed because nothing upstream ever
      // reached it.
      //
      // The SCRIPT is written back first: `fitNarrationToBudget` may have
      // trimmed it, and the avatar is about to speak the trimmed text, so the
      // row must not keep the untrimmed version as its record of what was said.
      // In voice_only mode the synthesis branch above already did this.
      // WAVE 159 (Y1B): compared with what the ROW holds, so approved-deck words replace the render's own script on the record too.
      if (!synthesizeVoiceover && script && script !== ((props.narrationScript as string | undefined)?.trim() ?? "")) {
        const { error: sErr } = await supabase.from("remotion_composition_renders")
          .update({ input_props: { ...props, narrationScript: script } })
          .eq("id", r.id)
        if (sErr) {
          console.warn(`[section-narration-orchestrator] trimmed-script write-back refused for render ${r.id}: ${sErr.message}`)
          result.refusals.push({ renderId: r.id, step: "trimmed_script_write_back", reason: sErr.message })
        }
      }

      const { submitAvatarTrack } = await import("@/lib/video/avatar-track-submit")
      const sub = await submitAvatarTrack(supabase, {
        brokerageId: pres.brokerage_id,
        // AGENTS-class id (ai_video_projects.agent_id → agents.id,
        // scripts/schema-fk-map.ts). WAS `r.agent_user_id ?? pres.agent_user_id`
        // — a USERS-class id, disjoint from agents.id (§3), so the moment any
        // agent had a ready avatar every request here would have been refused
        // with 23503. resolveAgentNarrationAssets already performs the
        // users→agents cross for its asset lookups; agentRecordId is that same
        // answer, returned instead of re-derived.
        agentRecordId,
        agentUserId:    pres.agent_user_id ?? null,
        script,
        targetRenderId: r.id,
        title:          `Section narration ${r.composition_id}`,
        // An admitted value of the live video_type CHECK (m119, added for
        // exactly this: chapter videos riding the same completion pipeline).
        videoType:       "presentation_chapter",
        videoTypeIntent: "listing_presentation_section",
        request: {
          target_composition_id: r.composition_id,
          // The STAGED row's own props, so the orchestrator's fallback path can
          // seed a replacement render with the real slide instead of the
          // composition's Studio sample data.
          input_props: { ...props, narrationScript: script },
          entity_type: "listing_presentation",
          entity_id:   presentationId,
        },
        // Deliberately omitted: in avatar mode no separate mp3 exists (see the
        // one-voice-not-two note above), so there is nothing to merge and
        // nothing that could double up on the avatar's own audio.
      })
      if (sub.submitted) {
        result.avatarSubmitted++
        // COUNTED only now — D-ID has the job (never throws).
        if (meterVideoCreation) {
          await meterVideoCreation({
            brokerageId: pres.brokerage_id, agentId: agentRecordId, userId: pres.agent_user_id ?? null,
            plannedSeconds: sectionNarrationBudget(r.composition_id).budgetSeconds,
            feature: "presentation_section", projectId: sub.projectId ?? null, autonomous: true, decision: videoMeter,
          })
        }
      } else {
        console.warn(`[section-narration-orchestrator] render ${r.id} ships as the photo PIP — ${sub.reason}`)
        result.avatarSkipped.push({ renderId: r.id, reason: sub.reason })
      }
    }

    if (plan.mode === "avatar_narrated") result.avatarNarrated++
    else if (plan.mode === "voice_only") result.voiceOnly++
    else result.onScreenOnly++
  }

  return result
}
