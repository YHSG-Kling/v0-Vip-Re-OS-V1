/**
 * app/api/internal/remotion/render-just-listed/route.ts
 *
 * The Remotion + ElevenLabs + (optional) D-ID hybrid render endpoint.
 *
 * Called by the Wave 14 cron when a listing_promo_videos row is in
 * 'remotion_pending'. End-to-end orchestration:
 *
 *   1. Load the row + listing + agent_voice_profiles + listing_media images.
 *   2. REUSE the narration the reactor already drafted, gated and persisted on
 *      the staged ai_video_projects row (one model draft per promo, §5) —
 *      re-fitted to the composition budget and RE-GATED here so the compliance
 *      verdict is about the exact text spoken. Fallback only (no staged row,
 *      or it no longer clears): draft fresh via the AI Gateway (banned:
 *      invented facts, protected-class refs, rate/valuation guarantees).
 *   3. Pre-flight evaluateOutbound (broadcast shape — Brand voice + Fair
 *      Housing state-specific + Them-First). Re-prompt once on violation
 *      (fallback-draft path; the reuse path gates the staged text directly).
 *   4. ElevenLabs TTS — synthesize the narration in the agent's cloned voice;
 *      upload mp3 to Supabase Storage (listing-media bucket).
 *   5. Remotion bundle + renderMedia — produces a 25s 1080×1920 MP4 with
 *      brokerage brand + property images + the voiceover audio track.
 *      Upload to Supabase Storage as the canonical artifact.
 *   6. UPDATE the staged ai_video_projects row (or insert one when none was
 *      staged) with video_url + compliance_status='passed'.
 *   7. HYBRID OPTION: submit two short D-ID renders (intro hook "Hi I'm Jane
 *      — just listed at 123 Main" + outro CTA "DM me to tour") via the same
 *      dispatchVideo egress. The poll-did-videos cron picks them up. The
 *      Wave 14 listing-promo-hybrid-composite cron stitches them onto the
 *      Remotion middle once both lands (via concatIntroOutro / ffmpeg —
 *      lib/video/composite-attribution.ts, already shipped).
 *   8. Update listing_promo_videos: status='rendering', video_project_id set,
 *      and persist the hybrid talk_ids so the composite cron knows which
 *      D-ID jobs to wait on.
 *
 * Auth: same CRON_SECRET pattern — this is an internal endpoint invoked by
 * the listing-promo-render cron, never by a user.
 *
 * Chromium: requires @sparticuz/chromium-min on Vercel. vercel.json
 * includes the binary via functions.includeFiles. maxDuration=300s gives
 * us headroom for the 60-90s Remotion render + ElevenLabs round-trip.
 */
import "server-only"
import { NextResponse, type NextRequest } from "next/server"
// Was `import { put } from "@vercel/blob"`. Survivor:
// lib/remotion/media-host.ts#hostRenderedMedia — Supabase `video-assets`, which
// this route was already using for its thumbnail pass.
import { hostRenderedMedia } from "@/lib/remotion/media-host"
import { createServiceClient } from "@/lib/supabase/service"
import { verifyCronAuth } from "@/lib/cron-auth"
// TOMBSTONE (lane 76D): `synthesizeSpeech` / `synthesizeSpeechWithTimestamps`
// were imported here for renderVoiceover's private synthesis path. Survivor:
// lib/video/reel-voiceover.ts prepareReelVoiceover (v3 model via the ONE
// selector, budget-gated, cached, alignment-returning). Only the type stays.
import type { CharacterAlignment } from "@/lib/voice/elevenlabs-tts"
import { buildCaptionPlan } from "@/lib/video/caption-plan"
import { evaluateTenantOutbound } from "@/lib/kernel/tenant-config-reads"
import { runWithComplianceRedraft } from "@/lib/kernel/compliance-redraft"
import { dispatchVideo } from "@/lib/providers/dispatch"
import { KernelEvent } from "@/lib/kernel/events"
import { emitKernelEvent } from "@/lib/kernel/emit"
import { generateTextRouted } from "@/lib/ai/models"
import { getBundle } from "@/lib/remotion/bundle-cache"
import { selectComposition, renderMedia } from "@remotion/renderer"
import { mintVideoQr, type VideoQrKind } from "@/lib/video/video-qr"
// THE SHARED SPOKEN-SCRIPT STANDARDS (lane 76D) — this route's own draft
// prompt (the fallback writer when the reactor's pre-cleared script is absent
// or fails the render-time gate) carried neither the SCRIPT_QUALITY_CHARTER
// nor the SPOKEN_REALISM_DIRECTIVE, and nothing scanned its output for AI
// tells. Same ONE composer + ONE scanner every other narration writer uses.
import { scanForAiTells, withSpokenScriptStandards } from "@/lib/video/realism-profile"
import {
  compositionForPromoEvent,
  buildPromoProps,
  daysOnMarketAtSale,
  promoNarrationBudget,
  promoEventLabel,
} from "@/lib/video/promo-composition"
import { FAIR_HOUSING_WRITING_FLOOR } from "@/lib/contact-promotion/welcome-situation"
import { spokenSecondsProps } from "@/lib/video/duration-model"
import { stageBodyVisualPlan } from "@/lib/video/body-visual-model"
import { directorBrollDecision } from "@/lib/video/video-director"
import {
  narrationLengthDirective,
  listingShotLines,
  narrationMaxTokens,
  narrationOverrunRedraftDirective,
  fitNarrationToBudget,
  fitNarrationWithOneRedraft,
  type NarrationBudgetOutcome,
} from "@/lib/video/script-structure"
import { missingContentProps, describeMissingContent, stagesVoiceover } from "@/lib/remotion/content-contract"
import { seoHintFromNarration } from "@/lib/geo/video-landing"
import { usdOrEmpty } from "@/lib/format/money"
import path from "node:path"
import fs from "node:fs/promises"
import { tmpdir } from "node:os"
import { DELIVERY_RENDER_OPTIONS } from "@/lib/video/stitch-graph" // wave 159 (159P): the delivery spec's survivor, beside the stitch's own conform/encode
import { sentinelWrite } from "@/lib/kernel/write-sentinel"

export const dynamic = "force-dynamic"
export const maxDuration = 300
export const runtime = "nodejs"

// TOMBSTONE (lane 86G): the local `unauthorized()` 401 helper had one caller, the
// fail-OPEN `if (process.env.CRON_SECRET && …)` gate in POST. Survivor:
// lib/cron-auth.ts verifyCronAuth (500 when unset, 401 when missing/wrong).

interface ReqBody {
  listing_promo_video_id: string
  /** When true, also submit D-ID intro hook + outro CTA renders. The
   *  composite cron stitches them onto the Remotion middle once both land.
   *  Default true — the user-greenlit Wave 14 ships the hybrid by default. */
  hybrid?: boolean
}

interface PromoRow {
  id:             string
  brokerage_id:   string
  listing_id:     string
  agent_id:       string
  event_type:     string
  status:         string
}

interface ListingFacts {
  id:            string
  brokerage_id:  string
  address:       string
  city_state:    string
  price:         string
  bedrooms:      string
  bathrooms:     string
  sqft:          string
  property_type: string
  images:        string[]
  photoFocus?:   Record<string, { x: number; y: number }>
  photoLabels?:  Record<string, string>
  photoDetails?: Record<string, string>
  mlsNumber?:    string | null
  /** The demo tenant (brokerages.is_demo): its render is labelled on every frame and can never be published. */
  demo?:         boolean
  /** USD-formatted sold price (listings.sold_price) — "" when not sold/known.
   *  Drives the JustSoldReelSquare price strip for just_sold promos. */
  soldPrice:     string
  /** Days on market (created_at → sold_date) — null when not computable. */
  daysOnMarket:  number | null
  /** Open-house headline date — "" when the render path has no schedule.
   *  The render path loads no open-house event, so this stays "" today and
   *  open_house promos fall back to the legacy reel (honest, no broken render). */
  openHouseDate: string
  /** Open-house time window — "" when unknown (see openHouseDate). */
  openHouseTime: string
}

