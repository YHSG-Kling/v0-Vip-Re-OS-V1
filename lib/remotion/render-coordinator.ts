/**
 * lib/remotion/render-coordinator.ts
 *
 * Wave 39 — the connective tissue between the composition registry,
 * the existing concatIntroOutro helper (lib/video/composite-attribution),
 * the new music mixer, and the per-render audit table. Until this lands
 * the registry's supports_bookends + stock_intro_category fields had
 * no consumer; the W40 ad creator + Asset Manager start/restart
 * actions now route every Remotion render through this coordinator.
 *
 * Flow:
 *   1. Tier-gate via canAccessComposition(callerTier, registryRow).
 *   2. Cost-forecast via estimateCompositionCost; caller checks the
 *      brokerage vendor budget before invoking.
 *   3. recordRenderQueued (registry helper) — atomic claim of a
 *      remotion_composition_renders row in 'queued' state. Returns
 *      the renderId the caller stores on the entity it's rendering
 *      for (listing / contact / campaign).
 *   4. Caller hands us back a rendered Remotion buffer (this module
 *      doesn't own the actual @remotion/renderer call — that lives
 *      in the per-composition endpoints under
 *      app/api/internal/remotion/render-*).
 *   5. If supports_bookends + stock_intro_category set + the caller's
 *      scope has a matching video_assets row, we call concatIntroOutro
 *      (the EXISTING ffmpeg helper used by the D-ID pipeline — no
 *      duplicate stitcher).
 *   6. If a background-music asset is available for the scope, we
 *      mix it under the audio via mixBackgroundMusic.
 *   7. Upload final mp4 to Vercel Blob, record the result + which
 *      stock asset rows were stitched.
 *
 * The caller can disable bookends / music per-render via the
 * `intent` arg — useful for thumbnail-only renders or A/B tests
 * where the framework should NOT add intro / outro / music.
 */
import "server-only"
import { createServiceClient } from "@/lib/supabase/service"
import { narrationWindowFrames, planDurationForProps, renderedCompositionSeconds } from "@/lib/video/duration-model"
import {
  getComposition,
  recordRenderCompleted,
  type CompositionTier,
} from "./registry"
import { concatIntroOutro } from "@/lib/video/composite-attribution"
import { mixBackgroundMusic } from "./music-mixer"
import { pickStockAsset } from "./stock-pick"
import { computeArtifactKey, type FinishInputs } from "./composition-cache"
import { finishVoiceoverUrl, stagesSpeech, stagesVoiceover } from "./content-contract"
import { shouldApplyBookends, stitchedIntroCategory, outputExtension, outputContentType } from "./render-decision"
import { MUSIC_DUCK_VOLUME_PCT, appliedBookendSeconds } from "@/lib/video/realism-profile"
import { cinemaMusicFades } from "./music-filter-graph" // wave 159 (159P): the audio master's file — no longer the Remotion-side finish layer

export interface RenderIntent {
  brokerageId:     string
  /** Subscription tier for tier-access enforcement. */
  callerTier:      CompositionTier
  /** Composition id the caller wants to render — must be registered
   *  in remotion_compositions. */
  compositionId:   string
  /** Scope context for stock-asset lookup. Pass the agent scope
   *  if the render is personal-brand (solo agent voicedrop preset);
   *  brokerage scope for the brokerage's shared content engine. */
  scopeType:       "agent" | "team" | "brokerage"
  scopeId:         string
  agentUserId?:    string | null
  entityType?:     string | null
  entityId?:       string | null
  /** Whether to attempt bookends. Defaults to following the
   *  registry row's supports_bookends + categories; set to false
   *  to force-disable (e.g. for thumbnail renders). */
  applyBookends?:  boolean
  /** Whether to attempt background music mix. Same defaulting:
   *  follows availability of a 'music' asset in the scope. Set
   *  false to force-disable. */
  applyMusic?:     boolean
  /** The Video Director's per-situation music MOOD (e.g. "sophisticated",
   *  "upbeat", "calm"). When set, the music pick PREFERS a licensed track
   *  tagged with this mood (video_assets.music_mood), falling back to any
   *  music asset in scope. "none" suppresses music entirely. */
  musicMood?:      string | null
}

