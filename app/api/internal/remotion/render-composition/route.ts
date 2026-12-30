/**
 * app/api/internal/remotion/render-composition/route.ts
 *
 * Wave 39 m172 — the GENERIC Remotion render endpoint. Renders ANY
 * composition registered in remotion_compositions, keyed only by a
 * queued remotion_composition_renders row. This is the "last mile" that
 * makes the Asset Manager's start_render / restart_failed_render actions
 * (m171) actually produce a video — previously only JustListedReel
 * (render-just-listed) and the newsletter video had render paths, so a
 * queued MarketUpdateReel / JustSoldReelSquare row sat forever.
 *
 * Unlike render-just-listed (which is bespoke: loads listing facts,
 * drafts a script, runs compliance, synthesizes ElevenLabs TTS, submits
 * hybrid D-ID), this endpoint is intentionally GENERIC: the caller (Asset
 * Manager / W40 ad creator) supplies the composition props up front and
 * persists them on the render row (m172 input_props). We:
 *
 *   1. Claim the queued row atomically (queued → rendering).
 *   2. Resolve the brokerage's tier + the composition registry row.
 *   3. Bundle Remotion, selectComposition({ id, inputProps }).
 *   4. STILL composition (duration_frames<=1: thumbnail / postcard /
 *      lead-magnet / newsletter-thumb)  → renderStill → PNG → blob.
 *      MOVING composition → renderMedia → MP4 buffer → the existing
 *      render-coordinator finalize (bookends + music + audit + upload).
 *   5. On any failure mark the row 'failed' so the Asset Manager
 *      surfaces it next cycle (and can propose restart_failed_render).
 *
 * Auth: CRON_SECRET — invoked by the composition-render-queue cron,
 * never by a user directly.
 *
 * Chromium: same @sparticuz/chromium-min pattern as render-just-listed.
 * maxDuration=300 for the bundle + render headroom.
 */
import "server-only"
import { NextResponse, type NextRequest } from "next/server"
import { createServiceClient } from "@/lib/supabase/service"
import { verifyCronAuth } from "@/lib/cron-auth"
import { resolvePlanTier } from "@/lib/billing/plan-tier"
import { getBundle } from "@/lib/remotion/bundle-cache"
import { getComposition, recordRenderCompleted, canAccessComposition, claimQueuedRender, type CompositionTier } from "@/lib/remotion/registry"
import { finalizeCoordinatedRender } from "@/lib/remotion/render-coordinator"
import { NO_FINISH } from "@/lib/remotion/composition-cache"
import {
  predictFinishInputs, probeRenderCache, serveFromCache, stampRenderKeys,
} from "@/lib/remotion/render-cache"
import {
  isStillComposition,
  outputContentType,
  outputExtension,
  // (wave 156, 156S) PICKABLE_RENDER_STATUS: the claim's status test lives in lib/remotion/registry.ts claimQueuedRender.
  buildRenderIntent,
  resolveInputProps,
  needsThumbnailPass,
  resolveThumbnailProps,
  type QueuedRenderRow,
} from "@/lib/remotion/render-decision"
import {
  missingContentProps, describeMissingContent, contentContractError, finishVoiceoverUrl,
} from "@/lib/remotion/content-contract"
import { selectComposition, renderMedia, renderStill } from "@remotion/renderer"
import path from "node:path"
import fs from "node:fs/promises"
import { tmpdir } from "node:os"
import { DELIVERY_RENDER_OPTIONS } from "@/lib/video/stitch-graph" // wave 159 (159P): the delivery spec's survivor, beside the stitch's own conform/encode

export const dynamic = "force-dynamic"
export const maxDuration = 300
export const runtime = "nodejs"

// TOMBSTONE (lane 86G): the local `unauthorized()` 401 helper had one caller, the
// fail-OPEN `if (process.env.CRON_SECRET && …)` gate in POST. Survivor:
// lib/cron-auth.ts verifyCronAuth (500 when unset, 401 when missing/wrong).

interface ReqBody {
  render_id: string
}

const VALID_TIERS: CompositionTier[] = ["solo_agent", "team", "brokerage", "multi_location", "platform"]