interface BrandContext {
  primaryColor: string
  accentColor:  string
  logoUrl?:     string
  agentName?:   string
  agentPhone?:  string
  agentPhotoUrl?: string
  showEhoMark:  boolean
  /** Brokerage trade name — the square event compositions' disclosure line. */
  brokerageName?: string; fontFamily?: string | null
}

export async function POST(req: NextRequest) {
  // Fail closed (lane 86G): this read `if (process.env.CRON_SECRET && … !== …)`,
  // which SKIPPED the check when the secret was unset. Callers send Bearer.
  const denied = verifyCronAuth(req)
  if (denied) return denied

  let body: ReqBody
  try { body = (await req.json()) as ReqBody } catch { return NextResponse.json({ error: "bad json" }, { status: 400 }) }
  if (!body.listing_promo_video_id) return NextResponse.json({ error: "listing_promo_video_id required" }, { status: 400 })
  const hybrid = body.hybrid ?? true

  const svc = createServiceClient()

  // 1. Load the row + claim it (idempotency — flip remotion_pending → rendering
  //    in a single update so a concurrent invocation can't double-render).
  const claim = await svc.from("listing_promo_videos")
    .update({ status: "rendering" })
    .eq("id", body.listing_promo_video_id)
    .eq("status", "remotion_pending")
    .select("id, brokerage_id, listing_id, agent_id, event_type, status")
    .maybeSingle()
  // A REFUSED CLAIM IS NOT AN EMPTY QUEUE (CLAUDE.md §3). supabase-js RESOLVES
  // a refusal, so a PGRST204 / transient 5xx / multi-row maybeSingle comes back
  // as data null + error set — indistinguishable from "this promo is not in
  // remotion_pending". Reported as `skipped` at HTTP 200 it left the ledger row
  // at remotion_pending, and the listing-promo-render cron re-picked the same
  // row every tick with nothing ever rendering, failing or surfacing. Not marked
  // failed: the claim never landed, so this request never owned the row.
  if (claim.error) {
    console.error(`[render-just-listed] claim REFUSED for promo ${body.listing_promo_video_id}: ${claim.error.message}`)
    return NextResponse.json({
      ok: false, listing_promo_video_id: body.listing_promo_video_id,
      error: `claim_refused: ${claim.error.message}`,
    }, { status: 500 })
  }
  const promo = claim.data as PromoRow | null
  if (!promo) {
    return NextResponse.json({ skipped: "row not in remotion_pending or not found" }, { status: 200 })
  }

  // promo.agent_id is agents-class since m366. The voice-profile lookup wants
  // exactly that; the brand card (users.first_name/phone), the compliance actor,
  // the QR mint and the render registry's agent_user_id all want the OWNER'S
  // USERS id. Resolve once. Null means the agents row is gone — the reel is
  // failed rather than rendered under the wrong identity.
  const { resolveUserIdForAgentRecord } = await import("@/lib/kernel/agent-identity")
  const promoAgentUserId = await resolveUserIdForAgentRecord(svc, promo.agent_id)
  if (!promoAgentUserId) {
    await svc.from("listing_promo_videos")
      .update({ status: "failed", error_message: `no users row behind agents.id=${promo.agent_id}` })
      .eq("id", promo.id)
    return NextResponse.json({ skipped: "promo agent has no users row — cannot attribute the reel" }, { status: 200 })
  }

  // THE STAGED PROJECT ROW, written by the reactor at script time
  // (lib/video/listing-promo-reactor.ts step 4c) with the gated, budget-fitted
  // narration on script_content. Found via video_metadata.promo_ledger_id —
  // the ledger carries no script column live. Absent → older row or a refused
  // staging insert → the draft fallback below runs (pre-fix behavior).
  let stagedProject: { id: string; script_content: string | null; video_metadata?: Record<string, unknown> | null } | null = null
  {
    const { data: stagedRows } = await svc.from("ai_video_projects")
      .select("id, script_content, video_metadata")
      .contains("video_metadata", { promo_ledger_id: promo.id, narration_precleared: true })
      .order("created_at", { ascending: false })
      .limit(1)
    stagedProject = (stagedRows?.[0] as { id: string; script_content: string | null; video_metadata?: Record<string, unknown> | null } | undefined) ?? null
  }

  // NO RENDER WITHOUT AN APPROVED SCRIPT (wave 160, pilot B): the release records who approved; without it the row goes back.
  const scriptApproval = stagedProject?.video_metadata?.script_approval as { by?: string } | undefined
  if (!scriptApproval?.by) {
    // A row staged before this rule is put on the approvals queue; one with no stored script cannot be approved and fails.
    if (stagedProject) {
      await sentinelWrite(svc, svc.from("ai_video_projects")
        .update({ status: "script_ready", approval_status: "pending_review", video_metadata: { ...(stagedProject.video_metadata ?? {}), shot_plan: { held: "script not approved" } } })
        .eq("id", stagedProject.id), { table: "ai_video_projects", flow: "listing_promo_fail", reason: "puts the stored script on the approvals queue; the refusal is returned to the caller" })
    }
    const back = await svc.from("listing_promo_videos").update(stagedProject ? { status: "queued" } : { status: "failed", error_message: "no stored script to approve" }).eq("id", promo.id).eq("status", "rendering")
    return NextResponse.json({ ok: false, error: back.error ? `script not approved; the row could not be returned: ${back.error.message}` : "script not approved" }, { status: 409 })
  }

  try {
    // 2. Gather facts + brand context.
    const { isDemoTenant } = await import("@/lib/platform/demo-tenant")
    const demo = await isDemoTenant(svc, promo.brokerage_id)
    const facts = await loadListingFacts(svc, promo.listing_id, demo)
    const brand = await loadBrandContext(svc, promo.brokerage_id, promoAgentUserId)
    // Held before anything is drafted, voiced or rendered; the promo stays queued and the loop says who can release it.
    if (!brand.logoUrl) {
      const { LOGO_HOLD } = await import("@/lib/video/reel-brand")
      const held = await svc.from("listing_promo_videos").update({ status: "queued", error_message: LOGO_HOLD }).eq("id", promo.id).eq("status", "rendering").select("id")
      if (held.error || !held.data?.length) console.error(`[render-just-listed] the logo hold was not written for ${promo.id}: ${held.error?.message ?? "no row"}`)
      return NextResponse.json({ ok: false, held: true, error: LOGO_HOLD }, { status: 200 })
    }

    // 3. REUSE the reactor's gated script (one draft per promo, §5); draft
    //    fresh only when no staged script exists or it no longer clears the
    //    render-time gate.
    const { script, reused: scriptReused, budgetNotes, budgetOutcome } = await draftAndClearScript({
      svc,
      brokerageId: promo.brokerage_id,
      agentUserId: promoAgentUserId,
      facts,
      eventType:   promo.event_type,
      stagedScript: stagedProject?.script_content ?? null,
    })

    // 4. ElevenLabs voiceover → Supabase storage URL. The timestamped path also
    //    returns per-character alignment (when available) so captions are
    //    word-accurate; null alignment → the caption plan even-distributes.
    // A person's own recording of THIS script (the approved one) is spoken instead of a synthesis.
    const { loadSuppliedNarration, wordsSayScript } = await import("@/lib/video/reel-voiceover")
    const supplied = await loadSuppliedNarration(svc, promo.brokerage_id, promo.id)
    if (supplied && !wordsSayScript([{ text: supplied.script, start: 0, end: 0 }], script)) throw new Error("the supplied narration reads a different script from the approved one: no video is rendered")
    const { url: voiceoverUrl, alignment: voiceoverAlignment, durationSeconds: voiceoverDurationSeconds } = supplied ?? await renderVoiceover({
      svc,
      brokerageId:   promo.brokerage_id,
      // agent_voice_profiles.agent_id is agents-class — the same class the promo
      // row now carries, so the clone is asked for under the key it is filed by.
      agentRecordId: promo.agent_id,
      promoId:       promo.id,
      script,
    })

    // 4b. Mint (or reuse) the tracked outro QR for this listing × event.
    //     Never throws — a null mint means the reel renders without a QR.
    //     just_listed/just_sold → listing_detail; open_house → book_meeting.
    const qr = await mintVideoQr({
      brokerageId: promo.brokerage_id,
      agentUserId: promoAgentUserId,
      kind:        videoQrKindForEvent(promo.event_type),
      listingId:   promo.listing_id,
    }, svc)

    // 5. Remotion render → Supabase storage URL. The render path routes the
    //    composition choice through compositionForPromoEvent + buildPromoProps
    //    (the DRIFT FIX) and reports back which composition actually rendered.
    const reel = await renderRemotionReel({
      promoId: promo.id,
      brokerageId: promo.brokerage_id,
      agentUserId: promoAgentUserId,
      // agents.id — the b-roll stock cascade scopes an agent by it (never users.id).
      agentRecordId: promo.agent_id,
      facts,
      brand,
      voiceoverUrl,
      eventType: promo.event_type,
      qrCodeDataUrl: qr?.qrCodeDataUrl ?? null,
      qrCaption:     qrCaptionForEvent(promo.event_type),
      script,
      voiceoverAlignment,
      voiceoverDurationSeconds,
      // The hybrid's ONE music bed is mixed after the D-ID stitch, so it runs
      // under both joins (lane 86B; listing-promo-hybrid-composite finishHybridSound).
      musicAfterStitch: hybrid,
    })
    const reelUrl = reel.url

    // 6. Land the render on the promo's ai_video_projects row. When the reactor
    //    staged one (script persistence, step 4c), UPDATE it — one project row
    //    per promo, whose script_content is exactly what the voiceover spoke.
    //    Only when no staged row exists is a fresh row inserted (older ledger
    //    rows, or a refused staging insert).
    const projectFields = {
      title:           `${promoEventLabel(promo.event_type)} — ${facts.address}`,
      script_content:  script,
      video_type:      "listing_promo",
      // The script was approved; the finished cut is a second decision.
      approval_status: "pending_review",
      status:          hybrid ? "generating" : "completed",
      usage_intent:    "public_marketing",
      audience_type:   "customer_facing",
      duration_seconds: reel.durationSeconds,
      video_url:       reelUrl,
      compliance_status: "passed",
      compliance_evaluated_at: new Date().toISOString(),
      video_metadata: {
        promo_event_type: promo.event_type,
        script_approval:  scriptApproval,
        rendered_at:      new Date().toISOString(),
        promo_ledger_id:  promo.id,
        listing_id:       promo.listing_id,
        voiceover_url:    voiceoverUrl,
        remotion_only:    !hybrid,
        composition_id:   reel.compositionId,
        composition_fell_back: reel.fellBack,
        composition_fallback_reason: reel.fallbackReason,
        // ONE DRAFT PER PROMO (§5) — true when the reactor's gated script was
        // spoken verbatim (zero render-time model calls); false when the
        // fallback re-draft ran.
        narration_reused: scriptReused,
        // SOUND-OFF CAPTIONS — the per-character alignment the captions were
        // built from (null when the timestamped TTS path was unavailable and the
        // even-distribution estimate was used). Stored on the EXISTING ledger
        // JSON so re-renders / audits can rebuild word-accurate captions; honest
        // about whether timing is real ("alignment") or estimated.
        caption_timing_source: voiceoverAlignment ? "alignment" : "even",
        voiceover_alignment:   voiceoverAlignment,
        // THE OVERRUN, ON THE LEDGER (§1). `stillOverBudget` used to reach a
        // console.warn and stop there, so a narration the composition cut
        // mid-word looked identical to one that fit. The outcome and every note
        // are stored beside the script they describe: "fit" | "trimmed" |
        // "redrafted" | "deterministic" | "reused".
        narration_budget_outcome: budgetOutcome,
        narration_budget_notes:   budgetNotes,
      },
    }
    let projectId: string
    if (stagedProject) {
      const { error: updErr } = await svc.from("ai_video_projects")
        .update(projectFields)
        .eq("id", stagedProject.id)
      if (updErr) throw new Error(`staged project update refused: ${updErr.message}`)
      projectId = stagedProject.id
    } else {
      const { data: project, error: insErr } = await svc.from("ai_video_projects").insert({
        brokerage_id: promo.brokerage_id,
        agent_id:     promo.agent_id,
        listing_id:   promo.listing_id,
        ...projectFields,
      }).select("id").single()
      if (insErr || !project) throw new Error(`project insert refused: ${insErr?.message ?? "no row returned"}`)
      projectId = project.id
    }

    const { error: promoLinkErr } = await svc.from("listing_promo_videos").update({
      video_project_id: projectId,
    }).eq("id", promo.id)
    if (promoLinkErr) throw new Error(`listing_promo_videos link refused: ${promoLinkErr.message}`)

    // Audit row + reactor (was a bare insert nobody downstream heard).
    await emitKernelEvent({
      brokerageId: promo.brokerage_id,
      actorUserId: promoAgentUserId,  // FK users(id) — the resolved owner
      event:       hybrid ? KernelEvent.VIDEO_GENERATION_REQUESTED : KernelEvent.VIDEO_GENERATION_COMPLETED,
      listingId:   promo.listing_id ?? undefined,
      metadata: {
        ai_video_project_id: projectId,
        promo_ledger_id:     promo.id,
        listing_id:          promo.listing_id,
        hybrid,
      },
      entityId:   projectId,
      entityType: "ai_video_project",
      source:     "system",
    })

    // 7. HYBRID — submit D-ID intro + outro renders to the same egress. The
    //    poll-did-videos cron lands them in our storage; the hybrid composite
    //    cron stitches them around the Remotion middle.
    if (hybrid && !demo) {
      const introResult = await dispatchVideo({
        brokerageId:    promo.brokerage_id,
        userId:         promoAgentUserId,
        templateId:     buildHybridHookScript("intro", facts, brand.agentName ?? ""),
        recipientEmail: "system@internal",
        systemSource:   `listing_promo_hybrid.intro`,
        metadata: { ai_video_project_id: projectId, hook_position: "intro" },
      })
      const outroResult = await dispatchVideo({
        brokerageId:    promo.brokerage_id,
        userId:         promoAgentUserId,
        templateId:     buildHybridHookScript("outro", facts, brand.agentName ?? ""),
        recipientEmail: "system@internal",
        systemSource:   `listing_promo_hybrid.outro`,
        metadata: { ai_video_project_id: projectId, hook_position: "outro" },
      })
      await sentinelWrite(svc, svc.from("ai_video_projects").update({
        video_metadata: {
          promo_event_type: promo.event_type,
          promo_ledger_id:  promo.id,
          script_approval:  scriptApproval,
          rendered_at:      new Date().toISOString(),
          listing_id:       promo.listing_id,
          voiceover_url:    voiceoverUrl,
          remotion_only:    false,
          narration_reused: scriptReused,
          narration_budget_outcome: budgetOutcome,
          narration_budget_notes:   budgetNotes,
          hybrid_intro_job_id: introResult.messageId ?? null,
          hybrid_outro_job_id: outroResult.messageId ?? null,
          hybrid_pending:      true,
          // The composite cron mixes the bed over the stitched film (lane 86B).
          hybrid_music_deferred: true,
        },
      }).eq("id", projectId), { table: "ai_video_projects", flow: "just_listed_hybrid_metadata", reason: "hybrid bookkeeping on the staged project; the promo ledger carries the render state" })
    }

    return NextResponse.json({
      ok:              true,
      promo_id:        promo.id,
      ai_video_project_id: projectId,
      remotion_url:    reelUrl,
      voiceover_url:   voiceoverUrl,
      hybrid_pending:  hybrid,
    })
  } catch (err) {
    const msg = (err as Error).message
    await sentinelWrite(svc, svc.from("listing_promo_videos").update({
      status:        "failed",
      error_message: msg.slice(0, 800),
    }).eq("id", promo.id), { table: "listing_promo_videos", flow: "just_listed_render_fail", reason: "failure stamp in the catch; the error is returned to the caller" })
    // BOTH ledgers. The staged project row (script persistence) would otherwise
    // sit at 'queued' claiming to be in flight while the promo ledger says
    // failed — two tables disagreeing about the same render.
    if (stagedProject) {
      await sentinelWrite(svc, svc.from("ai_video_projects").update({
        status:        "failed",
        error_message: `Render failed: ${msg}`.slice(0, 800),
      }).eq("id", stagedProject.id), { table: "ai_video_projects", flow: "just_listed_render_fail", reason: "failure stamp in the catch; the error is returned to the caller" })
    }
    return NextResponse.json({ ok: false, error: msg }, { status: 500 })
  }
}

