/**
 * app/api/internal/remotion/render-newsletter-video/route.ts
 *
 * Wave 15 — Newsletter campaign video render endpoint. Produces ONE video
 * per newsletter_campaigns row; the same video URL embeds in every
 * recipient's email body, so cost is $0.30 ÷ N (not × N).
 *
 * POST { newsletter_campaign_id: string }
 *
 * Orchestration mirrors the listing-promo render endpoint (Wave 14):
 *   1. Claim newsletter_video_renders row (queued → rendering, atomic).
 *   2. Load campaign + brokerage brand context.
 *   3. AI Gateway drafts a 20-30 word narration (the visual carries the
 *      structural content; the voiceover is the framing line).
 *   4. Pre-flight evaluateOutbound — broadcast shape (Brand voice + Fair
 *      Housing state-specific + Them-First). One redraft on violation.
 *   5. ElevenLabs TTS → Supabase Blob.
 *   6. Remotion renderMedia (NewsletterDigestVideo composition) → Supabase Blob.
 *   7. ai_video_projects row with compliance_status='passed', video_type
 *      'market_update' (canonical existing taxonomy value).
 *   8. Ledger update: status='completed', video_url + voiceover_url stamped.
 *      The publish-newsletters cron picks up the URL via the campaign join
 *      and embeds it in the assembled body (Wave 4 assembler stays
 *      unchanged — we add the embed at the cron layer).
 *
 * Auth: CRON_SECRET (internal endpoint).
 */
import "server-only"
import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { NextResponse, type NextRequest } from "next/server"
// Was `import { put } from "@vercel/blob"`. Survivor:
// lib/remotion/media-host.ts#hostRenderedMedia — Supabase `video-assets`, the
// bucket the Remotion workers and public players already fetch renders from.
import { hostRenderedMedia } from "@/lib/remotion/media-host"
import { createServiceClient } from "@/lib/supabase/service"
import { verifyCronAuth } from "@/lib/cron-auth"
import { resolveUserIdForAgentRecord } from "@/lib/kernel/agent-identity"
// TOMBSTONE (lane 76D): `synthesizeSpeech` from lib/voice/elevenlabs-tts was
// imported here for a private synthesis path. Survivor: lib/video/
// reel-voiceover.ts prepareReelVoiceover (v3 model via the ONE selector,
// budget-gated, cached, alignment-returning).
import { buildCaptionPlan } from "@/lib/video/caption-plan"
import { evaluateTenantOutbound } from "@/lib/kernel/tenant-config-reads"
import { FAIR_HOUSING_WRITING_FLOOR } from "@/lib/contact-promotion/welcome-situation"
import { runWithComplianceRedraft } from "@/lib/kernel/compliance-redraft"
import { generateTextRouted } from "@/lib/ai/models"
import { pickTopics, renderTopicsForPrompt } from "@/lib/content-intel/topic-bank"
import { logTopicUses } from "@/lib/content-intel/performance-aggregator"
import { getBundle } from "@/lib/remotion/bundle-cache"
import { selectComposition, renderMedia } from "@remotion/renderer"
import { runPersonaVariantPostPass } from "@/lib/video/persona-variant-post-pass"
import { mintVideoQr } from "@/lib/video/video-qr"
import { compositionSeconds, geometryFor } from "@/lib/remotion/composition-geometry"
import { compositionDurationSpec, purposeBudgetFor, spokenSecondsProps } from "@/lib/video/duration-model"
// PURE — the companion-card gate and the hint cutter (see the staging comment
// below the render for why this route needs both).
import { companionCard, seoHintFromNarration, SEO_HINT_MAX_CHARS, NEWSLETTER_DIGEST_THUMB } from "@/lib/geo/video-landing"
import { describeMissingContent } from "@/lib/remotion/content-contract"
// THE SHARED SPOKEN-SCRIPT STANDARDS (lane 76D) — see render-just-listed's
// own import note: this draft prompt carried neither standard and its output
// was never scanned for AI tells. ONE composer, ONE scanner.
import { scanForAiTells, withSpokenScriptStandards } from "@/lib/video/realism-profile"
import {
  narrationBudget,
  narrationLengthDirective,
  marketShotLines,
  narrationMaxTokens,
  narrationOverrunRedraftDirective,
  fitNarrationToBudget,
  fitNarrationWithOneRedraft,
  type NarrationBudgetOutcome,
} from "@/lib/video/script-structure"
import path from "node:path"
import fs from "node:fs/promises"
import { tmpdir } from "node:os"
import { DELIVERY_RENDER_OPTIONS } from "@/lib/video/stitch-graph" // wave 159 (159P): the delivery spec's survivor, beside the stitch's own conform/encode