export async function POST(req: NextRequest) {
  // Fail closed (lane 86G): this read `if (process.env.CRON_SECRET && … !== …)`,
  // which SKIPPED the check when the secret was unset. Callers send Bearer.
  const denied = verifyCronAuth(req)
  if (denied) return denied

  let body: ReqBody
  try { body = (await req.json()) as ReqBody } catch { return NextResponse.json({ error: "bad json" }, { status: 400 }) }
  if (!body.render_id) return NextResponse.json({ error: "render_id required" }, { status: 400 })

  const svc = createServiceClient()

  // 1. Claim the row atomically (queued → rendering) so a concurrent
  //    cron tick can't double-render the same row.
  //    The ONE guarded transition, driven by test:wave156-s (wave 156, lane 156S):
  //    lib/remotion/registry.ts claimQueuedRender — matched on the id AND
  //    PICKABLE_RENDER_STATUS, the row returned with its OWN brokerage_id.
  const claim = await claimQueuedRender(
    svc, body.render_id,
  )
  // A REFUSED CLAIM IS NOT AN EMPTY QUEUE (CLAUDE.md §3). supabase-js RESOLVES
  // a refusal: a PGRST204 on any column named in the update or the select, a
  // transient PostgREST 5xx, or a .maybeSingle() that matched more than one row
  // all come back with data null and error set — byte-identical to "this row is
  // not queued". Read as the latter, the route answered HTTP 200 `skipped`, the
  // composition-render-queue cron logged processed:1 and moved on, and the row
  // stayed 'queued' — so the NEXT tick picked the same oldest row and did it
  // again, forever: a video that is never rendered, never failed, and never
  // surfaced to the Asset Manager as anything at all. The row is deliberately
  // NOT marked failed here: the claim did not happen, so it is not ours to
  // terminate, and a 500 is what makes the cron's own response carry the reason.
  if (claim.error) {
    console.error(`[render-composition] claim REFUSED for render ${body.render_id}: ${claim.error.message}`)
    return NextResponse.json({
      ok: false, render_id: body.render_id,
      error: `claim_refused: ${claim.error.message}`,
    }, { status: 500 })
  }
  const row = claim.data as (QueuedRenderRow & { id: string; used_did_avatar?: boolean | null; used_voiceover?: boolean | null }) | null
  if (!row) {
    return NextResponse.json({ skipped: "render row not in queued state or not found" }, { status: 200 })
  }

  try {
    // 2. Resolve the composition registry row + the brokerage tier.
    const composition = await getComposition(row.composition_id)
    if (!composition) throw new Error("composition_not_registered")
    if (!composition.is_active) {
      await recordRenderCompleted({
        renderId: row.id, compositionId: row.composition_id,
        status: "cancelled", errorMessage: "composition_inactive",
      })
      return NextResponse.json({ skipped: "composition_inactive", render_id: row.id }, { status: 200 })
    }
    const callerTier = await resolveBrokerageTier(svc, row.brokerage_id)

    // 2b. TIER GATE — enforced here because this is the only place it can
    //     refuse. canAccessComposition existed but was called ONLY from
    //     beginCoordinatedRender, which had zero callers, so tier_access was
    //     collected and never honoured: a solo_agent brokerage could queue
    //     ProductPromoReel (tier_access = {platform}, the platform's own
    //     product marketing) and it would render. Cancelled rather than failed
    //     — nothing went wrong, the render was simply not theirs to have.
    if (!canAccessComposition(callerTier, composition)) {
      await recordRenderCompleted({
        renderId: row.id, compositionId: row.composition_id,
        status: "cancelled",
        errorMessage: `composition_not_reachable_at_tier:${callerTier}`,
      })
      return NextResponse.json({
        skipped: "composition_not_reachable_at_tier",
        render_id: row.id, caller_tier: callerTier, tier_access: composition.tier_access,
      }, { status: 200 })
    }

    // 2c. CONTENT CONTRACT — the backstop that makes "no demo data" a property
    //     of the OS rather than a promise each producer keeps. Remotion MERGES
    //     input props over the composition's Studio defaults, so a render whose
    //     content props were never staged does not come out blank; it comes out
    //     confident and wrong (123 Main Street at $625,000, equity of $600,000
    //     against $500,000 paid, a five-star review from a client who does not
    //     exist) and reports success. Refused BEFORE the cache probe, so a
    //     refusal never keys or serves an artifact.
    //
    //     This also closes a race the audit turned up: render-just-listed and
    //     render-newsletter-video render directly and then file an AUDIT row via
    //     recordRenderQueued, which inserts at render_status='queued'. If the
    //     coordinator finalize that follows fails — or the queue cron ticks in
    //     between — that row is drained through here and re-rendered from its
    //     near-empty props. Before this gate that produced a second, fully
    //     fabricated cut of a real listing promo.
    //
    //     Cancelled, not failed: nothing broke. The render was not renderable.
    const missingContent = missingContentProps(row.composition_id, row.input_props)
    if (missingContent.length > 0) {
      await recordRenderCompleted({
        renderId: row.id, compositionId: row.composition_id,
        status: "cancelled",
        errorMessage: contentContractError(missingContent),
      })
      console.warn(`[render-composition] ${describeMissingContent(row.composition_id, missingContent)}`)
      return NextResponse.json({
        skipped: "content_props_missing",
        render_id: row.id, composition_id: row.composition_id,
        missing: missingContent,
        detail: describeMissingContent(row.composition_id, missingContent),
      }, { status: 200 })
    }

    // 2d. THE VOICE AT THE DOOR (wave 159, 159V) — a narration staged in an agent's cloned voice is re-asked
    //     NOW, not trusted from when it was synthesized: consent withdrawn, expired, a use never granted, an
    //     agent deactivated or moved to another tenant, or a clone belonging to another agent → this render
    //     does not happen. lib/video/reel-voiceover.ts stagedVoiceoverRefusal is the one rule (the ONE gate,
    //     lib/did/speech-route.ts gateClonedVoice). A gate that could not RUN fails the row (retried by the
    //     requeue), never renders on an unanswered question.
    const { stagedVoiceoverRefusal } = await import("@/lib/video/reel-voiceover")
    const voiceRefusal = await stagedVoiceoverRefusal(svc, row)
    if (voiceRefusal) {
      await recordRenderCompleted({
        renderId: row.id, compositionId: row.composition_id,
        status: voiceRefusal.terminal ? "cancelled" : "failed",
        errorMessage: voiceRefusal.reason,
      })
      return NextResponse.json({
        skipped: voiceRefusal.terminal ? "voice_consent_refused" : "voice_consent_unchecked",
        render_id: row.id, detail: voiceRefusal.reason,
      }, { status: 200 })
    }

    // 2e. THE FACE AT THE DOOR (wave 159 Dec 23 round B, lane MD2 — P0-1) — a render that shows a person's face (the D-ID
    //     avatar track, the studio presenter) asks that face's grant NOW: a twin withdrawn after the render was queued, retried
    //     or created as a chapter's 9:16 child does not reach the frames. lib/video/reel-voiceover.ts stagedLikenessRefusal is the
    //     one rule (the face's own survivor, lib/did/speech-route.ts resolveLikenessOwnership, and the avatar clip's voice through
    //     gateClonedVoice). Terminal → cancelled; a read that could not run → failed (the bounded requeue asks again).
    const { stagedLikenessRefusal } = await import("@/lib/video/reel-voiceover")
    const faceRefusal = await stagedLikenessRefusal(svc, row)
    if (faceRefusal) {
      await recordRenderCompleted({
        renderId: row.id, compositionId: row.composition_id,
        status: faceRefusal.terminal ? "cancelled" : "failed",
        errorMessage: faceRefusal.reason,
      })
      return NextResponse.json({
        skipped: faceRefusal.terminal ? "likeness_grant_refused" : "likeness_grant_unchecked",
        render_id: row.id, detail: faceRefusal.reason,
      }, { status: 200 })
    }

    const inputProps = resolveInputProps(row.input_props)
    const isStill = isStillComposition(composition.duration_frames)

    // OI-W160-13: a carousel slide draws the logo itself, so the logo is verified from our own storage BEFORE anything renders
    // (lib/branding/logo-readable.ts, never a fetch of the URL). Held, nothing rendered, when there is none or it can't be read.
    let slideMarker = "" // names the file with the logo it carries, so nothing stamps it again
    if (row.composition_id === "CarouselSlide") {
      const logo = (inputProps as { brand?: { logoUrl?: string | null } } | null)?.brand?.logoUrl?.trim() || null
      const { logoFileReadable, LOGO_UNREADABLE } = await import("@/lib/branding/logo-readable")
      const why = !logo
        ? "Add your logo: this carousel is held because no brokerage or team logo is on file. Upload it under Settings, Branding, then run it again."
        : (await logoFileReadable(logo, row.brokerage_id)) ? null : LOGO_UNREADABLE
      if (why) {
        await recordRenderCompleted({ renderId: row.id, compositionId: row.composition_id, status: "failed", errorMessage: why })
        return NextResponse.json({ skipped: "logo_held", render_id: row.id, detail: why }, { status: 200 })
      }
      slideMarker = (await import("@/lib/storage/parse-object-url")).logoMarker(logo!)
    }

    // 2c. CACHE PROBE — before the bundle, before Chromium, before any spend.
    //     Identity is (composition + deploy code revision + geometry + canonical
    //     props) for the frames, plus the finish inputs the coordinator will mux
    //     over them. A still has no finish pass, so its finish is the empty one.
    //     We look up on the PREDICTED finish and stamp on the ACTUAL one, so a
    //     misprediction costs a wasted render, never a wrong artifact.
    const cacheScope = {
      brokerageId: row.brokerage_id,
      scopeType: (row.scope_type ?? "brokerage") as "agent" | "team" | "brokerage",
      scopeId: row.scope_id ?? row.brokerage_id,
    }
    const predictedFinish = isStill
      ? NO_FINISH
      : await predictFinishInputs(svc, cacheScope, composition, {
          musicMood: ((row.input_props as { music_mood?: unknown } | null)?.music_mood as string | undefined) ?? null,
          // The SAME rule the coordinator's mux applies (avatar wins → no finish voiceover), so the
          // predicted finish and the actual one cannot disagree (wave 91 lane 91A).
          narrationAudioUrl: finishVoiceoverUrl(row.input_props as Record<string, unknown> | null),
        })
    const probe = await probeRenderCache(svc, {
      brokerageId: row.brokerage_id,
      composition,
      props: row.input_props,
      finish: predictedFinish,
    })

    if (probe.hit) {
      const served = await serveFromCache(svc, row.id, probe)
      if (served.ok) {
        // Downstream coordination still runs: the reel is genuinely ready, it
        // just did not need re-rendering. The marketing_assets capture is the
        // ONE thing skipped — the origin render already filed this exact file,
        // and the capture dedupes on render id, not on url.
        await runPostRenderCoordination(svc, row, served.outputUrl!, probe.hit.thumbnailUrl)
        return NextResponse.json({
          ok: true, render_id: row.id, kind: isStill ? "still" : "video",
          output_url: served.outputUrl, thumbnail_url: probe.hit.thumbnailUrl,
          cache_hit: true, served_from_render_id: probe.hit.renderId,
          artifact_key: probe.artifactKey,
        })
      }
      // The serve write was REFUSED. Fall through and render: leaving the row
      // 'rendering' while reporting a hit is exactly the silent failure this
      // build exists to remove.
      console.warn("[render-composition] cache serve refused; rendering instead:", served.reason)
    }

    // Identity stamped before the heavy work so a concurrent sibling can see
    // what is already in flight for this key. Skipped when the revision is
    // unknowable — an unkeyed render is simply never reused, which is the safe
    // direction.
    if (probe.cacheable) {
      await stampRenderKeys(svc, row.id, { frameKey: probe.frameKey, artifactKey: probe.artifactKey })
    }

    // 3. Bundle once (module-cached) + resolve Chromium.
    const entryPoint = path.join(process.cwd(), "remotion", "index.ts")
    const bundleLocation = await getBundle(entryPoint)
    const executablePath = await resolveChromium()
    // Wave 154 (lane 154M): a render input may carry a stored docref:// reference (a personal avatar track lives in the private
    // personal-videos bucket). Resolved HERE, for the renderer only, to a link that lives the signer's ceiling (one hour — a
    // render fetches its inputs within minutes); the persisted props and the cache identity keep the stable reference. A refused
    // signer fails the render with its reason — never a public link.
    const { resolveDocumentRefsInProps } = await import("@/lib/storage/signed-doc-url")
    const forRender = await resolveDocumentRefsInProps(svc as never, inputProps)
    if (!forRender.ok) {
      await recordRenderCompleted({ renderId: row.id, compositionId: row.composition_id, status: "failed", errorMessage: `a private render input could not be opened: ${forRender.reason}` })
      return NextResponse.json({ error: "render_input_unavailable", render_id: row.id, detail: forRender.reason }, { status: 502 })
    }
    const renderInputProps = forRender.props

    if (isStill) {
      // 4a. STILL — renderStill → PNG → blob. No coordinator (stills
      //     have no audio to mix or bookends to concat).
      const bytes = await renderStillToBuffer(bundleLocation, row.composition_id, renderInputProps, executablePath, row.id)
      const { hostRenderedMedia, renderHostBucketFor, RENDER_MEDIA_BUCKET } = await import("@/lib/remotion/media-host")
      // 146C-SO-04 (wave 153, lane 153Q): the MOVING path (render-coordinator.ts) and the card below already
      // host a project addressed to ONE contact in the private bucket; this STILL path took the public
      // default, so a contact-only still of a welcome-video project landed in `video-assets`. Same rule,
      // same tenant-pinned read: an unreadable project FAILS the render (the outer catch) rather than
      // hosting a possibly-personal still publicly.
      let stillBucket = RENDER_MEDIA_BUCKET
      if (row.entity_type === "video_project" && row.entity_id) {
        const { data: proj, error: projErr } = await svc.from("ai_video_projects")
          .select("contact_id").eq("id", row.entity_id).eq("brokerage_id", row.brokerage_id).maybeSingle()
        if (projErr) throw new Error(`still host bucket undecidable — project ${row.entity_id} unreadable: ${projErr.message}`)
        stillBucket = renderHostBucketFor(proj as { contact_id?: string | null } | null)
      }
      // Extension + content type come from the ONE decision helper the
      // simulator proves (render-decision.ts), not a literal restated here.
      const uploaded = { url: await hostRenderedMedia(svc, `compositions/${row.brokerage_id}/${row.composition_id}/${row.id}${slideMarker}.${outputExtension(composition.duration_frames)}`, bytes, outputContentType(composition.duration_frames), stillBucket) }
      await recordRenderCompleted({
        renderId: row.id, compositionId: row.composition_id,
        status: "succeeded", outputUrl: uploaded.url, thumbnailUrl: uploaded.url,
      })
      // Stills join the reusable marketing_assets library too (flyers,
      // hangers, carousel slides) — the ads media resolver and the asset
      // library must see every finished deliverable, not just videos.
      // (A contact-only still is refused by captureRenderAsMarketingAsset itself — the one rule.)
      try {
        const { captureRenderAsMarketingAsset } = await import("@/lib/marketing/capture-render-asset")
        await captureRenderAsMarketingAsset(row.id, svc)
      } catch { /* capture is best-effort — the render itself succeeded */ }
      return NextResponse.json({ ok: true, render_id: row.id, kind: "still", output_url: uploaded.url })
    }

    // 4b. MOVING — renderMedia → MP4 buffer → coordinator finalize
    //     (bookends + music + audit + blob upload).
    const selected = await selectComposition({
      serveUrl: bundleLocation,
      id:       row.composition_id,
      inputProps: renderInputProps ?? {},
    })
    const outPath = path.join(tmpdir(), `composition-${row.id}.mp4`)
    await renderMedia({
      composition: selected,
      serveUrl:    bundleLocation,
      // ONE delivery spec (lib/video/cinema-finish.ts § DELIVERY SPEC): h264 yuv420p BT.709,
      // an audio track always present, AAC 48 kHz — what the stitch + mixers conform to.
      ...DELIVERY_RENDER_OPTIONS,
      outputLocation: outPath,
      inputProps:  renderInputProps ?? {},
      concurrency: 1,
      chromiumOptions: { headless: true, gl: "swangle" },
      ...(executablePath ? { browserExecutable: executablePath } : {}),
    })
    const buffer = await fs.readFile(outPath)
    await fs.unlink(outPath).catch(() => {})

    const intent = buildRenderIntent(row, callerTier)
    // The frame key travels into finalize so the artifact key persisted is
    // computed from the finish inputs that ACTUALLY landed (a bookend whose
    // ffmpeg concat failed did not change the video and must not change its
    // key), overwriting the prediction stamped above.
    const result = await finalizeCoordinatedRender(
      intent, row.id, buffer, probe.cacheable ? probe.frameKey : null,
    )
    if (!result.ok) {
      // finalize already marked the row failed.
      return NextResponse.json({ ok: false, render_id: row.id, error: result.error }, { status: 500 })
    }

    // 4c. Companion thumbnail — every moving composition declares a
    //     thumbnail_composition_id (VideoCoverThumb / NewsletterDigestThumb)
    //     so the video is share-card + og:image + AI-search discoverable
    //     (ChatGPT browse / Perplexity / Google AI Overviews read the card
    //     since they don't index video). Best-effort: the video already
    //     succeeded, so a thumbnail failure must NOT fail the render.
    //
    //     THE COMPANION PASS ASKS THE CONTRACT TOO (2026-09-03). The backstop
    //     at the top of this handler asks missingContentProps about the MOVING
    //     composition and nothing asked about the CARD, so the one still this
    //     route renders on its own initiative was the one still nothing gated.
    //     resolveThumbnailProps returns undefined when a producer staged no
    //     thumbnail_props, renderStillToBuffer passes `props ?? {}`, and Remotion
    //     merges {} over defaultProps — so the card came out as VideoCoverThumb's
    //     Studio fixture: "Just Listed — 123 Main Street", "$625K · 3 bd · 2 ba ·
    //     Brickell, FL", "Your Agent", and the sample seoHint. That PNG becomes
    //     remotion_composition_renders.thumbnail_url, which app/v/[slug] publishes
    //     as og:image and the player poster — a fabricated address and price as
    //     the share card of a real client's video, and a fabricated summary handed
    //     to the AI-search surface the hint exists to win.
    //     PARTIAL cards were the same defect quieter: the five producers that DO
    //     stage thumbnail_props (partners-meeting, board-packet-reel,
    //     deal-room-reel, listing-pitch-reel, go-live-readiness) stage a real
    //     title/subtitle and NO seoHint, so a Board Packet card printed the
    //     just-listed sample sentence as its summary line.
    //     SKIPPED, NEVER FAILED: the video already succeeded and the rule above
    //     stands — a thumbnail problem must not fail a render. The producer is
    //     named the missing props so the fix lands where the facts are
    //     (`seoHint: seoHintFromNarration(<gated script>)`, the move
    //     render-just-listed already makes).
    let thumbnailUrl: string | null = null
    let thumbnailSkipped: string | null = null
    if (needsThumbnailPass(composition)) {
      // The whole pass stays inside ONE try, the contract question included:
      // the outer handler's catch marks the RENDER failed, and the video has
      // already succeeded by this line. Nothing about a card may reach it.
      try {
        const thumbComposition = composition.thumbnail_composition_id!
        const thumbProps = resolveThumbnailProps(row.input_props)
        const thumbMissing = missingContentProps(thumbComposition, thumbProps)
        if (thumbMissing.length > 0) {
          thumbnailSkipped = contentContractError(thumbMissing)
          console.warn(
            `[render-composition] ${row.composition_id} render ${row.id}: companion ${thumbComposition} SKIPPED — `
            + describeMissingContent(thumbComposition, thumbMissing),
          )
        } else {
          // Wave 154 (lane 154M): the companion card's props are resolved for the renderer exactly like the main props.
          const thumbForRender = await resolveDocumentRefsInProps(svc as never, thumbProps)
          if (!thumbForRender.ok) throw new Error(`a private card input could not be opened: ${thumbForRender.reason}`)
          const thumbBytes = await renderStillToBuffer(
            bundleLocation, thumbComposition, thumbForRender.props, executablePath, `${row.id}-thumb`,
          )
          const { hostRenderedMedia, renderHostBucketFor } = await import("@/lib/remotion/media-host")
          // WAVE 146 (146Z): the card of a project addressed to ONE contact is hosted PRIVATE, like its video
          // (lib/remotion/render-coordinator.ts). An unreadable project skips the card (caught below), never hosts it publicly.
          let thumbProject: { contact_id?: string | null } | null = null
          if (row.entity_type === "video_project" && row.entity_id) {
            const { data: proj, error: projErr } = await svc.from("ai_video_projects")
              .select("contact_id").eq("id", row.entity_id).eq("brokerage_id", row.brokerage_id).maybeSingle()
            if (projErr) throw new Error(`card host bucket undecidable — project ${row.entity_id} unreadable: ${projErr.message}`)
            thumbProject = proj as { contact_id?: string | null } | null
          }
          thumbnailUrl = await hostRenderedMedia(svc, `compositions/${row.brokerage_id}/${row.composition_id}/${row.id}-thumb.png`, thumbBytes, "image/png", renderHostBucketFor(thumbProject))
          const { error: thumbWriteError } = await svc.from("remotion_composition_renders")
            .update({ thumbnail_url: thumbnailUrl })
            .eq("id", row.id)
          // A refused write leaves the PNG hosted and the row pointing at
          // nothing, so /v/[slug] publishes no og:image over a card that exists.
          if (thumbWriteError) {
            console.warn(`[render-composition] thumbnail_url write REFUSED for render ${row.id} (${thumbWriteError.message}); the card at ${thumbnailUrl} is hosted but unreferenced`)
          }
        }
      } catch (e) {
        console.warn("[render-composition] thumbnail pass failed; video kept:", (e as Error).message)
      }
    }

    await runPostRenderCoordination(svc, row, result.outputUrl ?? null, thumbnailUrl)

    return NextResponse.json({
      ok: true, render_id: row.id, kind: "video", output_url: result.outputUrl,
      thumbnail_url: thumbnailUrl,
      ...(thumbnailSkipped ? { thumbnail_skipped: thumbnailSkipped } : {}),
      used_intro_asset_id: result.introAssetId,
      used_outro_asset_id: result.outroAssetId,
      used_music_asset_id: result.musicAssetId,
      cache_hit: false,
      cacheable: probe.cacheable,
      frame_key: probe.cacheable ? probe.frameKey : null,
      artifact_key: result.artifactKey,
    })
  } catch (err) {
    const msg = (err as Error).message
    await recordRenderCompleted({
      renderId: row.id, compositionId: row.composition_id,
      status: "failed", errorMessage: msg.slice(0, 800),
    })
    // IMMEDIATE OWNERSHIP (wave 142, lane 142F) — the still path hosts directly (no
    // coordinator), so an unplayable output refused by the host is escalated here too.
    try {
      const { escalateRenderFailure } = await import("@/lib/remotion/render-escalation")
      await escalateRenderFailure(svc, { brokerageId: row.brokerage_id, renderId: row.id, compositionId: row.composition_id, error: msg })
    } catch (escErr) {
      console.warn("[render-composition] render failure escalation did not land:", (escErr as Error).message)
    }
    return NextResponse.json({ ok: false, render_id: row.id, error: msg }, { status: 500 })
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────

/**
 * Director reel completion → hand the finished COMPOSITE to the Campaign
 * Orchestrator AND to the multi-channel fan-out.
 *
 * When this render is the final composite for a Director-commissioned reel
 * (entity_type='video_project'), flip the linked ai_video_projects to completed
 * with the BRANDED composite URL, then publish the coordination signal so the
 * Asset Manager → Campaign Orchestrator 1:1 delivery (contact_outreach_ready)
 * fires on the branded cut. This closes the autonomous loop that previously
 * died at staging (commissionVideo staged but nothing rendered/announced it).
 *
 * WHAT WAS MISSING — the fan-out. `video.generated` (handleVideoGenerated in
 * lib/orchestrator/internal) is the handler that turns a finished video into an
 * email draft, an SMS draft, a listing_media row on the property page, one
 * social draft per platform, and an embed into every campaign asset. It was
 * emitted ONLY by poll-did-videos, so a Remotion-rendered video — which is most
 * of them — reached the signal bus and nothing else. It is emitted here now, on
 * the SAME dedupe key poll-did-videos uses (`video.generated:<projectId>`), so
 * a hybrid D-ID→Remotion video fans out exactly once, off the branded composite.
 *
 * DELIVERABLE vs INTERNAL-ONLY. The fan-out runs only for
 * entity_type='video_project' — a render whose delivery intent is an
 * ai_video_projects row (the Director's commissioned reel, the avatar handoff),
 * which is where the recipient actually lives: contact_id, listing_id,
 * marketing_campaign_id, video_type. Every internal reel carries its OWN entity
 * type and has no project row — 'board_packet_reel', 'partners_meeting_reel',
 * 'deal_room_reel', 'listing_pitch_reel' (agent-facing), 'listing_presentation'
 * (the seller drip's section reels, delivered on their own timetable by
 * deliverDueSections) — so none of them can be fanned out to a client by this
 * path. That is a structural distinction, not a list to maintain: no project
 * row, no addressee, no fan-out.
 *
 * Extracted so a CACHE HIT runs the identical loop: the reel is genuinely ready
 * whether or not this particular request had to render it, and a cached reel
 * that never reached the Campaign Orchestrator would be a delivery the client
 * silently never got — a caching "win" that loses the actual outcome.
 */
async function runPostRenderCoordination(
  svc: ReturnType<typeof createServiceClient>,
  row: { id: string; brokerage_id: string; agent_user_id: string | null; entity_type: string | null; entity_id: string | null },
  outputUrl: string | null,
  thumbnailUrl: string | null,
): Promise<void> {
  // The platform's own product video (lib/platform/product-content-autopilot.ts):
  // the finished file is the draft's video_url, which is what lets it be posted.
  if (row.entity_type === "platform_social_draft" && row.entity_id) {
    if (!outputUrl) return
    const { data: attached, error } = await svc.from("platform_social_drafts")
      .update({ video_url: outputUrl, updated_at: new Date().toISOString() })
      .eq("id", row.entity_id).eq("media_type", "video").select("id")
    if (error) console.error("[render-composition] platform draft video_url attach refused:", error.message)
    else if (!attached?.length) console.error("[render-composition] platform draft video_url attach matched no row:", row.entity_id)
    return
  }
  // A listing-presentation chapter's finished 16:9 master queues its 9:16 version (wave 159 round QZ, lane QV — the producer is
  // lib/listing-presentation/section-render.ts queueVerticalChapterVersion: idempotent, re-screens the seller's figures, never
  // narrates again). A refusal is said; it never fails the master.
  if (row.entity_type === "listing_presentation" && row.entity_id && outputUrl) {
    try {
      const { queueVerticalChapterVersion } = await import("@/lib/listing-presentation/section-render")
      const v = await queueVerticalChapterVersion(svc, { brokerageId: row.brokerage_id, renderId: row.id })
      if (!v.queued && !v.already) console.warn(`[render-composition] vertical chapter for ${row.id} not queued — ${v.reason}`)
    } catch (e) {
      console.error("[render-composition] vertical chapter producer failed:", (e as Error).message)
    }
    return
  }
  if (row.entity_type !== "video_project" || !row.entity_id) return
  try {
    const { error: reelCompleteErr } = await svc.from("ai_video_projects")
      .update({
        status: "completed",
        video_url: outputUrl,
        thumbnail_url: thumbnailUrl ?? undefined,
        updated_at: new Date().toISOString(),
      })
      .eq("id", row.entity_id)
    if (reelCompleteErr) throw new Error(`ai_video_projects completion refused: ${reelCompleteErr.message}`)
    const { publishVideoCoordinationSignals } = await import("@/lib/kernel/video-coordination")
    await publishVideoCoordinationSignals(row.entity_id, svc)
  } catch (e) {
    console.error("[render-composition] director-reel coordination publish failed:", (e as Error).message)
  }

  // ── The multi-channel fan-out (email / SMS / portal / social / campaign) ──
  try {
    await emitRemotionVideoGenerated(svc, row)
  } catch (e) {
    console.error("[render-composition] video.generated fan-out failed:", (e as Error).message)
  }
}

/**
 * Emit `video.generated` for a finished Remotion composite so handleVideoGenerated
 * fans it out. Reads the delivery intent off the project row — that row is what
 * knows WHO the video is for.
 *
 * ID SPACES ARE RESOLVED, NEVER SUBSTITUTED. handleVideoGenerated writes
 * ai_message_drafts.agent_user_id and calls createSocialPost({userId}), both of
 * which are the USERS class. remotion_composition_renders.agent_user_id is
 * already users-class; ai_video_projects.agent_id is AGENTS-class (m366), so it
 * is resolved through agents.user_id rather than passed across. If neither
 * yields a real users.id the event is emitted WITHOUT one and the handler's
 * agent-addressed branches skip — better than stamping a draft with an id from
 * the wrong space.
 */
async function emitRemotionVideoGenerated(
  svc: ReturnType<typeof createServiceClient>,
  row: { id: string; brokerage_id: string; agent_user_id: string | null; entity_id: string | null },
): Promise<void> {
  if (!row.entity_id || !row.brokerage_id) return

  const { data: project, error } = await svc
    .from("ai_video_projects")
    .select("id, brokerage_id, agent_id, video_type, listing_id, contact_id, marketing_campaign_id, status")
    .eq("id", row.entity_id)
    .maybeSingle()
  if (error) {
    console.error(`[render-composition] project ${row.entity_id} unreadable for fan-out: ${error.message}`)
    return
  }
  if (!project) return
  const p = project as {
    brokerage_id: string | null
    agent_id: string | null
    video_type: string | null
    listing_id: string | null
    contact_id: string | null
    marketing_campaign_id: string | null
    status: string | null
  }
  // Only a project the coordination step actually completed is fanned out — a
  // render that finished but whose project write failed is not a deliverable.
  if (p.status !== "completed") return

  let agentUserId: string | null = row.agent_user_id
  if (!agentUserId && p.agent_id) {
    const { resolveUserIdForAgentRecord } = await import("@/lib/kernel/agent-identity")
    agentUserId = await resolveUserIdForAgentRecord(svc, p.agent_id)
    if (!agentUserId) {
      console.warn(`[render-composition] no users row behind agents.id=${p.agent_id} — fanning out unattributed`)
    }
  }

  const { emitEventFromCron } = await import("@/lib/orchestrator/internal")
  // Result READ (wave 91): the emitter no longer answers success on a refused record,
  // so a refusal THROWS here and the caller's fan-out catch reports it with the reason.
  const emitted = await emitEventFromCron({
    brokerage_id: p.brokerage_id ?? row.brokerage_id,
    user_id:      agentUserId ?? undefined,
    event_type:   "video.generated",
    source:       "system",
    // The SAME key poll-did-videos uses, so a hybrid D-ID→Remotion video is
    // fanned out once — off whichever cut finished last, which is the composite.
    dedupe_key:   `video.generated:${row.entity_id}`,
    payload: {
      video_id:              row.entity_id,
      video_type:            p.video_type,
      // No URL is passed: handleVideoGenerated resolves the playable URL from
      // the row through lib/video/playable-video, so it cannot ship a snapshot
      // that the branding/upload steps have since superseded.
      render_id:             row.id,
      listing_id:            p.listing_id,
      contact_id:            p.contact_id,
      marketing_campaign_id: p.marketing_campaign_id,
      agent_user_id:         agentUserId,
    },
  })
  if (!emitted.success) {
    throw new Error(`video.generated not recorded for project ${row.entity_id}: ${emitted.error ?? "no reason given"}`)
  }
}

/** Select a still composition by id + render it to a PNG Buffer. Shared by
 *  the still branch (the composition itself) and the moving branch's
 *  companion-thumbnail pass (the registry thumbnail_composition_id). */
async function renderStillToBuffer(
  bundleLocation: string,
  compositionId:  string,
  props:          Record<string, unknown> | undefined,
  executablePath: string | undefined,
  tag:            string,
): Promise<Buffer> {
  const selected = await selectComposition({
    serveUrl: bundleLocation,
    id:       compositionId,
    inputProps: props ?? {},
  })
  const outPath = path.join(tmpdir(), `composition-${tag}.png`)
  await renderStill({
    composition: selected,
    serveUrl:    bundleLocation,
    output:      outPath,
    inputProps:  props ?? {},
    chromiumOptions: { headless: true, gl: "swangle" },
    ...(executablePath ? { browserExecutable: executablePath } : {}),
  })
  const bytes = await fs.readFile(outPath)
  await fs.unlink(outPath).catch(() => {})
  return bytes
}

async function resolveBrokerageTier(
  svc: ReturnType<typeof createServiceClient>,
  brokerageId: string,
): Promise<CompositionTier> {
  // plan_tier — the column with writers. This read brokerages.subscription_tier,
  // which nothing maintained, so the tier gating a RENDER came from a stale value
  // (m306 dropped it). resolvePlanTier falls to the tightest tier when absent.
  const t = await resolvePlanTier(svc, brokerageId)
  return (VALID_TIERS as string[]).includes(t) ? (t as CompositionTier) : "solo_agent"
}

// TOMBSTONE (§1, lane 78B): the inline @sparticuz/chromium-min resolution that
// lived here (one of three identical copies) moved to
// lib/remotion/chromium-executable.ts:1 — resolveChromiumExecutable() — so the
// pack URL and the serverless test exist once. Same semantics: serverless →
// the pack, elsewhere → undefined (Remotion-managed browser).
async function resolveChromium(): Promise<string | undefined> {
  const { resolveChromiumExecutable } = await import("@/lib/remotion/chromium-executable")
  return resolveChromiumExecutable()
}