// ─── Helpers ────────────────────────────────────────────────────────────────

async function framedPhotos(listingPhotos: unknown, media: Array<{ file_url: string; photo_source?: string | null }>, demo = false): Promise<{ images: string[]; photoFocus: Record<string, { x: number; y: number }>; photoLabels: Record<string, string>; photoDetails: Record<string, string> }> {
  const { listingPhotoFrames } = await import("@/lib/video/reel-brand")
  const f = listingPhotoFrames(listingPhotos, media.map((m) => m.file_url).filter(Boolean), { demo, mediaSources: media.map((m) => m.photo_source ?? null) })
  if (f.note) console.warn(`[render-just-listed] ${f.note}`)
  return { images: f.imageUrls, photoFocus: f.photoFocus, photoLabels: f.photoLabels, photoDetails: f.photoDetails }
}

async function loadListingFacts(svc: ReturnType<typeof createServiceClient>, listingId: string, demo = false): Promise<ListingFacts> {
  const { data: l } = await svc.from("listings")
    .select("id, brokerage_id, address, city, state, list_price, bedrooms, bathrooms, sqft, property_type, sold_price, sold_date, created_at, photos, mls_number")
    .eq("id", listingId)
    .maybeSingle()
  if (!l) throw new Error("listing not found")
  const lr = l as { photos?: unknown; id: string; brokerage_id: string; address: string | null; city: string | null; state: string | null; list_price: number | null; bedrooms: number | null; bathrooms: number | null; sqft: number | null; property_type: string | null; sold_price: number | null; sold_date: string | null; created_at: string | null }
  const { data: media } = await svc.from("listing_media")
    .select("file_url, sort_order, is_primary, media_type, photo_source")
    .eq("listing_id", listingId)
    .eq("media_type", "photo")  // listing_media says 'photo'; 'image' matched nothing, so the just-listed video had no stills
    .order("sort_order", { ascending: true })
    .limit(12)
  // TOMBSTONE (§1.1, 2026-09-08): local `usd` lived here; survivor lib/format/money.ts:usdOrEmpty
  const usd = usdOrEmpty
  return {
    id:            lr.id,
    brokerage_id:  lr.brokerage_id,
    address:       lr.address ?? "",
    city_state:    [lr.city, lr.state].filter(Boolean).join(", "),
    price:         usd(lr.list_price),
    bedrooms:      lr.bedrooms != null ? String(lr.bedrooms) : "",
    bathrooms:     lr.bathrooms != null ? String(lr.bathrooms) : "",
    sqft:          lr.sqft != null ? lr.sqft.toLocaleString("en-US") : "",
    property_type: lr.property_type ?? "",
    ...await framedPhotos(lr.photos, (media ?? []) as Array<{ file_url: string; photo_source?: string | null }>, demo),
    demo,
    mlsNumber:     (l as { mls_number?: string | null }).mls_number ?? null,
    soldPrice:     usd(lr.sold_price),
    daysOnMarket:  daysOnMarketAtSale(lr.created_at, lr.sold_date),
    // The render path has no open-house schedule source (eventContext is not
    // threaded here), so these stay empty and open_house promos fall back to
    // the legacy reel — honest, never a broken event headline.
    openHouseDate: "",
    openHouseTime: "",
  }
}