export const dynamic = "force-dynamic"
export const maxDuration = 300
export const runtime = "nodejs"

interface ReqBody { newsletter_campaign_id: string }

/** The composition this route renders. One spelling (§6) — it was written out
 *  four times, and the narration cap has to name the SAME one the render does. */
const NEWSLETTER_VIDEO_COMPOSITION = "NewsletterDigestVideo"

export async function POST(req: NextRequest) {
  // Fail closed (lane 86G): this read `if (process.env.CRON_SECRET && … !== …)`,
  // which SKIPPED the check when the secret was unset. Callers send Bearer.
  const denied = verifyCronAuth(req)
  if (denied) return denied
  let body: ReqBody
  try { body = await req.json() as ReqBody } catch { return NextResponse.json({ error: "bad json" }, { status: 400 }) }
  if (!body.newsletter_campaign_id) return NextResponse.json({ error: "newsletter_campaign_id required" }, { status: 400 })

  const svc = createServiceClient()

  // 1. Claim row.
  const claim = await svc.from("newsletter_video_renders")
    .update({ status: "rendering" })
    .eq("newsletter_campaign_id", body.newsletter_campaign_id)
    .eq("status", "queued")
    .select("id, brokerage_id, agent_id")
    .maybeSingle()
  // A REFUSED CLAIM IS NOT AN EMPTY QUEUE (CLAUDE.md §3). supabase-js RESOLVES
  // a refusal, so a PGRST204 / transient 5xx / multi-row maybeSingle arrives as
  // data null + error set — the same shape as "no queued row for this campaign".
  // Reported as `skipped` the render ledger stayed 'queued' and the newsletter
  // video was silently never made. Not marked failed: the claim never landed.
  if (claim.error) {
    console.error(`[render-newsletter-video] claim REFUSED for campaign ${body.newsletter_campaign_id}: ${claim.error.message}`)
    return NextResponse.json({
      ok: false, newsletter_campaign_id: body.newsletter_campaign_id,
      error: `claim_refused: ${claim.error.message}`,
    }, { status: 500 })
  }
  const ledger = claim.data as { id: string; brokerage_id: string; agent_id: string } | null
  if (!ledger) return NextResponse.json({ skipped: "no row in 'queued' status for this campaign" })

  // ledger.agent_id is agents-class. The compliance actor, the QR mint, the
  // render registry and the persona post-pass all want the OWNER'S USERS id, so
  // it is resolved once here rather than at each of them. Null means the agents
  // row is gone — those users-class hand-offs are then skipped, never faked.
  const ledgerAgentUserId = await resolveUserIdForAgentRecord(svc, ledger.agent_id)

  try {
    // 2. Campaign + brand.
    const { data: campaign, error: campaignError } = await svc.from("newsletter_campaigns")
      .select("id, brokerage_id, agent_id, subject_line, campaign_name, content")
      .eq("id", body.newsletter_campaign_id)
      .maybeSingle()
    const camp = campaign as { id: string; brokerage_id: string; agent_id: string | null; subject_line: string | null; campaign_name: string | null; content: unknown } | null
    if (campaignError) throw new Error(`newsletter_campaign could not be read, so no video is rendered: ${campaignError.message}`)
    if (!camp) throw new Error("newsletter_campaign not found")
    // The figures on screen are the ones the email prints (one stored market record); an unreadable record stops the render.
    const { videoMarketFigures } = await import("@/lib/kernel/newsletter/assemble")
    const marketFigures = videoMarketFigures(camp.content)
    if (!marketFigures) throw new Error("this issue carries no dated market figures, so no market video is rendered")

    // THE ONE BRAND CASCADE (lane 76D, §1/§6) — was a private brokerages read
    // that typed `brand_accent_color` without selecting it (accent always the
    // default) and never saw the team tier or the onboarding-wizard
    // global_settings fold. Survivor: lib/video/reel-brand.ts resolveReelBrand.
    const { resolveReelBrand } = await import("@/lib/video/reel-brand")
    const reelBrand = await resolveReelBrand(svc, camp.brokerage_id, { agentUserId: ledgerAgentUserId })
    if (!reelBrand.logoUrl) throw new Error((await import("@/lib/video/reel-brand")).LOGO_HOLD)

    // Per-recipient section variants exist in newsletter_sections (m115); the
    // video's "section titles" use the section TYPES present on this campaign
    // (canonical taxonomy from m117). Distinct types only.
    const { data: secRows } = await svc.from("newsletter_sections")
      .select("section_type, title, order_index")
      .eq("brokerage_id", camp.brokerage_id)
      .eq("newsletter_id", camp.id) // FK targets newsletter_campaigns.id (m115)
      .order("order_index", { ascending: true })
    const sectionTitles = Array.from(new Set(
      ((secRows ?? []) as { section_type: string | null; title: string | null }[])
        .map((s) => (s.title ?? s.section_type ?? "").trim())
        .filter(Boolean)
    )).slice(0, 3)

    // Market beat line — the topic bank's lead candidate IS the marketBeat
    // now (Wave 16 onwards). We previously fell back to newsletter_teasers
    // when no topic ranked; with Reddit + Exa + RSS + Apify ingesting daily,
    // the bank is rarely empty. Default fallback kicks in only when every
    // source went silent — much rarer than the teasers path was solving for.
    // 3. Pull this week's value-first topics for the narration LEAD. The
    //    20-second video opens with the most timely audience-relevant
    //    insight (e.g. "rates dropped 25bps — here's what it means");
    //    the brokerage's digest sections are the supporting context.
    //
    // Wave 20.1 cohesion fix — if the campaign's sections already logged
    // seed topics in content_topic_uses, honor those exact topics so the
    // video and the email sections develop the SAME threads instead of
    // each producer independently picking and drifting apart. When the
    // sections weren't topic-seeded (older campaigns, manual content),
    // fall back to an independent pickTopics() so the video still gets
    // its own value-first lead.
    let topics = [] as Awaited<ReturnType<typeof pickTopics>>
    const { data: priorUses } = await svc.from("content_topic_uses")
      .select("topic_id")
      .eq("brokerage_id", camp.brokerage_id)
      .eq("asset_type", "newsletter_campaign")
      .eq("asset_id", camp.id)
      .limit(6)
    const sectionSeedIds = ((priorUses ?? []) as Array<{ topic_id: string }>).map((r) => r.topic_id)
    if (sectionSeedIds.length > 0) {
      const { data: seedRows } = await svc.from("content_topic_bank")
        .select("id, topic_title, value_angle, source_url, categories, engagement_score, topic_posted_at, brokerage_id")
        .in("id", sectionSeedIds)
      topics = ((seedRows ?? []) as Array<{
        id: string; topic_title: string; value_angle: string | null; source_url: string | null;
        categories: string[] | null; engagement_score: number; topic_posted_at: string | null;
        brokerage_id: string | null
      }>).map((r) => ({
        id:                 r.id,
        topic_title:        r.topic_title,
        value_angle:        r.value_angle,
        source_url:         r.source_url,
        categories:         r.categories ?? [],
        engagement_score:   r.engagement_score,
        topic_posted_at:    r.topic_posted_at,
        is_brokerage_local: r.brokerage_id !== null,
        geo_match:          false,
      })).slice(0, 3)
    }
    if (topics.length === 0) {
      topics = await pickTopics({
        brokerageId:   camp.brokerage_id,
        categoriesAny: ["buyer_advice", "finance", "market_education", "neighborhood"],
        limit:         3,
        markUsed:      false, // newsletters are sent more often than podcasts;
                              // let the same topic anchor 1-2 newsletters before
                              // moving to 'used'. The podcast cron is the
                              // canonical 'used' flipper.
      })
    }

    // marketBeat headline = the top topic's title (truncated for the visual)
    // or a brand-clean default when the bank ran dry.
    const marketBeat = topics.length > 0
      ? (topics[0].value_angle ?? topics[0].topic_title).slice(0, 110)
      : "A quick recap of what moved in your local market this week"

    // 4. Draft narration — value-first, 25-35 spoken words.
    //
    // THE CAP IS DERIVED FROM THE COMPOSITION, not from the 25-35 above.
    // NewsletterDigestVideo carries this narration as an <Audio> INSIDE the
    // composition (remotion/NewsletterDigestVideo.tsx:66) against a fixed
    // durationInFrames, and step 5 below deliberately does NOT put the mp3 in
    // input_props.voiceover_url ("the narration is already the composition's
    // audio track") — so the m313 tpad that rescues every OTHER narration is
    // switched off here BY DESIGN and an overrun is simply cut. The 25-35 is an
    // editorial target and it happens to sit under the budget; the budget is the
    // enforceable ceiling, and it moves if the composition's geometry moves.
    // WAVE 78 — the PURPOSE budget (newsletter: 20/35/60 s of body, lib/video/
    // duration-model.ts), not the registered runtime: the registered frames
    // are now the cap and calculateMetadata sizes the render to the fitted
    // script (spokenSeconds is staged below). narrationBudget over the whole
    // runtime remains the fallback for an id with no purpose row.
    const narrationCap = compositionDurationSpec(NEWSLETTER_VIDEO_COMPOSITION)
      ? purposeBudgetFor(NEWSLETTER_VIDEO_COMPOSITION)
      : narrationBudget(
        NEWSLETTER_VIDEO_COMPOSITION,
        compositionSeconds(geometryFor(NEWSLETTER_VIDEO_COMPOSITION) ?? { duration_frames: 0, fps: 30 }),
      )
    /**
     * THE AUTHORED NARRATION — what gets spoken when even a re-draft will not
     * fit NewsletterDigestVideo. Two short sentences built from the campaign's
     * own subject line and the lead topic's headline, so it fits any composition
     * with real runtime and states nothing the email does not.
     * §1: there was no deterministic newsletter narration anywhere; this is the
     * missing half the overrun reader needs to fall back to.
     */
    const deterministicNewsletterNarration = (): string => {
      // With measured figures, one line per shot; the subject-line form stays for an issue with none.
      if (marketFigures.figures.length) return marketShotLines(marketFigures).join(" ")
      const subject = (camp.subject_line ?? camp.campaign_name ?? "this week's market digest").trim()
      const beat = marketBeat.replace(/\s+/g, " ").trim().replace(/[.\s]+$/, "")
      const head = (camp.subject_line ?? camp.campaign_name) ? `Open the email for the full breakdown on ${subject}.` : "Open the email for the full breakdown."
      return `This week: ${beat}. ${head}`
    }

    const budgetNotes: string[] = []
    let budgetOutcome: NarrationBudgetOutcome["outcome"] = "fit"
    // A person's own recording brings its script: no model draft, and it passes the same outbound gate below.
    const { loadSuppliedNarration } = await import("@/lib/video/reel-voiceover")
    const supplied = await loadSuppliedNarration(svc, camp.brokerage_id, camp.id)
    const draft = async (violations: string[]): Promise<string> => {
      if (supplied) return supplied.script
      const fix = violations.length > 0
        ? `\n\nResolve these violations from prior draft:\n- ${violations.join("\n- ")}`
        : ""
      const basePrompt = withSpokenScriptStandards(`Write a 25-35 word VOICEOVER narration for a real-estate weekly newsletter intro video.

THE VIDEO IS NOT A LIST OF OUR SECTIONS. It opens with a hook from the
audience's lens — what's the most timely VALUE insight the recipient
should know this week? Then a one-line bridge to "the email below."

This week's lead value topics (drawn from the content intelligence bank
— pick the strongest single thread):

${renderTopicsForPrompt(topics)}

Subject line of the newsletter email: ${camp.subject_line ?? camp.campaign_name ?? "This week's market digest"}
What's IN the email (supporting context, not the lead): ${sectionTitles.join(", ") || "Market Update, New Listings, Local News"}

Style: first-person, warm, professional. Open with the value hook (never a
greeting or a self-introduction). Close with "Open the email for the full
breakdown." or equivalent — that one soft ask is the whole close: no urgency,
no pitch, no guarantees.
Banned: protected-class refs (race, religion, family status, etc.);
phrases like "perfect for families"; rate / valuation / appreciation
guarantees; exclamation marks.
The only market figures you may say, exactly as measured: ${marketFigures.figures.map((f) => `${f.label} ${f.value} (${f.window})`).join("; ")}. Say no other numbers.
${narrationLengthDirective(narrationCap)}
${FAIR_HOUSING_WRITING_FLOOR.join("\n")}
State a price change only if one is listed above.
Return ONLY the spoken text.`) + fix
      // ── VERIFY, DON'T TRUST — AND NOW SOMETHING READS THE VERDICT (§1) ────
      // A word ceiling in a prompt is a request; fitNarrationToBudget is the
      // enforcement, and an overrun is trimmed at a sentence boundary. What
      // NOTHING read was `stillOverBudget` — the case where the trim CANNOT get
      // under budget because the first sentence alone is longer than the whole
      // composition. This route puts the mp3 in input_props.voiceoverUrl (the
      // camel key) and deliberately NOT in voiceover_url, so the m313 tpad that
      // rescues every other narration is off by design here: that sentence is
      // simply cut, mid-word, in a video embedded in every recipient's email.
      // Re-draft ONCE, then speak the authored line. The policy is shared with
      // the other two camel-key producers (fitNarrationWithOneRedraft) so the
      // three cannot drift, and it nests INSIDE the compliance draft so a
      // re-draft or the fallback is still gated by evaluateOutbound below.
      const drafted = await fitNarrationWithOneRedraft({
        budget: narrationCap,
        label: "[render-newsletter-video]",
        deterministic: deterministicNewsletterNarration,
        draft: async ({ previous }) => {
          const { text } = await generateTextRouted({
            brokerageId: camp.brokerage_id,
            userId: ledgerAgentUserId,
            feature:     "newsletter_video_narration",
            prompt:      previous ? `${basePrompt}\n${narrationOverrunRedraftDirective(previous, narrationCap)}` : basePrompt,
            maxTokens:   narrationMaxTokens(narrationCap),
            temperature: 0.55,
          })
          return fitNarrationToBudget(text.trim(), narrationCap)
        },
      })
      for (const n of drafted.notes) console.warn(n)
      budgetNotes.push(...drafted.notes)
      budgetOutcome = drafted.outcome
      // REFUSED = the composition has no runtime to narrate. Fail the render
      // (the catch stamps newsletter_video_renders.error_message) rather than
      // bake a track nothing can play.
      if (drafted.outcome === "refused") {
        throw new Error(drafted.notes[drafted.notes.length - 1] ?? `no narration fits ${narrationCap.compositionId}`)
      }
      return drafted.script
    }
    const complianceResult = await runWithComplianceRedraft({
      draft: ({ violations }) => draft(violations),
      gate:  async (s) => {
        const r = await evaluateTenantOutbound({
          actorContext: { brokerageId: camp.brokerage_id, userId: ledgerAgentUserId ?? "", role: "system" },
          journeyType:  "buyer", persona: "other", messageType: "email", content: s,
        })
        // REALISM (lane 76D): AI tells ride the SAME one-redraft gate — the
        // idiom every other narration writer uses (§6). The authored fallback
        // (deterministicNewsletterNarration) is tell-free by construction.
        const tells = scanForAiTells(s)
        return { allowed: r.allowed && tells.length === 0, violations: [...r.violations, ...tells] }
      },
    })
    if (!complianceResult.ok) throw new Error(`compliance failed after redraft: ${complianceResult.violations.join("; ")}`)
    const script = complianceResult.script

    // 4. ElevenLabs voiceover.
    // agent_voice_profiles.agent_id and the ledger's agent_id are now the same
    // class, so the voice clone is asked for under the key it is filed by.
    const { data: profile } = await svc.from("agent_voice_profiles")
      .select("elevenlabs_voice_id")
      .eq("agent_id", ledger.agent_id)
      .maybeSingle()
    const voiceId = (profile as { elevenlabs_voice_id?: string } | null)?.elevenlabs_voice_id ?? null
    if (!voiceId && !supplied) throw new Error("agent has no elevenlabs_voice_id — Settings → Voice & Avatar")

    // MERGED ONTO THE ONE NARRATION PRIMITIVE (lane 76D, orphan doctrine §1.1).
    // This used to be `synthesizeSpeech({ text: script, voiceId })` + its own
    // hostRenderedMedia at `newsletter-video/voiceover/${ledger.id}.mp3` — a
    // second synthesis path that passed NO modelId (so the legacy
    // `eleven_monolingual_v1` default spoke every newsletter video while every
    // other lane resolves eleven_v3 through elevenLabsModelForLane), NO
    // brokerageId (so the vendor budget gate inside the primitive never ran —
    // an over-ceiling tenant still paid for synthesis), no narration cache,
    // no alignment (captions could only ever estimate). Survivor:
    // lib/video/reel-voiceover.ts prepareReelVoiceover. Its null-on-failure
    // contract is turned back into this route's throw (the ledger stamps
    // error_message) — a newsletter video never ships silent.
    const { prepareReelVoiceover } = await import("@/lib/video/reel-voiceover")
    const voiceover = supplied ?? await prepareReelVoiceover({
      brokerageId: camp.brokerage_id,
      narration:   script,
      voiceId,
      renderKey:   `newsletter-video-${ledger.id}`,
      voiceUse:    "marketing_reels", // wave 158 (158G): the cloned-voice gate's use
    })
    if (!voiceover) throw new Error("Voiceover clip missing — prepareReelVoiceover returned no clip (budget gate, synthesis, or hosting)")
    const voiceoverUrlStored = voiceover.url

    // 4c. Mint (or reuse) the tracked outro QR for this campaign. Newsletter
    //     → landing_page. Never throws; null mint = render without a QR.
    const qr = ledgerAgentUserId
      ? await mintVideoQr({
          brokerageId: camp.brokerage_id,
          agentUserId: ledgerAgentUserId,
          kind:        "cma", // a market video invites "what is my home worth": the home-value page
          campaignId:  camp.id,
        }, svc)
      : null

    // 5. Remotion render.
    const entryPoint = path.join(process.cwd(), "remotion", "index.ts")
    const bundleLoc = await getBundle(entryPoint)

    // The brokerage's own listing photos stand behind the figures. AI-generated photos are refused (no backdrop then).
    let backdrops: Record<string, string> | null = null
    const { isDemoTenant } = await import("@/lib/platform/demo-tenant")
    const demo = await isDemoTenant(svc, camp.brokerage_id)
    try {
      const { data: shots, error: shotsError } = await svc.from("listings").select("photos").eq("brokerage_id", camp.brokerage_id).eq("status", "active").limit(1)
      if (shotsError) throw new Error(shotsError.message)
      const { listingPhotoFrames, marketBackdrops } = await import("@/lib/video/reel-brand")
      backdrops = marketBackdrops(listingPhotoFrames((shots?.[0] as { photos?: unknown } | undefined)?.photos, [], { demo }).imageUrls)
    } catch (e) {
      console.warn("[render-newsletter-video] no photo stands behind the figures:", (e as Error).message)
    }

    // The end card names the agent and their phone, from the campaign's own agent.
    let agentCard: { name?: string; phone?: string } = {}
    if (ledgerAgentUserId) {
      const { data: u, error: uError } = await svc.from("users").select("first_name, last_name, phone").eq("id", ledgerAgentUserId).maybeSingle()
      if (uError) console.warn("[render-newsletter-video] the agent's name could not be read:", uError.message)
      const ur = u as { first_name: string | null; last_name: string | null; phone: string | null } | null
      agentCard = { name: [ur?.first_name, ur?.last_name].filter(Boolean).join(" ") || undefined, phone: ur?.phone ?? undefined }
    }

    const inputProps = {
      backdrops,
      ...(demo ? { photoSource: "ai_generated_demo" } : {}),
      subject:        camp.subject_line ?? camp.campaign_name ?? "This week's digest",
      marketBeat,
      figures: marketFigures,
      sectionTitles:  sectionTitles.length > 0 ? sectionTitles : ["Market Update", "New Listings", "Local News"],
      brand: {
        primaryColor:  reelBrand.primaryColor,
        accentColor:   reelBrand.accentColor,
        logoUrl:       reelBrand.logoUrl ?? undefined,
        brokerageName: reelBrand.brokerageName,
        showEhoMark:   reelBrand.showEhoMark,
        fontFamily:    reelBrand.fontFamily,
        licenseLine:   reelBrand.licenseLine ?? undefined,
        agentName:     agentCard.name,
        agentPhone:    agentCard.phone,
      },
      voiceoverUrl: voiceoverUrlStored,
      // THE VIDEO IS AS LONG AS THE DIGEST (wave 78): the measured narration
      // length calculateMetadata sizes NewsletterDigestVideo to.
      ...spokenSecondsProps({ measuredSeconds: voiceover.durationSeconds ?? null, narration: script, compositionId: NEWSLETTER_VIDEO_COMPOSITION }),
      // SOUND-OFF CAPTIONS (wave 61 caption-consolidation audit) — the SAME
      // compliance-gated `script` this route just synthesized into
      // voiceoverUrlStored above (never a second text, §6). The honest
      // fallback CaptionLayer estimates timing from; word-accurate cues are
      // added below once the composition's real geometry is known (lane 76D —
      // the survivor primitive returns the ElevenLabs alignment this route's
      // private synthesizeSpeech call never had).
      captionScript: script,
      qrCodeDataUrl: qr?.qrCodeDataUrl ?? null,
      qrCaption:     "Scan for your value",
    }
    const composition = await selectComposition({ serveUrl: bundleLoc, id: NEWSLETTER_VIDEO_COMPOSITION, inputProps })

    // SOUND-OFF CAPTIONS, word-accurate (lane 76D) — the same idiom
    // render-just-listed uses: plan against the SELECTED composition's real
    // duration/fps, prefer the REAL alignment, fall back to the script text
    // (honest even-distribution). A caption failure never blocks the render.
    try {
      const plan = buildCaptionPlan(voiceover.alignment ?? script, composition.durationInFrames, composition.fps, { maxWordsPerCue: 6, phrases: true })
      if (plan.cues.length > 0) (inputProps as Record<string, unknown>).captionsCues = plan.cues
    } catch (e) {
      console.warn(`[render-newsletter-video] caption plan failed; rendering with the estimated captions:`, (e as Error).message)
    }

    // TOMBSTONE (§1, lane 78B): the inline @sparticuz/chromium-min block that
    // sat here moved to lib/remotion/chromium-executable.ts:1
    // (resolveChromiumExecutable) — one pack URL, one serverless test.
    const { resolveChromiumExecutable } = await import("@/lib/remotion/chromium-executable")
    const executablePath: string | undefined = await resolveChromiumExecutable()

    const outPath = path.join(tmpdir(), `newsletter-video-${ledger.id}.mp4`)
    // renderMedia draws composition.props, so the cues staged after selectComposition go on the composition too.
    await renderMedia({
      // ONE delivery spec (lib/video/cinema-finish.ts § DELIVERY SPEC).
      composition: { ...composition, props: { ...composition.props, ...inputProps } }, serveUrl: bundleLoc, ...DELIVERY_RENDER_OPTIONS,
      outputLocation: outPath, inputProps, concurrency: 1,
      chromiumOptions: { headless: true, gl: "swangle" },
      ...(executablePath ? { browserExecutable: executablePath } : {}),
    })
    const bytes = await fs.readFile(outPath)
    await fs.unlink(outPath).catch(() => {})

    // ONE FINISH LINE (finish-spec rule): this bespoke route previously
    // uploaded the raw cut, silently skipping the branded bookends + music +
    // Supabase-hosted delivery the registry declares for NewsletterDigestVideo.
    // Now it lands a REAL render row and hands the buffer to the coordinator
    // finalize — bookends, mood music (mixed UNDER the embedded narration),
    // storage-hosted URL, marketing-asset capture, audit trail: identical to
    // every generic-rail video. Blob fallback keeps a finish failure from
    // losing a finished render.
    // The card, gated on the SAME contract the render backstop enforces: an
    // incomplete one is not staged at all, because Remotion merges `{}` over
    // defaultProps and an incomplete card does not render blank — it renders the
    // fixture.
    const newsletterCard = companionCard(NEWSLETTER_DIGEST_THUMB, {
      subject:     inputProps.subject,
      personaHook: seoHintFromNarration(script, SEO_HINT_MAX_CHARS, 1),
      // Same brokerage-of-record name the pre-fix `br?.name` carried — now
      // from the cascade adapter (never null once resolveReelBrand ran).
      agentName:   reelBrand.brokerageName,
      brand:       inputProps.brand,
      seoHint:     seoHintFromNarration(script),
    })
    if (!newsletterCard.card) {
      console.warn(`[render-newsletter-video] campaign ${camp.id} ships without a share card — ${describeMissingContent(NEWSLETTER_DIGEST_THUMB, newsletterCard.missing)}`)
    }

    let finishedUrl: string | null = null
    try {
      const { recordRenderQueued } = await import("@/lib/remotion/registry")
      const { buildRenderIntent } = await import("@/lib/remotion/render-decision")
      const { finalizeCoordinatedRender } = await import("@/lib/remotion/render-coordinator")
      const rq = await recordRenderQueued({
        brokerageId: camp.brokerage_id, compositionId: NEWSLETTER_VIDEO_COMPOSITION,
        agentUserId: ledgerAgentUserId,
        entityType: "newsletter_video", entityId: ledger.id,
        usedVoiceover: true,
        // NOTE: no voiceover_url in input_props — the narration is already the
        // composition's audio track; setting it would double the voice.
        //
        // ── THE COMPANION CARD (§1.2) ────────────────────────────────────────
        // NewsletterDigestVideo is the ONE composition whose registry row points
        // at NewsletterDigestThumb rather than VideoCoverThumb (m168). This
        // producer staged no thumbnail_props at all, so anything that rendered
        // the card would have completed it from that composition's Studio
        // fixture, and app/v/[slug] had no per-render hint to publish as
        // og:description — it fell back to the registry's one generic sentence,
        // identical on every newsletter video ever made.
        //
        // `personaHook` (the inbox preview a recipient decides to open on) and
        // the seoHint are cut VERBATIM from `script`, which has already passed
        // evaluateOutbound through runWithComplianceRedraft above — the same
        // sentences the video speaks, never a second draft. `agentName` is the
        // brokerage's real name, never NewsletterDigestThumb's sample value.
        inputProps: {
          // The whole staged props: the queue renderer re-renders the other frame shapes from this row.
          ...inputProps,
          kind: "newsletter_digest", music_mood: "calm",
          ...(newsletterCard.card ? { thumbnail_props: newsletterCard.card } : {}),
        },
        scopeType: "brokerage", scopeId: camp.brokerage_id, requestedVia: "cron",
      })
      if (rq.ok && rq.renderId) {
        const intent = buildRenderIntent({
          brokerage_id: camp.brokerage_id, composition_id: NEWSLETTER_VIDEO_COMPOSITION,
          agent_user_id: ledgerAgentUserId, entity_type: "newsletter_video", entity_id: ledger.id,
          scope_type: "brokerage", scope_id: camp.brokerage_id,
          input_props: { music_mood: "calm" },
        } as Parameters<typeof buildRenderIntent>[0], "brokerage")
        if (demo) intent.applyBookends = false // bookend stings carry no demo label
        const fin = await finalizeCoordinatedRender(intent, rq.renderId, bytes)
        if (fin.ok && fin.outputUrl) finishedUrl = fin.outputUrl
      }
    } catch (finishErr) {
      console.warn("[render-newsletter-video] coordinator finish failed; shipping raw cut:", (finishErr as Error).message)
    }
    const reelUrlStored = finishedUrl
      ?? await hostRenderedMedia(svc, `newsletter-video/reels/${ledger.id}.mp4`, bytes, "video/mp4")

    // 6. ai_video_projects + ledger close.
    const { data: project, error: projectErr } = await svc.from("ai_video_projects").insert({
      brokerage_id:    camp.brokerage_id,
      agent_id:        ledger.agent_id,
      title:           `Newsletter video — ${camp.subject_line ?? camp.campaign_name ?? camp.id}`,
      script_content:  script,
      video_type:      "market_update",
      status:          "completed",
      usage_intent:    "public_marketing",
      audience_type:   "customer_facing",
      duration_seconds: 20,
      video_url:       reelUrlStored,
      compliance_status: "passed",
      compliance_evaluated_at: new Date().toISOString(),
      video_metadata: {
        newsletter_campaign_id: camp.id,
        ledger_id:              ledger.id,
        voiceover_url:          voiceoverUrlStored,
        kind:                   "newsletter_digest",
        // THE OVERRUN, ON THE LEDGER (§1). "fit" | "trimmed" | "redrafted" |
        // "deterministic" — a truncated narration used to be indistinguishable
        // from a clean one once the console.warn scrolled away.
        narration_budget_outcome: budgetOutcome,
        narration_budget_notes:   budgetNotes,
      },
    }).select("id").single()
    // READ (lane 88F): `project!.id` below used to dereference a refused insert.
    if (projectErr || !project) throw new Error(`ai_video_projects insert refused: ${projectErr?.message ?? "no row returned"}`)

    const { error: renderDoneErr } = await svc.from("newsletter_video_renders").update({
      status:          "completed",
      voiceover_url:   voiceoverUrlStored,
      video_url:       reelUrlStored,
      video_project_id: project!.id,
      completed_at:    new Date().toISOString(),
    }).eq("id", ledger.id)
    if (renderDoneErr) console.error(`[render-newsletter-video] render finished but the ledger row was NOT marked completed: ${renderDoneErr.message}`)

    // Wave 19 — close the performance loop. Log topics → newsletter_video
    // so the aggregator can score them by the campaign's downstream
    // open/click rate. asset_id is the ledger (newsletter_video_renders)
    // row; the aggregator resolves to newsletter_campaign_id from there.
    void logTopicUses({
      topicIds:    topics.map((t) => t.id),
      brokerageId: camp.brokerage_id,
      assetType:   "newsletter_video",
      assetId:     ledger.id,
    })

    // Wave 22 (a + b) — per-persona post-pass. The main MP4 is in storage
    // and embedded universally; now we generate a persona-themed inbox
    // thumbnail + a 3-second drawtext overlay on the first frames per
    // distinct subscriber persona. publish-newsletters reads which
    // composite to embed per recipient at send time. Failures are per-
    // persona and never roll back the main render.
    // Wave 28 — call the generalized post-pass module. Newsletter passes
    // assetType='newsletter_campaign'; the shared module resolves top
    // subscriber personas from newsletter_subscribers, drafts compliance-
    // gated hooks, renders stills + ffmpeg overlays, and upserts into
    // asset_persona_renders. publish-newsletters reads variants from the
    // same generalized table at recipient routing time.
    void runPersonaVariantPostPass({
      assetType:    "newsletter_campaign",
      assetId:      camp.id,
      brokerageId:  camp.brokerage_id,
      agentUserId:  ledgerAgentUserId ?? "",
      brand: {
        primaryColor:  reelBrand.primaryColor,
        accentColor:   reelBrand.accentColor,
        logoUrl:       reelBrand.logoUrl ?? undefined,
        brokerageName: reelBrand.brokerageName,
      },
      mainVideoUrl:     reelUrlStored,
      subject:          camp.subject_line ?? camp.campaign_name ?? "This week",
      bundleLoc,
      executablePath,
      hookContextHint:  "weekly market beat — newsletter sections develop the same threads",
    })

    return NextResponse.json({
      ok: true,
      ledger_id: ledger.id,
      video_url: reelUrlStored,
      voiceover_url: voiceoverUrlStored,
      ai_video_project_id: project!.id,
    })
  } catch (err) {
    const msg = (err as Error).message
    await sentinelWrite(svc, svc.from("newsletter_video_renders").update({
      status: "failed",
      error_message: msg.slice(0, 800),
    }).eq("id", ledger.id), { table: "newsletter_video_renders", flow: "newsletter_render_failed_stamp", reason: "failure stamp; the failure is returned in the same response" })
    return NextResponse.json({ ok: false, error: msg }, { status: 500 })
  }
}
