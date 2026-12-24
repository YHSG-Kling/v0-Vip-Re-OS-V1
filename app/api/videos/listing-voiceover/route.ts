/**
 * POST /api/videos/listing-voiceover
 * Cheapest video type: no avatar needed.
 * Generates ElevenLabs TTS voiceover over property images, then queues the
 * PhotoWalkthroughReel Remotion composition (Ken Burns tour + the narration as
 * an <Audio> track) on the SAME render pipeline every other Remotion video in
 * this repo uses — remotion_composition_renders, drained by
 * composition-render-queue. See the 2026-09-07 note below for the wiring.
 *
 * Body: {
 *   video_project_id: string,  // must already carry a listing_id (address source)
 *   script: string,
 *   elevenlabs_voice_id: string,
 *   property_image_urls: string[],  // in display order
 * }
 * Returns: { audio_url, property_image_urls, video_project_id, composition_id, render_id }
 *
 * ── BOTH HALVES BUILT (owner ruling, 2026-09-07) ─────────────────────────────
 * The 2026-08-28/2026-09-01 notes below record why this route was left
 * standing unfinished rather than deleted; that reasoning still holds and nothing
 * here retires it onto commissionVideo. What changed is that BOTH missing halves
 * named in those notes are now built, using exactly the doors W8 found open:
 *
 *   · COMPLETER: this handler now calls lib/remotion/registry's
 *     recordRenderQueued directly — the SAME producer app/api/cron/
 *     director-reel-render's non-avatar branch and the Asset Manager's
 *     start_render action use — with composition_id='PhotoWalkthroughReel' and
 *     input_props={ hook, address, cityState, imageUrls: property_image_urls,
 *     voiceoverUrl: <the ElevenLabs URL>, brand }. Going around commissionVideo
 *     (rather than through it) is exactly what keeps "my photos / my script /
 *     my voice" intact — the composition itself is agnostic to where imageUrls
 *     and voiceoverUrl came from; only commissionVideo's OWN resolver
 *     (resolveDirectorContentProps) is pinned to listing_media + the drafted
 *     hook + the agent's cascade voice. Content-contract-validated (hook/
 *     address/cityState) BEFORE any TTS spend, same as the fair-housing gate
 *     below. status/provider_status move to 'generating'/'queued' — the same
 *     spellings lib/video/video-status.ts and lib/kernel/video.ts:460 use for
 *     "submitted, awaiting the render" elsewhere — never the retired
 *     'audio_ready' mid-phase the reaper used to have to age out.
 *   · CALLER: app/dashboard/videos/create/video-create-client.tsx now offers
 *     "Voiceover slideshow (no avatar)" in the Avatar & Voice step (shown only
 *     when the video's context is a listing) — same two-step shape as the
 *     neighbouring D-ID submission (create the ai_video_projects row, then
 *     POST here), reading listings.photos / primary_photo_url for
 *     property_image_urls and the already-selected ElevenLabs voice id.
 *
 * ── EXIT (a) EVALUATED AND REFUSED (lane W8, 2026-09-01) ─────────────────────
 * The owner's option (a) — retire onto the walkthrough rail — was compared
 * capability by capability against what commissionVideo actually accepts
 * today, and RETIREMENT IS BLOCKED: three of this route's inputs have no door
 * on that rail, so deleting it would delete capability, not duplication (§1.3
 * requires "the functionality already lives elsewhere"; it does not).
 *
 *   · "my photos" — commissionVideo's CommissionOpts carries listingId /
 *     contactId / leadId / campaignId and NO photo input; PhotoWalkthroughReel
 *     sources photos exclusively from listing_media (m221: "Photos are
 *     listing_media (file_url, sort_order asc, media_type=image)"). Arbitrary
 *     caller-supplied property_image_urls — photos not attached to any
 *     listing — cannot ride.
 *   · "my script" — commissionVideo has no script parameter: the only prose it
 *     drafts is the 8-word hook line (generatePersonaCopy + compliance gate),
 *     and PhotoWalkthroughReel's content props are listingReelProps(listing,
 *     hookLine) (lib/video/director-content.ts:466) — no narration-script
 *     input. The compliance-gated agent-script door exists
 *     (app/actions/workflows.ts:savePrivateScript → the fused
 *     gateAndStorePrivateScript), but NOTHING routes a `scripts` row into a
 *     walkthrough render's narration, so a saved private script still cannot
 *     reach this rail.
 *   · "my voice" — commissionVideo has no voice parameter; the render path
 *     resolves the narration voice from the agent → team → brokerage
 *     voice-profile cascade (lib/video/video-identity.ts →
 *     prepareReelVoiceover), i.e. the agent's own configured clone. A
 *     caller-chosen elevenlabs_voice_id cannot ride.
 *
 * Per the owner's 2026-08-28 methodology ruling — a shared outcome is not a
 * shared capability — those are two processes, and deleting this one would be
 * deleting to move a number. The route therefore STAYS, still owed either its
 * missing renderer (option b) or a commissionVideo surface that accepts
 * photos/script/voice (which would reopen option a). What did NOT survive the
 * evaluation is the §5 bypass: a CALLER-SUPPLIED script was synthesized and
 * attached with no fair-housing gate at all, on the one video lane whose text
 * is written by the caller. The POST now runs the SAME pure red-flag gate the
 * private-script door uses (lib/video/script-compliance.ts:
 * detectFairHousingRedFlags — deterministic, synchronous, fails closed on a
 * protected-class/steering hit) BEFORE any TTS spend, and refuses with the
 * findings rather than laundering them into audio.
 */