async function loadBrandContext(svc: ReturnType<typeof createServiceClient>, brokerageId: string, agentUserId: string): Promise<BrandContext> {
  // THE ONE BRAND CASCADE (lane 76D, §1/§6). This used to be a private
  // `brokerages.select("name, logo_url, brand_primary_color:primary_color")`
  // read — brokerage tier only (no team logo/colors, no onboarding-wizard
  // global_settings fold), and it typed `brand_accent_color` without ever
  // SELECTING it, so every promo reel's accent was the "#F59E0B" default no
  // matter what the tenant configured. Survivor: lib/video/reel-brand.ts
  // resolveReelBrand → lib/branding/resolve-brand-context.ts.
  const { resolveReelBrand } = await import("@/lib/video/reel-brand")
  const reelBrand = await resolveReelBrand(svc, brokerageId, { agentUserId })
  const { data: u } = await svc.from("users")
    .select("first_name, last_name, phone")
    .eq("id", agentUserId)
    .maybeSingle()
  const ur = u as { first_name: string | null; last_name: string | null; phone: string | null } | null
  const { data: face } = await svc.from("agents").select("photo_url, profile_image_url").eq("user_id", agentUserId).maybeSingle()
  return {
    agentPhotoUrl: (face?.photo_url ?? face?.profile_image_url ?? undefined) as string | undefined,
    primaryColor: reelBrand.primaryColor,
    accentColor:  reelBrand.accentColor,
    logoUrl:      reelBrand.logoUrl ?? undefined,
    agentName:    [ur?.first_name, ur?.last_name].filter(Boolean).join(" ") || undefined,
    agentPhone:   ur?.phone ?? undefined,
    showEhoMark:  reelBrand.showEhoMark,
    fontFamily:   reelBrand.fontFamily,
    brokerageName: reelBrand.brokerageName,
    licenseLine:  reelBrand.licenseLine ?? undefined,
  }
}