/**
 * Caller hands back the rendered buffer; coordinator stitches bookends +
 * narration + music + uploads + completes the audit row.
 *
 * The caller path looks like:
 *   const queued = await recordRenderQueued(...)          // registry
 *   const buffer = await runActualRemotionRender(...)     // per-composition endpoint
 *   const result = await finalizeCoordinatedRender(intent, renderId, buffer)
 *
 * (There used to be a beginCoordinatedRender step-1 here. It had ZERO callers —
 * every producer queues through recordRenderQueued directly — and it was the
 * ONLY place canAccessComposition was ever consulted, which meant the tier gate
 * on remotion_compositions.tier_access was decorative: a solo_agent brokerage
 * could render ProductPromoReel, whose tier_access is {platform}. The gate now
 * runs on the live path in render-composition/route.ts, where it can actually
 * refuse, and the dead entry point is gone rather than left as a second way to
 * queue a render.)
 *
 * FINISH INPUTS ARE RETURNED, not just applied: the render cache keys on the
 * clip/track/narration this pass ACTUALLY muxed, so the caller stamps identity
 * from reality rather than from what it predicted before rendering.
 *
 * On any failure we mark the render row failed so the Asset Manager
 * surfaces the failure signal next cycle.
 */
export async function finalizeCoordinatedRender(
  intent:     RenderIntent,
  renderId:   string,
  buffer:     Buffer,
  /** Frame identity from the props actually rendered; when supplied, the
   *  coordinator stamps the artifact key it truly produced. */
  frameKey?:  string | null,
): Promise<{
  ok: boolean; outputUrl?: string | null; thumbnailUrl?: string | null;
  introAssetId?: string | null; outroAssetId?: string | null; musicAssetId?: string | null;
  /** The finish inputs muxed over the frames — the second half of the cache key. */
  finish?: FinishInputs;
  artifactKey?: string | null;
  error?: string;
}> {
  const svc = createServiceClient()
  const composition = await getComposition(intent.compositionId)
  if (!composition) {
    await recordRenderCompleted({
      renderId,
      compositionId: intent.compositionId,
      status:        "failed",
      errorMessage:  "composition disappeared between begin + finalize",
    })
    return { ok: false, error: "composition_not_registered" }
  }

  let working = buffer
  let introAssetId: string | null = null
  let outroAssetId: string | null = null
  let musicAssetId: string | null = null
  // The finish identity, recorded as each pass actually lands. Only an APPLIED
  // pass counts: a bookend whose ffmpeg concat failed did not change the video,
  // so it must not change the video's key either.
  let introClipUrl: string | null = null
  let outroClipUrl: string | null = null
  /**
   * SECONDS THE BOOKENDS ADDED TO `working` — counted only once the concat has
   * actually LANDED, the same rule the identity fields above follow.
   *
   * The narration mixer needs the length of the video it is being HANDED. By the
   * time it runs, `working` may be intro + main + outro while the composition's
   * duration_frames still describes the main cut alone. A null recorded duration
   * contributes 0, which is exactly the number this used to assume — so a stock
   * library with no lengths on file behaves precisely as before.
   */
  let bookendSeconds = 0
  let musicTrackUrl: string | null = null
  let musicVolumePct: number | null = null
  let musicLoop: boolean | null = null
  let narrationAudioUrl: string | null = null

  // THE LENGTH OF THE MAIN CUT THIS RENDER ACTUALLY HAS (wave 78, lib/video/
  // duration-model.ts). The registry's duration_frames is now the CAP; the
  // staged props (spokenSeconds / avatarDurationSeconds / captionsCues /
  // captionScript) say how much of it Root.tsx's calculateMetadata used —
  // the same pure plan the composition rendered from, so the narration pad
  // and the music fade below are timed against the video in hand, not the
  // cap. Read once, before the bookends, and reused by the voiceover mux.
  let stagedProps: Record<string, unknown> | null = null
  try {
    const { data: renderRow } = await svc.from("remotion_composition_renders")
      .select("input_props").eq("id", renderId).maybeSingle()
    stagedProps = ((renderRow as any)?.input_props ?? null) as Record<string, unknown> | null
  } catch (e) {
    console.warn("[render-coordinator] could not read staged input_props; timing against the registered cap:", (e as Error).message)
  }
  // THE PLAN, not just its seconds (lane 85E): the same pure plan
  // renderedCompositionSeconds wraps, kept whole so the narration mux below
  // can place the voice at the composition's own narration start, and so a
  // clamp or an under-sized live cap is SAID in the render log instead of a
  // narration being cut silently.
  const mainPlan = planDurationForProps(composition.composition_id, stagedProps, { geometry: composition })
  const mainCutSeconds = renderedCompositionSeconds(composition, stagedProps)
  if (mainPlan.clampedToCap || mainPlan.capBelowPurpose) {
    console.warn(`[render-coordinator] ${composition.composition_id} duration plan: ${mainPlan.notes.join(" | ")}`)
  }
  let introClipSeconds = 0

  // ─── Bookends ───
  // shouldApplyBookends is the registry flag AND the still rule (a <=1-frame
  // composition never gets bookends) — one decision, shared with the cache
  // predictor and proven by the render simulator.
  const wantsBookends = intent.applyBookends ?? shouldApplyBookends(composition)
  // Wave 87 (lane 87D2) — a hook-first composition gets NO brand intro in front
  // of its first word (render-decision.ts stitchedIntroCategory); the outro stands.
  const introCategory = stitchedIntroCategory(composition)
  if (wantsBookends && (introCategory || composition.stock_outro_category)) {
    const [introRow, outroRow] = await Promise.all([
      introCategory
        ? pickStockAsset(svc, intent, introCategory)
        : Promise.resolve(null),
      composition.stock_outro_category
        ? pickStockAsset(svc, intent, composition.stock_outro_category)
        : Promise.resolve(null),
    ])
    if (introRow || outroRow) {
      try {
        const concat = await concatIntroOutro({
          mainVideoBuffer: working,
          introVideoUrl:   introRow?.video_url ?? null,
          outroVideoUrl:   outroRow?.video_url ?? null,
        })
        if (concat.overlayApplied && concat.outputBuffer.length > 0) {
          working = concat.outputBuffer
          introAssetId = introRow?.id ?? null
          outroAssetId = outroRow?.id ?? null
          // The URL is what ffmpeg actually consumed — that is the cache identity.
          introClipUrl = introRow?.video_url ?? null
          outroClipUrl = outroRow?.video_url ?? null
          // Only an APPLIED concat lengthens the video. A bookend whose ffmpeg
          // stitch failed did not change `working`, so it must not change this
          // number either — same reason the identity fields sit inside this block.
          //
          // THE TRIMMED LENGTH, NOT THE RECORDED ONE (lane 85E): the concat
          // cuts each bookend to MAX_BRAND_BOOKEND_SECONDS, and it measures
          // what it applied. Summing the clips' recorded duration_seconds
          // timed the music fade-out past the end of a video whose 10 s sting
          // had become 2.5 s — the bed never faded out.
          // AND THE DISSOLVE (lane 86B): each join is now a 0.4 s dissolve on
          // handles (lib/video/stitch-graph.ts), so the main programme starts
          // at intro + dissolve. concatIntroOutro reports exactly that output
          // offset; the narration placed below and the music fade-out land on
          // the frames the captions are burned into.
          introClipSeconds = introRow
            ? (concat.introSeconds ?? appliedBookendSeconds(null, introRow.duration_seconds))
            : 0
          bookendSeconds = introClipSeconds
            + (outroRow ? (concat.outroSeconds ?? appliedBookendSeconds(null, outroRow.duration_seconds)) : 0)
        }
      } catch (e) {
        console.warn("[render-coordinator] bookend stitch failed; continuing:", (e as Error).message)
      }
    }
  }

  // ─── Narration voiceover (owner rule: voice on every video unless stated) ───
  // Producers synthesize the script at queue time (assistant's voice for
  // internal reports, the agent's clone for contact-facing) and carry the mp3
  // URL in input_props.voiceover_url; we mux it here BEFORE music so the music
  // ducks under the narration. Best-effort — a mux failure ships the video silent.
  // The initial value is a fact about THIS RENDER, not about the composition:
  // did the staged props carry an in-frame voiceoverUrl that this composition
  // actually plays (stagesVoiceover — lib/remotion/content-contract.ts)? It
  // used to start from `composition.requires_voiceover`, a hand-seeded column
  // that disagreed with the compositions' own <Audio> readers on 17 of 33 rows
  // (m601) — so a ListingPresentationSlide with no audio at all was ledgered as
  // narrated, and a JustListedReel with its narration IN FRAME as silent. The
  // snake-key finish mux below still flips it to true when it lands.
  let usedVoiceover = false
  try {
    usedVoiceover = stagesVoiceover(composition.composition_id, stagedProps)
    // ONE VOICE (wave 91 lane 91A): a staged presenter clip (avatarVideoUrl) already speaks on
    // the frames' own track — the avatar wins and the snake finish mux is skipped
    // (finishVoiceoverUrl, the same rule the render route predicts the cached finish with).
    const voUrl = finishVoiceoverUrl(stagedProps)
    if (voUrl) {
      // How long the voice runs, from the alignment we already cached for
      // captions — so a script longer than this composition's FIXED
      // duration_frames extends the video instead of being cut off mid-sentence
      // (m313). A miss leaves it null and the mux keeps its old behaviour.
      const { data: narr } = await svc.from("narration_cache")
        .select("duration_seconds")
        .eq("brokerage_id", intent.brokerageId)
        .eq("audio_url", voUrl)
        .maybeSingle()
      const narrationSeconds = (narr as { duration_seconds: number | null } | null)?.duration_seconds ?? null
      // THE LENGTH OF THE VIDEO IN HAND, NOT THE LENGTH OF THE COMPOSITION.
      // compositionSeconds is duration_frames / fps — the MAIN cut alone — but the
      // bookend pass above may already have prepended an intro and appended an
      // outro to `working`. Measured against the shorter number, paddingSecondsFor
      // believes the narration runs further past the end than it does and the
      // mixer freezes the final frame for longer than needed.
      //
      // THE ERROR ONLY EVER OVER-PADS: bookendSeconds is never negative, so this
      // has never cut anybody off mid-sentence — the frozen tail was simply too
      // long. Correcting it shortens that tail; it cannot shorten the narration.
      // `mainCutSeconds` is the PLANNED main cut (see above), never the cap.
      const videoSeconds = mainCutSeconds + bookendSeconds

      const { mixNarrationVoiceover } = await import("./voiceover-mixer")
      // THE VOICE STARTS WHERE THE COMPOSITION'S NARRATION DOES (lane 85E):
      // after any applied stock intro clip, at the composition's own
      // narration start (0 under a from-frame-0 cover, the intro's end
      // otherwise) — the window its burned-in captions are timed to.
      const startSeconds = introClipSeconds
        + narrationWindowFrames(composition.composition_id, mainPlan.durationInFrames).from / Math.max(1, mainPlan.fps)
      const narrated = await mixNarrationVoiceover({
        videoBuffer: working, voiceoverUrl: voUrl, narrationSeconds, videoSeconds, startSeconds,
      })
      if (narrated.ok && narrated.outputBuffer.length > 0) {
        working = narrated.outputBuffer
        usedVoiceover = true
        narrationAudioUrl = voUrl
        if ((narrated.paddedSeconds ?? 0) > 0) {
          console.info(
            `[render-coordinator] narration ran ${narrated.paddedSeconds}s past ${composition.composition_id}; held the final frame so it finished`,
          )
        }
      }
    }
  } catch (e) {
    console.warn("[render-coordinator] voiceover mux failed; continuing:", (e as Error).message)
  }

  // Does the video in hand carry speech (voiceover OR a presenter clip)? The
  // music duck and the loudness master ask THIS, not the voiceover ledger.
  const carriesSpeech = stagesSpeech(composition.composition_id, stagedProps)

  // ─── Music ───
  // The Director's "none" mood suppresses music entirely (informational cuts);
  // any other mood PREFERS a mood-tagged licensed track, else falls back to any.
  const wantsMusic = (intent.applyMusic ?? true) && intent.musicMood !== "none"
  if (wantsMusic) {
    const musicRow = await pickStockAsset(svc, intent, "music", intent.musicMood ?? null)
    if (musicRow?.video_url) {
      try {
        // THE LENGTH OF THE VIDEO IN HAND — same fact + same reasoning as the
        // narration pad above (compositionSeconds + bookendSeconds, counted
        // only once a bookend concat has actually landed). Times the fade-OUT
        // against the real end of `working` rather than the main cut's own
        // duration_frames, which by this point may already be shorter than
        // `working` (an applied intro/outro bookend). See
        // lib/remotion/music-mixer.ts buildMusicTrackFilter for why an unknown
        // length fades in only, never a fade-out timed against a guess.
        const musicVideoSeconds = mainCutSeconds + bookendSeconds
        const mixed = await mixBackgroundMusic({
          videoBuffer:        working,
          musicUrl:           musicRow.video_url,
          // Wave 57 realism audit: MUSIC_DUCK_VOLUME_PCT (12% ≈ -18.4dB below
          // the voice) replaces the prior 20% (≈ -14dB) fallback, which sat
          // outside every researched -18..-25dB duck range. See
          // lib/video/realism-profile.ts's header for the research.
          musicVolumePct:     musicRow.music_volume_pct ?? MUSIC_DUCK_VOLUME_PCT,
          loop:               musicRow.music_loop ?? true,
          videoSeconds:       musicVideoSeconds,
          // Wave 58: real sidechain ducking, keyed off [0:a] on `working` —
          // which carries narration THIS render iff `usedVoiceover` is true
          // (either the composition plays its own in-frame voice, e.g. a D-ID
          // avatar clip, or the mux above just landed an external mp3 onto
          // it). A silent render has nothing to sidechain against, so the
          // constant MUSIC_DUCK_VOLUME_PCT level stays the fallback there —
          // see lib/remotion/music-mixer.ts's duckToNarration doc.
          //
          // Lane 85E: the question is SPEECH, not voiceover — a D-ID presenter
          // clip speaks on [0:a] with no voiceover staged, and the old
          // `usedVoiceover` key mixed the bed flat through every avatar
          // render's voice (stagesSpeech, lib/remotion/content-contract.ts).
          duckToNarration:    carriesSpeech || usedVoiceover,
            bedUnderVoiceDb:    (await import("@/lib/video/realism-profile")).MUSIC_BED_UNDER_VOICE_DB,
          // Wave 82C (the cinema finish): the bed's fades are DERIVED from the
          // composition's own intro/outro — it swells under the cover card and
          // resolves across the outro (lib/video/cinema-finish.ts
          // cinemaMusicFades); the pass ends in the loudness master.
          ...cinemaMusicFades(composition.composition_id, (composition as { fps?: number }).fps ?? 30),
          master:             true,
        })
        if (mixed.ok && mixed.outputBuffer.length > 0) {
          working = mixed.outputBuffer
          musicAssetId = musicRow.id
          musicTrackUrl = musicRow.video_url
          musicVolumePct = musicRow.music_volume_pct ?? MUSIC_DUCK_VOLUME_PCT
          musicLoop = musicRow.music_loop ?? true
          if (usedVoiceover) {
            console.info(
              `[render-coordinator] music ${mixed.ducked ? "sidechain-ducked under" : "mixed at the constant level under (sidechain attempt fell back)"} narration for ${composition.composition_id}`,
            )
          }
        }
      } catch (e) {
        console.warn("[render-coordinator] music mix failed; continuing:", (e as Error).message)
      }
    }
  }

  // ─── Master (wave 82C, the cinema finish) ───
  // A render that carried a voice but got no music pass (finish music:false, a
  // "none" mood, or no bed in the library) is levelled here to the SAME master
  // target the music pass ends in (MASTER_LOUDNESS, -14 LUFS / -1 dBTP), so every
  // finished file leaves at one loudness. A failure keeps the unmastered buffer.
  if (!musicAssetId && (usedVoiceover || carriesSpeech)) {
    try {
      const { masterAudioLoudness } = await import("./music-mixer")
      const mastered = await masterAudioLoudness({ videoBuffer: working })
      if (mastered.ok && mastered.outputBuffer.length > 0) working = mastered.outputBuffer
      else console.warn("[render-coordinator] loudness master skipped:", mastered.skippedReason ?? mastered.error)
    } catch (e) {
      console.warn("[render-coordinator] loudness master failed; continuing:", (e as Error).message)
    }
  }

  // ─── Upload — SUPABASE STORAGE hosts the finished product (owner rule:
  // we host the delivery URL). video-assets bucket (public, created live);
  // Vercel Blob stays as the fallback so a storage hiccup never loses a
  // finished render. ───
  try {
    const { hostRenderedMedia, renderHostBucketFor, renderHostBucketForPresentation, RENDER_MEDIA_BUCKET } = await import("./media-host")
    const path = `compositions/${intent.brokerageId}/${composition.composition_id}/${renderId}.${outputExtension(composition.duration_frames)}`
    // WAVE 146 (146Z): the composite of a project addressed to ONE contact (the personal welcome video's
    // assembled cut) is hosted PRIVATE. The project is read tenant-pinned; an unreadable project FAILS the
    // render through the one failure path below rather than hosting a possibly-personal cut publicly.
    // WAVE 159 (159D, acceptance 43): the meeting CMA reel of a listing presentation (comparable addresses and prices) is PRIVATE.
    let hostBucket = renderHostBucketForPresentation(intent.entityType, composition.composition_id, RENDER_MEDIA_BUCKET)
    if (intent.entityType === "video_project" && intent.entityId) {
      const { data: proj, error: projErr } = await svc.from("ai_video_projects")
        .select("contact_id").eq("id", intent.entityId).eq("brokerage_id", intent.brokerageId).maybeSingle()
      if (projErr) throw new Error(`the host bucket cannot be decided — video project ${intent.entityId} unreadable: ${projErr.message}`)
      hostBucket = renderHostBucketFor(proj as { contact_id?: string | null } | null)
    }
    const uploaded = { url: await hostRenderedMedia(svc, path, working, outputContentType(composition.duration_frames), hostBucket) }

    // The finish identity, from what actually landed — the second half of the
    // cache key. Stamped only when the caller supplied a frame key; a caller
    // that does not participate in the cache leaves artifact_key NULL and is
    // simply never served from (and never serves), rather than being keyed on a
    // guess.
    const finish: FinishInputs = {
      introClipUrl, outroClipUrl, musicTrackUrl, musicVolumePct, musicLoop, narrationAudioUrl,
    }
    const artifactKey = frameKey ? computeArtifactKey(frameKey, finish) : null

    // Audit: record the per-asset attribution alongside the standard fields.
    //
    // THE SUCCESS WRITE READS ITS OWN ERROR (§3), for exactly the reason
    // serveFromCache states 100 lines away in lib/remotion/render-cache.ts:206:
    // "A rejected write here would leave the row 'rendering' forever while we
    // reported a hit — the exact class of silent failure this OS keeps finding."
    // The same sentence is true of this write and it was the one that did not
    // check. supabase-js RESOLVES a refusal, so a PGRST204 on any column named
    // here refuses the WHOLE update and nothing was recorded — yet this function
    // went on to return ok:true with an output_url, the route returned HTTP 200
    // with it, and the row stayed 'rendering' with output_url NULL: a finished
    // mp4 hosted in the bucket that no render row, no cache probe and no
    // marketing_asset can ever point at. Thrown rather than returned so the
    // catch below takes the ONE already-proven failure path (mark the row
    // failed, return ok:false), and the message carries the orphaned URL so the
    // file is recoverable instead of merely lost.
    const { error: completionError } = await svc.from("remotion_composition_renders")
      .update({
        render_status:       "succeeded",
        output_url:          uploaded.url,
        used_intro_asset_id: introAssetId,
        used_outro_asset_id: outroAssetId,
        used_music_asset_id: musicAssetId,
        used_voiceover:      usedVoiceover,
        frame_key:           frameKey ?? null,
        artifact_key:        artifactKey,
        completed_at:        new Date().toISOString(),
      })
      .eq("id", renderId)
    if (completionError) {
      throw new Error(
        `render row completion write REFUSED (${completionError.message}); `
        + `the finished file is hosted at ${uploaded.url} but the row was never moved to succeeded`,
      )
    }

    // Freshness telemetry — a refusal is logged, never allowed to fail a render
    // that has already landed.
    const { error: freshnessError } = await svc.from("remotion_compositions")
      .update({ last_rendered_at: new Date().toISOString() })
      .eq("composition_id", composition.composition_id)
    if (freshnessError) {
      console.warn(
        `[render-coordinator] last_rendered_at not stamped for ${composition.composition_id}: ${freshnessError.message}`,
      )
    }

    // Capture the finished render into the reusable marketing_assets library so
    // every chart reel / section video / avatar clip / b-roll can be repurposed
    // across social, email, listing promo, and ads. Best-effort + idempotent —
    // a capture failure must not fail the render.
    try {
      const { captureRenderAsMarketingAsset } = await import("@/lib/marketing/capture-render-asset")
      await captureRenderAsMarketingAsset(renderId, svc)
    } catch { /* asset capture is best-effort */ }

    return {
      ok: true,
      outputUrl:    uploaded.url,
      thumbnailUrl: null,
      introAssetId, outroAssetId, musicAssetId,
      finish, artifactKey,
    }
  } catch (e) {
    await recordRenderCompleted({
      renderId,
      compositionId: composition.composition_id,
      status:        "failed",
      errorMessage:  (e as Error).message,
    })
    // IMMEDIATE OWNERSHIP (wave 142, lane 142F): an output the host refused as
    // unplayable would, before the probe, have been stamped succeeded — so it is
    // raised to the Asset Manager in THIS request, not on the next OS-health sweep.
    // Every other class stays on the queue's bounded retry + the sweep. Best-effort.
    try {
      const { escalateRenderFailure } = await import("./render-escalation")
      await escalateRenderFailure(svc, {
        brokerageId: intent.brokerageId, renderId, compositionId: composition.composition_id, error: (e as Error).message,
      })
    } catch (escErr) {
      console.warn("[render-coordinator] render failure escalation did not land:", (escErr as Error).message)
    }
    return { ok: false, error: (e as Error).message }
  }
}

// TOMBSTONE (lane 63B, CLAUDE.md §1) — `export { estimateCompositionCost }` was
// REMOVED here (forwarded-only re-export, no importer). Survivor:
// lib/remotion/registry.ts:182 — app/actions/composition-library.ts already
// imports estimateCompositionCost from there directly.