import { type NextRequest, NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { requireAuth } from "@/lib/kernel/api-auth"
import { isValidUUID } from "@/lib/validations"
import { bestEffort } from "@/lib/db/best-effort"

export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient()
    const auth = await requireAuth(supabase)
    if (!auth.ok) return auth.response

    const body = await request.json()
    const { video_project_id, script, elevenlabs_voice_id, property_image_urls } = body

    if (!video_project_id || !script || !elevenlabs_voice_id || !Array.isArray(property_image_urls)) {
      return NextResponse.json(
        { error: "Missing required fields: video_project_id, script, elevenlabs_voice_id, property_image_urls" },
        { status: 400 }
      )
    }

    if (!isValidUUID(video_project_id)) {
      return NextResponse.json({ error: "Invalid project id" }, { status: 400 })
    }

    // THE NAMED PROJECT MUST BE THE CALLER'S (CLAUDE.md §4).
    //
    // requireAuth resolved a brokerage above and then NOTHING used it: the write
    // below keyed on `.eq("id", video_project_id)` alone, so any signed-in user
    // could name any project id on the platform and overwrite its status,
    // provider_status and provider_metadata with their own audio — and append a
    // video_render_log row against it. The tenant is resolved from the SESSION
    // and compared for EQUALITY here, which is also why RLS is not the backstop:
    // ai_video_projects.brokerage_id is NULLABLE and every policy admits
    // `brokerage_id IS NULL`, so an untenanted row satisfies the predicate for
    // every brokerage. An equality test is the only thing a NULL cannot pass.
    const { data: project, error: projectError } = await supabase
      .from("ai_video_projects")
      .select("id, brokerage_id, listing_id, agent_id, title")
      .eq("id", video_project_id)
      .maybeSingle()
    // supabase-js RESOLVES a refusal (§3): without reading the error, a refused
    // read is byte-identical to "no such project" and would answer 404 for what
    // is really a broken read.
    if (projectError) {
      console.error("[ListingVoiceover] project read refused:", projectError)
      return NextResponse.json({ error: "Failed to verify project" }, { status: 500 })
    }
    if (!project) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 })
    }
    if (project.brokerage_id !== auth.brokerageId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 })
    }

    // ── THE COMPOSITION THE COMPLETER RENDERS ────────────────────────────────
    // PhotoWalkthroughReel already takes exactly the two shapes this route
    // produces — imageUrls (a photo set) and voiceoverUrl (an <Audio> narration
    // over a Ken Burns tour of them) — so there is no second composition to
    // build (§1.2 "the functionality already lives elsewhere" would apply to a
    // NEW one). See remotion/PhotoWalkthroughReel.tsx and its registration in
    // remotion/Root.tsx / m221.
    const COMPOSITION_ID = "PhotoWalkthroughReel" as const

    // ── FAIL CLOSED BEFORE ANY SPEND, NOT JUST BEFORE THE HARD PART ──────────
    // The composition's content contract (lib/remotion/content-contract.ts)
    // requires hook + address + cityState — the SAME "never let a caller's
    // absent fact render as the Studio's sample data" rule §5/§1 already
    // enforce elsewhere in this file for the script. Checked here, before the
    // fair-housing gate and before the TTS call, so a project with no listing
    // (or a listing with no address on file) is refused before either spend
    // happens rather than after — the constraint TTS-then-check would violate.
    if (!project.listing_id) {
      return NextResponse.json(
        { error: "This video project has no listing attached — a walkthrough needs one to render against." },
        { status: 422 },
      )
    }
    const { data: listing, error: listingError } = await supabase
      .from("listings")
      .select("address, city, state")
      .eq("id", project.listing_id)
      .maybeSingle()
    if (listingError) {
      console.error("[ListingVoiceover] listing read refused:", listingError)
      return NextResponse.json({ error: "Failed to verify the listing" }, { status: 500 })
    }
    const listingAddress = typeof listing?.address === "string" ? listing.address.trim() : ""
    const listingCityState = [listing?.city, listing?.state]
      .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
      .join(", ")
    // The project's own title stands in for the short on-screen hook line —
    // this route has no AI hook-writer of its own (that lane is
    // commissionVideo's draftAndGateHook, a different producer for a different
    // rail — see the header). "Take the tour" is an honest generic default,
    // never a fabricated fact about the property.
    const hook = (typeof project.title === "string" && project.title.trim()) || "Take the tour"

    const { missingContentProps, describeMissingContent } = await import("@/lib/remotion/content-contract")
    const draftInputProps: Record<string, unknown> = {
      hook,
      ...(listingAddress ? { address: listingAddress } : {}),
      ...(listingCityState ? { cityState: listingCityState } : {}),
      imageUrls: property_image_urls,
    }
    const missingProps = missingContentProps(COMPOSITION_ID, draftInputProps)
    if (missingProps.length > 0) {
      return NextResponse.json(
        { error: describeMissingContent(COMPOSITION_ID, missingProps), missing_content_props: missingProps },
        { status: 422 },
      )
    }

    // ── §5 GATE ON THE CALLER'S OWN WORDS, BEFORE ANY TTS SPEND ──────────────
    // This is the one video lane whose script is written BY THE CALLER, and it
    // used to synthesize that text ungated. Same hard line as the private-
    // script door (app/actions/workflows.ts:gateAndStorePrivateScript): a
    // deterministic fair-housing red flag — protected-class reference or
    // high-severity steering — REFUSES the request outright; the check is pure
    // and synchronous, so an outage can never make a hit read as clean. A
    // listing voiceover speaks to the seller side (scriptJourneyType's rule).
    const { detectFairHousingRedFlags } = await import("@/lib/video/script-compliance")
    const redFlags = detectFairHousingRedFlags(String(script), "seller")
    if (redFlags.length > 0) {
      return NextResponse.json(
        {
          error: "Script refused — hard fair-housing flag. Nothing was generated.",
          violations: redFlags,
        },
        { status: 422 }
      )
    }

    // Generate ElevenLabs TTS and upload to storage
    const ttsRes = await fetch(`${process.env.NEXT_PUBLIC_APP_URL}/api/elevenlabs/tts`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: request.headers.get("cookie") ?? "" },
      body: JSON.stringify({
        text: script,
        voice_id: elevenlabs_voice_id,
        upload_to_storage: true,
        // Wave 158 (158G): a listing walkthrough is a marketing reel. The TTS route's paid door now gates the caller-named
        // voice id — another agent's or another tenant's clone, or a clone without a live consent for this use, is refused.
        voice_use: "marketing_reels",
      }),
    })

    const ttsData = await ttsRes.json()
    if (ttsData?.errorCode === "voice_consent_refused") {
      return NextResponse.json({ error: ttsData.error ?? "That cloned voice can't be used for this video.", errorCode: "voice_consent_refused" }, { status: 422 })
    }
    if (ttsData?.budgetExceeded === true) {
      return NextResponse.json({ error: ttsData.error ?? "This month's vendor budget is used up — no voiceover was generated.", budgetExceeded: true }, { status: 402 })
    }
    if (!ttsRes.ok || !ttsData.audio_url) {
      return NextResponse.json({ error: "Failed to generate voiceover audio" }, { status: 500 })
    }

    // ── THE COMPLETER: queue the Remotion render, don't leave it to "the client" ──
    // This is the half that was UNRESOLVED (see the header): nothing ever
    // stitched the voiceover + photos into a video, so the row sat at
    // provider_status='audio_ready' until the reaper aged it out
    // (lib/video/video-status.ts:126 / scripts/video-pipeline-reaper-simulator.ts:40).
    // recordRenderQueued is the SAME producer path the Asset Manager's own
    // start_render action uses (lib/agents/asset-manager-actions.ts) — a row in
    // remotion_composition_renders that composition-render-queue drains, and
    // whose completion (entity_type='video_project') flips this project to
    // 'completed' with the branded video_url (render-composition/route.ts
    // runPostRenderCoordination). No second render path invented.
    const { resolveDirectorIdentity } = await import("@/lib/video/director-content")
    const { resolveAgentRecordToUserId } = await import("@/lib/kernel/agent-identity-resolver")
    const agentUserId = project.agent_id
      ? await resolveAgentRecordToUserId(project.agent_id)
      : auth.userId
    const identity = await resolveDirectorIdentity(supabase, auth.brokerageId, agentUserId ?? auth.userId)

    const inputProps: Record<string, unknown> = {
      ...draftInputProps,
      voiceoverUrl: ttsData.audio_url,
      brand: {
        primaryColor: identity.primaryColor,
        accentColor: identity.accentColor,
        showEhoMark: true,
        ...(identity.logoUrl ? { logoUrl: identity.logoUrl } : {}),
        ...(identity.agentName ? { agentName: identity.agentName } : {}),
        ...(identity.agentPhone ? { agentPhone: identity.agentPhone } : {}),
      },
    }

    const { recordRenderQueued } = await import("@/lib/remotion/registry")
    const { stagesVoiceover } = await import("@/lib/remotion/content-contract")
    const queued = await recordRenderQueued({
      brokerageId: auth.brokerageId,
      compositionId: COMPOSITION_ID,
      agentUserId: agentUserId ?? null,
      entityType: "video_project",
      entityId: video_project_id,
      usedDidAvatar: false,
      usedVoiceover: stagesVoiceover(COMPOSITION_ID, inputProps),
      inputProps,
      scopeType: "agent",
      scopeId: agentUserId ?? auth.brokerageId,
      requestedVia: "api",
    })
    if (!queued.ok) {
      console.error("[ListingVoiceover] render enqueue refused:", queued.error)
      await bestEffort(supabase
        .from("ai_video_projects")
        .update({ status: "failed", error_message: (queued.error ?? "render enqueue failed").slice(0, 800) })
        .eq("id", video_project_id)
        .eq("brokerage_id", auth.brokerageId), "failure stamp; the caller receives the 500 below")
      return NextResponse.json({ error: "Failed to queue the slideshow render" }, { status: 500 })
    }

    // Tenant-scoped on the way in as well as gated above, and `.select()`ed so a
    // predicate that matched nothing is distinguishable from a write that
    // landed: an UPDATE matching zero rows resolves with error === null (§3).
    // The render row above is already queued regardless — a failed update here
    // does not orphan it; composition-render-queue's completion handler flips
    // this project row to 'completed' by entity_id whenever it next reads it.
    const { data: updated, error: updateError } = await supabase
      .from("ai_video_projects")
      .update({
        // 'generating' — the ONE canonical in-flight status
        // (lib/video/video-status.ts). The render is genuinely in flight now:
        // it has left this route's hands for the composition-render-queue
        // cron, the SAME point at which app/api/cron/director-reel-render's
        // non-avatar branch also leaves a row at 'generating' after enqueuing.
        status: "generating",
        // provider_status is NOT the canonical vocabulary (free text, the
        // provider's own words) — "queued" is the SAME spelling
        // lib/kernel/video.ts:460 uses for "submitted, awaiting the render/
        // provider", so a reader of this column sees one word for one meaning
        // across both lanes rather than a private third spelling.
        provider_status: "queued",
        provider_metadata: {
          provider: "remotion_slideshow",
          composition_id: COMPOSITION_ID,
          render_id: queued.renderId,
          audio_url: ttsData.audio_url,
          property_image_urls,
        },
        error_message: null,
      })
      .eq("id", video_project_id)
      .eq("brokerage_id", auth.brokerageId)
      .select("id")

    if (updateError) {
      console.error("[ListingVoiceover] project update refused:", updateError)
      return NextResponse.json({ error: "Failed to attach the voiceover" }, { status: 500 })
    }
    if (!updated || updated.length === 0) {
      // The gate passed a moment ago, so zero rows here means the row moved out
      // from under us (or the tenant predicate refused). Reporting success would
      // hand back an audio_url attached to nothing.
      return NextResponse.json({ error: "Failed to attach the voiceover" }, { status: 409 })
    }

    // `cost_usd` IS KNOWN ON THIS LANE, and that is the whole reason it is
    // filled here and nowhere else. The column is read by the render-attempt
    // list (app/actions/link-to-video.ts:583) and had no writer at all, because
    // the D-ID lane deliberately refuses to invent a figure it has no price
    // table for (see app/api/did/generate-video/route.ts:497 — that refusal
    // stands). ElevenLabs is different: lib/vendor-governance/cost-normalizer.ts
    // carries its per-character rate — since lane 92A the ONE voice price
    // (lib/video/realism-profile.ts elevenLabsUsdForChars, was a private $0.30/1K) — and the character
    // count of the script is right here. So this is the repo's own price table
    // applied to a measured quantity, not a per-render guess — the distinction
    // §5 draws when it says a wrong number in a cost ledger is a wrong invoice.
    // A render whose provider has no entry in that table still writes NULL.
    const { normalizeVendorCost, VENDOR_PRICING } = await import("@/lib/vendor-governance/cost-normalizer")
    const voiceCostUsd = VENDOR_PRICING["elevenlabs"]
      ? normalizeVendorCost("elevenlabs", String(script ?? "").length)
      : null

    const { error: renderLogError } = await supabase.from("video_render_log").insert({
      project_id: video_project_id,
      brokerage_id: auth.brokerageId,
      provider: "elevenlabs_slideshow",
      status: "submitted",
      cost_usd: voiceCostUsd,
    })
    // The ledger row is not the product — a refused insert is logged, and the
    // voiceover the caller paid for is still returned rather than discarded.
    if (renderLogError) {
      console.error("[ListingVoiceover] video_render_log insert refused:", renderLogError)
    }

    return NextResponse.json({
      success: true,
      audio_url: ttsData.audio_url,
      property_image_urls,
      video_project_id,
      composition_id: COMPOSITION_ID,
      render_id: queued.renderId,
    })
  } catch (error: any) {
    console.error("[ListingVoiceover] error:", error)
    return NextResponse.json({ error: error.message ?? "Internal server error" }, { status: 500 })
  }
}