async function draftAndClearScript(args: {
  svc: ReturnType<typeof createServiceClient>
  brokerageId: string
  agentUserId: string
  facts: ListingFacts
  eventType: string
  /** The reactor's persisted, gated, budget-fitted script (staged
   *  ai_video_projects.script_content). When it clears the render-time gate it
   *  is REUSED verbatim — one model draft per promo (§5). Null/empty → draft. */
  stagedScript?: string | null
}): Promise<{
  script: string
  reused: boolean
  /**
   * Every budget note, quoted so the LEDGER carries it (§1 — the reader half).
   * `stillOverBudget` used to reach a console.warn and nothing else; the
   * truncated track shipped and the event existed only in a log line.
   */
  budgetNotes: string[]
  budgetOutcome: NarrationBudgetOutcome["outcome"] | "reused"
}> {
  // THE CAP, DERIVED FROM THE COMPOSITION THIS EVENT WILL RENDER ON.
  // renderRemotionReel routes the event through compositionForPromoEvent and
  // buildPromoProps, which hand the mp3 to input_props.voiceoverUrl — an <Audio>
  // INSIDE the composition, against a FIXED durationInFrames. The m313 tpad
  // rescues only the other key (input_props.voiceover_url), which this path
  // never writes, so an overrun here is simply CUT. The prompt used to ask for
  // "60-80 words" ≈ 24-32 spoken seconds for EVERY event, against compositions
  // running 25s (JustListedReel) and 12s (the three square event cuts) — so the
  // square cuts lost more than half of every script, silently.
  const budget = promoNarrationBudget(args.eventType)

  // ── REUSE BEFORE RE-DRAFT (§5). The reactor already bought and gated this
  // script. Re-fit it to the budget (the geometry may have moved between
  // staging and render) and RE-GATE the exact text that will be spoken —
  // evaluateOutbound is rule-based, so the reuse path makes ZERO model calls
  // where the re-draft booked one ai_tool_usage row per promo. A staged script
  // that no longer clears the gate (brand rules changed since staging) falls
  // through to a fresh draft rather than being spoken anyway — the gate runs
  // on what is SPOKEN, never on a stale clearance.
  const budgetNotes: string[] = []
  const preset = (args.stagedScript ?? "").trim()
  if (preset) {
    const fit = fitNarrationToBudget(preset, budget)
    if (fit.note) {
      const note = `[render-just-listed] ${args.eventType} staged script — ${fit.note}`
      console.warn(note)
      budgetNotes.push(note)
    }
    // AND THE OVERRUN IS NOW READ (§1). A staged script whose FIRST SENTENCE
    // alone overruns cannot be trimmed to fit, so reusing it means baking a
    // track the composition cuts mid-word. It falls through to a fresh draft
    // (which re-drafts once and then speaks authored copy) rather than being
    // spoken anyway — the same ruling the gate failure below already makes.
    if (fit.script && !fit.stillOverBudget) {
      const r = await evaluateTenantOutbound({
        actorContext: { brokerageId: args.brokerageId, userId: args.agentUserId, role: "system" },
        journeyType:  "seller",
        persona:      "other",
        messageType:  "social",
        content:      fit.script,
      })
      if (r.allowed) return { script: fit.script, reused: true, budgetNotes, budgetOutcome: "reused" }
      console.warn(
        `[render-just-listed] ${args.eventType} staged script failed the render-time gate ` +
        `(${r.violations.join("; ")}) — drafting fresh (second billed call)`,
      )
    }
  }

  let budgetOutcome: NarrationBudgetOutcome["outcome"] = "fit"
  const draft = async (violations: string[]) => {
    const violationLine = violations.length > 0
      ? `\n\nYour previous draft failed compliance. Resolve these violations:\n- ${violations.join("\n- ")}\n`
      : ""
    const basePrompt = withSpokenScriptStandards(`Write a voiceover script for a real-estate ${eventLabel(args.eventType)} reel.
Use ONLY these facts — do not invent:
- Address: ${args.facts.address || "(omitted)"}
- Location: ${args.facts.city_state || "(omitted)"}
- Price: ${args.facts.price || "(omitted)"}
- Bedrooms: ${args.facts.bedrooms || "(omitted)"}
- Bathrooms: ${args.facts.bathrooms || "(omitted)"}
- Sq ft: ${args.facts.sqft || "(omitted)"}
- Property type: ${args.facts.property_type || "(omitted)"}

Style: first-person, energetic but professional. Lead with the hook (the strongest fact, never a greeting), hit the strongest 1-2 facts, speak to the viewer as "you", close with "Book your private tour." — that ONE soft ask is the whole close: no urgency ("act now", "won't last"), no pitch, no guarantees.
Banned: protected-class refs (race, religion, family status, national origin, gender, sexual orientation, disability, source of income); phrases like "perfect for families" or "ideal starter home"; rate/valuation/appreciation guarantees; exclamation marks.
${narrationLengthDirective(budget)}
${FAIR_HOUSING_WRITING_FLOOR.join("\n")}
${tourLabels(args.facts).length ? `Photos after the cover, in order: ${tourShots(args.facts).map((s) => (s.detail ? `${s.label} (${s.detail})` : s.label)).join("; ")}. Write one short sentence for each, saying "the <name>". Name no other room or feature.` : ""}
Return ONLY the script text the avatar will speak — no scene directions.`) + violationLine
    // ── THE OVERRUN IS READ, NOT WARNED ABOUT (§1) ─────────────────────────
    // VERIFY, don't trust — a word ceiling in a prompt is a request, not a
    // guarantee, and fitNarrationToBudget is the enforcement. What NOTHING did
    // was read `stillOverBudget`: the trim could not get under budget because
    // the FIRST SENTENCE alone is longer than the composition, so its own output
    // is what gets cut mid-word. This lane writes input_props.voiceoverUrl (the
    // camel key), which the m313 tpad does NOT pad, so that cut is real and
    // reaches the public post. One re-draft against the same budget, then the
    // AUTHORED script; the policy is shared with the other two camel-key
    // producers (lib/video/script-structure.ts fitNarrationWithOneRedraft) so
    // three copies of it cannot drift.
    //
    // It nests INSIDE the compliance draft deliberately: whatever comes out —
    // re-draft or authored fallback — is still handed to the gate below, so the
    // length fix can never route text around the compliance loop.
    const drafted = await fitNarrationWithOneRedraft({
      budget,
      label: `[render-just-listed] ${args.eventType}`,
      deterministic: () => deterministicPromoNarration(args.facts, args.eventType),
      draft: async ({ previous }) => {
        const { text } = await generateTextRouted({
          brokerageId: args.brokerageId,
          userId: args.agentUserId,
          feature:     "listing_promo_voiceover_script",
          prompt:      previous ? `${basePrompt}\n${narrationOverrunRedraftDirective(previous, budget)}` : basePrompt,
          maxTokens:   narrationMaxTokens(budget),
          temperature: 0.5,
        })
        return fitNarrationToBudget(text.trim(), budget)
      },
    })
    for (const n of drafted.notes) console.warn(n)
    budgetNotes.push(...drafted.notes)
    budgetOutcome = drafted.outcome
    // REFUSED means the composition has no runtime to narrate at all. Failing
    // the render (the catch below stamps listing_promo_videos.error_message)
    // beats baking a track nothing can play.
    if (drafted.outcome === "refused") {
      throw new Error(drafted.notes[drafted.notes.length - 1] ?? `no narration fits ${budget.compositionId}`)
    }
    return drafted.script
  }
  const result = await runWithComplianceRedraft({
    draft: ({ violations }) => draft(violations),
    gate:  async (script) => {
      const r = await evaluateTenantOutbound({
        actorContext: { brokerageId: args.brokerageId, userId: args.agentUserId, role: "system" },
        journeyType:  "seller",
        persona:      "other",
        messageType:  "social",
        content:      script,
      })
      // REALISM (lane 76D): AI tells ride the SAME one-redraft gate as the
      // compliance findings — the idiom lib/video/listing-promo-reactor.ts and
      // intro-video-reactor.ts already use (§6: one retry mechanism). The
      // deterministic fallback narration (deterministicPromoNarration) is
      // tell-free by construction, so the authored path can never be refused
      // by this line — probed offline against scanForAiTells before wiring.
      const tells = scanForAiTells(script)
      return { allowed: r.allowed && tells.length === 0, violations: [...r.violations, ...tells] }
    },
  })
  if (!result.ok) throw new Error(`compliance failed after redraft: ${result.violations.join("; ")}`)
  return { script: result.script, reused: false, budgetNotes, budgetOutcome }
}

/**
 * THE AUTHORED PROMO NARRATION — the deterministic half fitNarrationWithOneRedraft
 * falls back to when even a re-draft will not fit the composition.
 *
 * Short BY CONSTRUCTION: every sentence is one fact, so it fits any composition
 * with real runtime. Facts only, straight off the loaded listing row — this is
 * the same no-invention rule the prompt above states, enforced instead of asked
 * for. It still goes through evaluateOutbound like any draft, because it is
 * returned from INSIDE the compliance loop's draft callback.
 *
 * Built here rather than imported: there was no deterministic promo narration
 * anywhere in the tree (§1 — build the missing half). lib/video/promo-composition.ts
 * owns the composition/props side and holds no spoken copy, and this route's
 * buildHybridHookScript is the D-ID bookend, not the reel's narration.
 */
function deterministicPromoNarration(facts: ListingFacts, eventType: string): string {
  const sold = eventType === "just_sold" || eventType === "under_contract"
  // The authored lines live in the one budget module (lib/video/script-structure.ts listingShotLines), one per shot.
  return listingShotLines({ ...facts, price: sold ? facts.soldPrice : facts.price }, eventLabel(eventType), tourShots(facts),
    sold ? "Ask what your home is worth." : "Book your private tour.", sold ? "Sold at" : "Offered at").join(" ")
}

/** The toured photos' labels, in shot order (the first photo is the cover). */
function tourLabels(facts: ListingFacts): string[] {
  return tourShots(facts).map((s) => s.label)
}

function tourShots(facts: ListingFacts): Array<{ label: string; detail: string }> {
  return (facts.images ?? []).slice(1).map((u) => ({ label: facts.photoLabels?.[u] ?? "", detail: facts.photoDetails?.[u] ?? "" })).filter((s) => s.label)
}

async function renderVoiceover(args: {
  svc: ReturnType<typeof createServiceClient>
  brokerageId: string
  /** agents.id — agent_voice_profiles.agent_id FKs agents, not users. */
  agentRecordId: string
  promoId: string
  script: string
}): Promise<{ url: string; alignment: CharacterAlignment | null; durationSeconds: number | null }> {
  const { data: profile } = await args.svc.from("agent_voice_profiles")
    .select("elevenlabs_voice_id")
    .eq("agent_id", args.agentRecordId)
    .maybeSingle()
  const voiceId = (profile as { elevenlabs_voice_id?: string } | null)?.elevenlabs_voice_id ?? null
  if (!voiceId) throw new Error("agent has no elevenlabs_voice_id — Settings → Voice & Avatar")

  // MERGED ONTO THE ONE NARRATION PRIMITIVE (lane 76D, orphan doctrine §1.1).
  // This function used to be a SECOND synthesis path: its own
  // synthesizeSpeechWithTimestamps → synthesizeSpeech fallback → hostRenderedMedia
  // at `listing-promo/voiceover/${promoId}.mp3`. Three things were wrong with
  // the copy, all of them fixed by the survivor and none of them here:
  //   · it passed NO modelId, so lib/voice/elevenlabs-tts.ts's legacy default
  //     `eleven_monolingual_v1` (the oldest model in the catalogue) spoke every
  //     listing promo while every other narration lane resolves eleven_v3
  //     through the ONE selector (elevenLabsModelForLane, realism-profile.ts);
  //   · it never used narration_cache (m310) — a retried or re-rendered promo
  //     paid ElevenLabs again for the identical script in the identical voice;
  //   · it had no natural-pause pacing (withNaturalPauses) and no pause-markup
  //     stripping on the alignment, so its captions and audio could not carry
  //     v3 pacing safely.
  // Survivor: lib/video/reel-voiceover.ts prepareReelVoiceover — same
  // { url, alignment } contract, brokerageId-gated by the vendor budget,
  // cached on (brokerage, voice, script hash), hosted on Supabase storage.
  // It returns null on any failure (silent video is the survivor's contract
  // for reels); THIS route's contract is that a promo is never shipped
  // without its narration, so null is turned back into the throw the caller
  // already handles (listing_promo_videos.error_message).
  const { prepareReelVoiceover } = await import("@/lib/video/reel-voiceover")
  const voiceover = await prepareReelVoiceover({
    brokerageId: args.brokerageId,
    narration:   args.script,
    voiceId,
    renderKey:   `listing-promo-${args.promoId}`,
    voiceUse:    "marketing_reels", // wave 158 (158G): the cloned-voice gate's use
  })
  if (!voiceover) throw new Error("Voiceover clip missing — prepareReelVoiceover returned no clip (budget gate, synthesis, or hosting)")
  return { url: voiceover.url, alignment: voiceover.alignment, durationSeconds: voiceover.durationSeconds ?? null }
}

/** Map a listing-promo event_type to a video-qr kind. just_sold maps to its
 *  own kind (CTA = list-with-me); open_house_* routes to the RSVP booking
 *  link; everything else is a just_listed listing-detail QR. */
function videoQrKindForEvent(eventType: string): VideoQrKind {
  if (eventType === "just_sold" || eventType === "under_contract") return "just_sold"
  if (eventType === "open_house_announce" || eventType === "open_house_reminder") return "open_house"
  return "just_listed"
}

function qrCaptionForEvent(eventType: string): string {
  if (eventType === "just_sold" || eventType === "under_contract") return "Scan to list with me"
  if (eventType === "open_house_announce" || eventType === "open_house_reminder") return "Scan to RSVP"
  return "Scan to tour"
}

async function renderRemotionReel(args: {
  promoId: string
  brokerageId: string
  agentUserId: string | null
  /** agents.id of the promo's agent — the b-roll cascade's scope (wave 92). */
  agentRecordId?: string | null
  facts: ListingFacts
  brand: BrandContext
  voiceoverUrl: string
  eventType: string
  qrCodeDataUrl: string | null
  qrCaption: string
  /** The VO script — used as the caption fallback (even-distribution estimate). */
  script: string
  /** Per-character alignment from the timestamped TTS path (null → estimate). */
  voiceoverAlignment: CharacterAlignment | null
  /** The synthesized narration's MEASURED length (from the alignment); null →
   *  the fitted script's word count at the composition's pace sizes the reel. */
  voiceoverDurationSeconds: number | null
  /** Hybrid: leave the music bed to the composite cron, which mixes ONE bed over
   *  the stitched film so it runs continuously under the D-ID joins (lane 86B). */
  musicAfterStitch?: boolean
}): Promise<{ url: string; compositionId: string; durationSeconds: number; fellBack: boolean; fallbackReason: string | null }> {
  // Bundle Remotion compositions once per cold start. The bundler reads
  // remotion/index.ts which registers RemotionRoot.
  const entryPoint = path.join(process.cwd(), "remotion", "index.ts")
  const bundleLocation = await getBundle(entryPoint)

  // DRIFT FIX — route the composition choice through the Video Director's
  // SituationKind taxonomy instead of hardcoding "JustListedReel" for every
  // event_type. compositionForPromoEvent picks the desired composition;
  // buildPromoProps assembles its REQUIRED props from the loaded facts and,
  // where those facts are missing (e.g. no open-house schedule, no sold
  // price), falls back to the legacy JustListedReel — honest, no broken render.
  const choice = compositionForPromoEvent(args.eventType)
  const built  = buildPromoProps({
    choice,
    facts: {
      address:       args.facts.address,
      city_state:    args.facts.city_state,
      price:         args.facts.price,
      bedrooms:      args.facts.bedrooms,
      bathrooms:     args.facts.bathrooms,
      sqft:          args.facts.sqft,
      property_type: args.facts.property_type,
      images:        args.facts.images,
      photoFocus:    args.facts.photoFocus,
      photoLabels:   args.facts.photoLabels,
      soldPrice:     args.facts.soldPrice,
      daysOnMarket:  args.facts.daysOnMarket,
      openHouseDate: args.facts.openHouseDate,
      openHouseTime: args.facts.openHouseTime,
    },
    brand:         args.brand,
    voiceoverUrl:  args.voiceoverUrl,
    qrCodeDataUrl: args.qrCodeDataUrl,
    qrCaption:     args.qrCaption,
    hook:          eventLabel(args.eventType),
  })
  const compositionId = built.compositionId
  // Only JustListedReel draws the demo label, so a demo render on any other cut is refused.
  if (args.facts.demo && compositionId !== "JustListedReel") throw new Error(`a demo render is labelled only on JustListedReel, not ${compositionId}: no video is rendered`)
  const inputProps    = built.inputProps
  if (built.fellBack) {
    console.warn(`[render-just-listed] ${args.eventType}: ${built.fallbackReason}`)
  }
  // THE REEL IS AS LONG AS ITS NARRATION (wave 78, lib/video/duration-model.ts):
  // the measured voiceover length (or the fitted script at the voiceover pace)
  // is staged so selectComposition's calculateMetadata sizes the composition
  // to it — listing_promo 12/20/45 s of body — instead of the registered cap.
  if (args.facts.demo) (inputProps as Record<string, unknown>).photoSource = "ai_generated_demo"
  if (args.facts.mlsNumber) (inputProps as Record<string, unknown>).mlsNumber = args.facts.mlsNumber
  Object.assign(inputProps as Record<string, unknown>, spokenSecondsProps({
    measuredSeconds: args.voiceoverDurationSeconds, narration: args.script, compositionId,
  }))

  // B-ROLL WHEN BENEFICIAL (wave 92, lane 92E — owner: "we should be using broll when
  // appropriate or benefinical"). This route is the listing-promo fleet's main producer, and it
  // staged no footage at all: a listing with one photo narrated over a repeated still, and one
  // with none over "Photos coming soon". THE rule (brollBenefit — the listing verdict admits
  // stock footage only under BROLL_PHOTO_SCARCITY photos, and only where a narrated beat has no
  // photo left) decides; when it says yes, the stock cascade (pickBrollClips, agents.id) is
  // walked and the plan is staged so the composition plays the clips ONLY in those beats. Best
  // effort: an empty library or a failed pick renders exactly as before.
  const promoProps = inputProps as Record<string, unknown>
  // The SAME pick rule the Video Director runs at commission (directorBrollDecision — stock
  // footage over the staged content's own inventory), never a second spelling of it.
  const brollDecision = directorBrollDecision({ compositionId, props: promoProps, avatarClip: false })
  if (brollDecision.beneficial && brollDecision.renders && args.agentRecordId) {
    try {
      const { pickBrollClips } = await import("@/lib/video/broll-picker")
      const picked = await pickBrollClips({ brokerageId: args.brokerageId, scopeType: "agent", scopeId: args.agentRecordId })
      if (picked.clips.length > 0) {
        promoProps.brollClips = picked.clips
        promoProps.brollSource = "stock"
        const staged = stageBodyVisualPlan({ compositionId, props: promoProps, script: args.script })
        if (staged.ok) promoProps.bodyVisualPlan = staged.plan
        else {
          // No plan → no windows: unplanned footage never plays (and never rides along unread).
          delete promoProps.brollClips; delete promoProps.brollSource
          console.warn(`[render-just-listed] b-roll picked but no body plan staged (${staged.reason}); rendering without footage`)
        }
      }
    } catch (e) {
      console.warn(`[render-just-listed] b-roll pick failed; rendering without footage:`, (e as Error).message)
    }
  }

  const composition = await selectComposition({
    serveUrl: bundleLocation,
    id:       compositionId,
    inputProps,
  })

  // SOUND-OFF CAPTIONS (additive + best-effort). Build the caption plan against
  // the SELECTED composition's real duration/fps so cues tile its timeline.
  // Prefer the REAL ElevenLabs alignment (word-accurate); fall back to the
  // script text (even-distribution ESTIMATE). A caption failure NEVER blocks the
  // render — on any error we simply ship the reel without captions (as before).
  try {
    const plan = buildCaptionPlan(
      args.voiceoverAlignment ?? args.script,
      composition.durationInFrames,
      composition.fps,
      { maxWordsPerCue: 6, phrases: true },
    )
    if (plan.cues.length > 0) {
      // captionsCues = word-accurate/estimated cues the CaptionLayer renders.
      // captionScript stays as the honest fallback if cues are ever empty.
      ;(inputProps as Record<string, unknown>).captionsCues  = plan.cues
      ;(inputProps as Record<string, unknown>).captionScript = args.script
    }
  } catch (e) {
    console.warn(`[render-just-listed] caption plan failed; rendering without captions:`, (e as Error).message)
  }

  // Resolve Chromium executable. In Vercel, @sparticuz/chromium-min provides
  // a downloadable binary the @remotion/renderer uses via puppeteer-core
  // under the hood. Locally (where the user runs npm run dev) Remotion uses
  // a bundled Chromium and the executablePath is optional.
  // TOMBSTONE (§1, lane 78B): the inline @sparticuz/chromium-min block that
  // sat here moved to lib/remotion/chromium-executable.ts:1
  // (resolveChromiumExecutable) — one pack URL, one serverless test.
  const { resolveChromiumExecutable } = await import("@/lib/remotion/chromium-executable")
  const executablePath: string | undefined = await resolveChromiumExecutable()

  const outPath = path.join(tmpdir(), `listing-promo-${args.promoId}.mp4`)
  // renderMedia draws composition.props (resolved above), so the caption cues staged after selectComposition must be
  // put on the composition too; without this the video had no captions and its shots never cut on the words.
  await renderMedia({
    composition: { ...composition, props: { ...composition.props, ...inputProps } },
    serveUrl: bundleLocation,
    // ONE delivery spec (lib/video/cinema-finish.ts § DELIVERY SPEC).
    ...DELIVERY_RENDER_OPTIONS,
    outputLocation: outPath,
    inputProps,
    concurrency: 1,
    chromiumOptions: { headless: true, gl: "swangle" },
    ...(executablePath ? { puppeteerInstance: undefined, browserExecutable: executablePath } : {}),
  })

  const bytes = await fs.readFile(outPath)
  await fs.unlink(outPath).catch(() => {})

  // ONE FINISH LINE (finish-spec): this bespoke route previously uploaded the
  // raw cut — no music, no companion thumbnail, blob-only hosting. It now
  // lands a real render row and rides the coordinator finalize for the mood
  // music (mixed UNDER the embedded cloned-voice narration), Supabase-hosted
  // delivery, marketing-asset capture and audit. BOOKENDS STAY OFF here —
  // this lane's bookends are the hybrid D-ID hook/outro stitched later by
  // listing-promo-hybrid-composite (registry bookends would double them).
  let finishedUrl: string | null = null
  const svcFin = createServiceClient()
  try {
    const { recordRenderQueued } = await import("@/lib/remotion/registry")
    const { buildRenderIntent } = await import("@/lib/remotion/render-decision")
    const { finalizeCoordinatedRender } = await import("@/lib/remotion/render-coordinator")

    // ── THE COMPANION CARD'S PROPS, resolved BEFORE the row is filed ─────────
    // `seoHint` is the text an AI search engine reads to describe a video it
    // cannot watch, and the content contract REQUIRES it on VideoCoverThumb —
    // this producer used to omit it, and because it calls renderStill directly
    // the render-composition backstop never got to refuse, so the card shipped
    // with the composition's Studio sample hint ("Just-listed home in Brickell,
    // FL…") under a real listing. It is now cut VERBATIM from the gated
    // narration (seoHintFromNarration — whole sentences of a script that
    // already passed the fair-housing gate; no paraphrase, no new claim), and
    // the same contract question the backstop asks is asked here, first.
    //
    // `agentName` no longer falls back to the literal "Your Agent": that string
    // is the composition's own sample value, and staging it by hand would
    // satisfy isSupplied while meaning exactly what the contract refuses. A
    // tenant with no agent name and no brokerage name has no honest card —
    // the contract says so by name below, and the video still ships.
    const thumbProps: Record<string, unknown> = {
      kind: "listing", title: args.facts.address || eventLabel(args.eventType),
      subtitle: eventLabel(args.eventType), eyebrow: eventLabel(args.eventType).toUpperCase(),
      heroImageUrl: args.facts.images?.[0] ?? null,
      agentName: args.brand.agentName ?? args.brand.brokerageName ?? null,
      brand: { primaryColor: args.brand.primaryColor, accentColor: args.brand.accentColor, brokerageName: args.brand.brokerageName ?? "Your Brokerage", showEhoMark: true },
      seoHint: seoHintFromNarration(args.script),
    }
    const thumbMissing = missingContentProps(THUMB_COMPOSITION, thumbProps)
    const thumbRefusal = thumbMissing.length > 0 ? describeMissingContent(THUMB_COMPOSITION, thumbMissing) : null

    // THE AUDIT ROW CARRIES WHAT WAS STAGED. It used to file
    // `{ kind, music_mood }` — a row the Asset Manager, the cache economics and
    // the /v/[slug] page could read nothing from. Now the composition's real
    // props (minus the two blobs: the per-word caption cues and the QR data
    // URI, named in `audit_omitted` so their absence is not mistaken for
    // "never staged") plus the companion card under the ONE key
    // render-decision.ts resolveThumbnailProps reads, `thumbnail_props`, which
    // is where lib/geo/video-landing.ts seoHintFromRenderProps reads the hint
    // back for og:description. NO snake `voiceover_url` is filed: the
    // narration is already IN the frames via camel voiceoverUrl, and the
    // coordinator would mux a second copy over it.
    // What the row leaves out goes to one storage object the queue renderer reads back, so the other frame shapes keep
    // their captions and code. A failed write is logged and the row claims no sidecar.
    const blobPath = `render-inputs/${args.brokerageId}/${args.promoId}.json`
    const blobs = await svcFin.storage.from("video-assets").upload(blobPath, Buffer.from(JSON.stringify(Object.fromEntries(AUDIT_OMITTED_KEYS.map((k) => [k, (inputProps as Record<string, unknown>)[k]])))), { contentType: "application/json", upsert: true })
    if (blobs.error) console.warn(`[render-just-listed] the caption cues and code were not stored for other frame shapes: ${blobs.error.message}`)

    const rq = await recordRenderQueued({
      brokerageId: args.brokerageId, compositionId,
      agentUserId: args.agentUserId,
      entityType: "listing_promo", entityId: args.promoId,
      usedVoiceover: stagesVoiceover(compositionId, inputProps),
      inputProps: auditableProps(inputProps, { kind: "listing_promo", music_mood: "upbeat", thumbnail_props: thumbProps, ...(blobs.error ? {} : { audit_blobs: blobPath }) }),
      scopeType: "brokerage", scopeId: args.brokerageId, requestedVia: "cron",
    })
    if (rq.ok && rq.renderId) {
      const intent = buildRenderIntent({
        brokerage_id: args.brokerageId, composition_id: compositionId,
        agent_user_id: args.agentUserId, entity_type: "listing_promo", entity_id: args.promoId,
        scope_type: "brokerage", scope_id: args.brokerageId,
        // The finish asks these props whether the video speaks (stagesSpeech): without the staged voice the bed was
        // never ducked under it. No snake `voiceover_url` is among them, so nothing is muxed twice.
        input_props: { ...inputProps, music_mood: "upbeat" },
      } as Parameters<typeof buildRenderIntent>[0], "brokerage")
      intent.applyBookends = false // hybrid D-ID bookends stitch later — never double
      if (args.musicAfterStitch) intent.applyMusic = false // the bed goes on AFTER the stitch — never under the middle alone
      const fin = await finalizeCoordinatedRender(intent, rq.renderId, bytes)
      if (fin.ok && fin.outputUrl) {
        finishedUrl = fin.outputUrl
        // COMPANION THUMBNAIL (registry declares VideoCoverThumb; the bespoke
        // route never rendered it): branded share/OG card, best-effort — but
        // FAIL CLOSED on the contract: a card the contract refuses is not
        // rendered at all, and the reason is logged by prop name. A missing
        // card degrades the share preview; a sample-data card misleads it.
        if (thumbRefusal) {
          console.warn(`[render-just-listed] thumbnail REFUSED for promo ${args.promoId}; video kept: ${thumbRefusal}`)
        } else {
          try {
            const { renderStill } = await import("@remotion/renderer")
            const { hostRenderedMedia } = await import("@/lib/remotion/media-host")
            const thumbComp = await selectComposition({
              serveUrl: bundleLocation, id: THUMB_COMPOSITION,
              inputProps: thumbProps,
            })
            const thumbPath = path.join(tmpdir(), `listing-promo-${args.promoId}-thumb.png`)
            await renderStill({
              composition: thumbComp, serveUrl: bundleLocation, output: thumbPath,
              chromiumOptions: { headless: true, gl: "swangle" },
              ...(executablePath ? { browserExecutable: executablePath } : {}),
            })
            const thumbBytes = await fs.readFile(thumbPath)
            await fs.unlink(thumbPath).catch(() => {})
            const thumbUrl = await hostRenderedMedia(svcFin, `listing-promo/thumbs/${args.promoId}.png`, thumbBytes, "image/png")
            // Reads its error for the same reason its sibling in
            // app/api/internal/remotion/render-composition/route.ts does: a
            // refused write leaves the PNG hosted and the row pointing at
            // nothing, so /v/[slug] publishes no og:image over a card that
            // exists. Warned, never thrown — the video already succeeded and a
            // thumbnail problem must not fail a render.
            const { error: thumbWriteError } = await svcFin
              .from("remotion_composition_renders")
              .update({ thumbnail_url: thumbUrl })
              .eq("id", rq.renderId)
            if (thumbWriteError) {
              console.warn(`[render-just-listed] thumbnail_url write REFUSED for render ${rq.renderId} (${thumbWriteError.message}); the card at ${thumbUrl} is hosted but unreferenced`)
            }
          } catch (te) {
            console.warn("[render-just-listed] thumbnail pass failed; video kept:", (te as Error).message)
          }
        }
      }
    }
  } catch (finishErr) {
    console.warn("[render-just-listed] coordinator finish failed; shipping raw cut:", (finishErr as Error).message)
  }
  // Was @vercel/blob's put(). Survivor: lib/remotion/media-host.ts#hostRenderedMedia,
  // which is already the host for the thumbnail a few lines above — this branch
  // was the one asset in the function still going to a different store.
  const reelUrlFinal = finishedUrl
    ?? await hostRenderedMedia(svcFin, `listing-promo/reels/${args.promoId}.mp4`, bytes, "video/mp4")
  const durationSeconds = composition.fps > 0
    ? Math.round(composition.durationInFrames / composition.fps)
    : 25
  return {
    url:            reelUrlFinal,
    compositionId,
    durationSeconds,
    fellBack:       built.fellBack,
    fallbackReason: built.fallbackReason,
  }
}

/** The companion share/OG card this lane renders, named ONCE (§6). */
const THUMB_COMPOSITION = "VideoCoverThumb"

/**
 * The staged props as the audit row files them: everything the composition
 * was actually given, minus the two payloads that are large and carry no
 * fact — the per-word caption cues (hundreds of entries per reel) and the QR
 * PNG data URI. Their keys are recorded in `audit_omitted` so a reader can
 * tell "omitted for size" from "never staged". PURE.
 */
const AUDIT_OMITTED_KEYS = ["captionsCues", "qrCodeDataUrl"] as const
function auditableProps(
  staged: Record<string, unknown>,
  extra: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  const omitted: string[] = []
  for (const [k, v] of Object.entries(staged)) {
    if ((AUDIT_OMITTED_KEYS as readonly string[]).includes(k)) { if (v != null) omitted.push(k); continue }
    out[k] = v
  }
  return { ...out, ...extra, ...(omitted.length ? { audit_omitted: omitted } : {}) }
}

function buildHybridHookScript(position: "intro" | "outro", facts: ListingFacts, agentName: string): string {
  if (position === "intro") {
    return `Hi, I'm ${agentName || "your agent"}. ${facts.address ? `Just listed at ${facts.address}.` : "I have a new listing for you."} Watch.`
  }
  return `Want to see it? DM me to schedule a tour.`
}

// TOMBSTONE (§6): the private `eventLabel` that stood here MOVED to
// lib/video/promo-composition.ts::promoEventLabel when the reactor started
// staging the project row (and its provisional title) at script time — two
// writers of one label needed one spelling. This alias keeps the route's many
// call sites unchanged; the survivor is the export.
const eventLabel = promoEventLabel
