/**
 * app/api/cron/publish-newsletters/route.ts
 *
 * Hourly publisher for newsletter_campaigns. Mirrors the publish-social-posts
 * cron pattern but assembles a PER-RECIPIENT body from the campaign's source
 * newsletter sections, filtered by the recipient's contact_persona.
 *
 * Flow per ready campaign:
 *   1. Brokerage-wide broadcast frequency cap (evaluateBroadcastDeconflict
 *      → newsletter / 7d / 1 per segment). If exceeded, mark campaign status
 *      'deferred' and move on.
 *   2. Resolve subscribers (status='active') for the brokerage + agent +
 *      audience segment (read from the linked newsletters.audience_segment).
 *   3. For each subscriber:
 *        - Read contacts.contact_persona.
 *        - Resolve per-persona sections via resolveSectionsForRecipient.
 *        - Assemble HTML via assembleNewsletterHtml.
 *        - Dispatch via dispatchEmail (compliance + suppression + 1:1
 *          de-conflict already gated there).
 *        - Write newsletter_sends row with status from dispatch result.
 *   4. Mark campaign status='sent' + sent_at on success; emit
 *      NEWSLETTER_SENT kernel event.
 *
 * Idempotency: campaign moves to 'sending' before recipient loop and is
 * skipped on subsequent ticks while in flight. A unique partial index on
 * (campaign_id, contact_id) WHERE status IN ('sent','queued','delivered')
 * would be ideal — for now we check newsletter_sends presence per recipient
 * before dispatching (so a mid-loop crash + replay is safe).
 *
 * Auth: verifyCronAuth (lib/cron-auth.ts) — Bearer CRON_SECRET, fail closed
 * when unset; the old ?secret= query credential is retired (lane 88E).
 */
import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { NextResponse, type NextRequest } from "next/server"
import { verifyCronAuth } from "@/lib/cron-auth"
import { decideCronRun } from "@/lib/kernel/cron-logging"
import { createServiceClient } from "@/lib/supabase/service"
import { dispatchEmail } from "@/lib/providers/dispatch"
import { evaluateBroadcastDeconflict } from "@/lib/kernel/deconflict"
import {
  resolveSectionsForRecipient,
  assembleNewsletterHtml,
  resolveNewsletterSendFrame,
  resolveEditionAudience,
  narrowToEditionScope,
} from "@/lib/kernel/newsletter/assemble"
import { evaluateTenantOutbound } from "@/lib/kernel/tenant-config-reads"
import { resolveBuyerNotificationPreferences, buyerWantsNotification, type BuyerNotificationPreferences } from "@/lib/notifications/buyer-preferences"
import { KernelEvent } from "@/lib/kernel/events"
import { processKernelEvent } from "@/lib/kernel/notification-engine"
import { checkAssetReadiness, ASSET_READINESS_CONFIGS } from "@/lib/kernel/composition-gate"

export const dynamic = "force-dynamic"
export const maxDuration = 300


interface CampaignRow {
  id:                   string
  brokerage_id:         string
  agent_id:             string | null
  campaign_name:        string | null
  subject_line:         string | null
  content:              string | null
  status:               string | null
  approval_status:      string | null
  marketing_campaign_id: string | null
  created_by:           string | null
  /** Wave 21 — the composition gate's video-render readiness check only
   *  fires for AI-authored campaigns (the only ones the newsletter-video-
   *  render cron stages). Human-authored campaigns never had a video
   *  expectation, so the gate skips that check for them. */
  is_ai_generated:      boolean | null
  send_date:            string | null
}

interface SubscriberRow {
  id:           string
  contact_id:   string | null
  email:        string | null
  first_name:   string | null
  last_name:    string | null
  status:       string
  brokerage_id: string
  agent_id:     string | null
  /** Joined from contacts in a single query — persona + location for
   *  per-recipient section filtering. Eliminates the per-recipient N+1
   *  the cron previously did inside the publish loop. */
  contact:      {
    contact_persona: string | null
    city:            string | null
    state:           string | null
    zip_code:        string | null
  } | null
}

interface CampaignResult {
  campaign_id:    string
  brokerage_id:   string
  agent_id:       string | null
  outcome:        string
  recipients:     number
  sent:           number
  suppressed:     number
  errors:         number
  reason?:        string
}

export async function GET(req: NextRequest) {
  const denied = verifyCronAuth(req)
  if (denied) return denied
  const cronDoor = await decideCronRun({ cron_name: "publish-newsletters", cron_path: "/app/api/cron/publish-newsletters/route.ts" }) // cron decision door (155R1)
  if (cronDoor.held) return NextResponse.json({ success: true, held: true, decision: cronDoor.decision })

  const svc = createServiceClient()

  // Pull ready campaigns: approved + scheduled + send_date due. Cap at 25 per
  // tick so a backlog drains across multiple cron runs instead of timing out.
  const { data: campaigns, error } = await svc
    .from("newsletter_campaigns")
    .select("id, brokerage_id, agent_id, campaign_name, subject_line, content, status, approval_status, marketing_campaign_id, created_by, is_ai_generated, send_date")
    .eq("approval_status", "approved")
    .in("status", ["scheduled"])
    .lte("send_date", new Date().toISOString())
    .order("send_date", { ascending: true })
    .limit(25)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const results: CampaignResult[] = []

  const { delegatedQueueVerdict } = await import("@/lib/marketing/agent-delegated-work")
  for (const c of (campaigns ?? []) as CampaignRow[]) {
    // WAVE 157 (lane 157B, D16): A NEWSLETTER STAFF QUEUED FOR AN AGENT needs the agent's `send` grant and the agent's approved
    // version NOW — the same execution check the social publisher runs. Stale → returned to the agent (draft + notice), 0 sends;
    // unreadable → held for the next tick.
    const delegated = await delegatedQueueVerdict(svc as never, c, new Date(), "newsletter_campaigns")
    if (delegated.verdict === "returned" || delegated.verdict === "unverified") {
      results.push({ campaign_id: c.id, brokerage_id: c.brokerage_id, agent_id: c.agent_id, outcome: delegated.verdict === "returned" ? "returned_to_agent" : "held_unverified", recipients: 0, sent: 0, suppressed: 0, errors: 0, reason: delegated.why })
      continue
    }
    const r = await publishCampaign(svc, c)
    results.push(r)
  }

  // ── OPEN/CLICK RATES, DERIVED FROM THE SENDS ──────────────────────────────
  // Engagement lands hours or days after the send (the SendGrid fan-out stamps
  // newsletter_sends.opened_at/.clicked_at), so the rate cannot be computed
  // when the campaign goes out. newsletter_campaigns.open_rate/.click_rate were
  // read by the campaign ROI measurer, the content-topic ranker and the AI
  // send-time optimiser and written by NOBODY — three surfaces reasoning over a
  // permanent zero. Re-rolled every tick for campaigns still inside the window.
  const { rollupNewsletterCampaignRates } = await import("@/lib/marketing/engagement-rollup")
  const rates = await rollupNewsletterCampaignRates(svc)
  if (rates.refusals.length > 0) {
    console.error("[publish-newsletters] rate rollup refusals:", rates.refusals.join(" | "))
  }

  return NextResponse.json({
    ran_at:               new Date().toISOString(),
    campaigns_processed:  results.length,
    results,
    rates,
  })
}

/**
 * Wave 21 — defer helper for the composition gate. Writes the structured
 * reason into newsletter_campaigns.defer_reason (m132) and emits the
 * NEWSLETTER_SEND_DEFERRED kernel event so the marketing-agent observability
 * surfaces see WHICH campaigns degraded and why. The campaign stays in
 * 'deferred' status — the agent can manually re-queue or the next cron run
 * picks it up after the gating condition clears (e.g. video render
 * completes between ticks).
 */
async function deferCampaign(
  svc: ReturnType<typeof createServiceClient>,
  c: CampaignRow,
  reason: string,
  /** WAVE 155 (155G2): a provenance HOLD also returns the issue to review (approval_status 'pending_review'), the same
   *  hold lib/newsletter/local-events.ts holdDerivedDrafts applies — the content must be revised before it may go. */
  extra?: { approval_status: "pending_review" },
): Promise<CampaignResult> {
  const { error: deferErr } = await svc.from("newsletter_campaigns")
    .update({ status: "deferred", defer_reason: reason.slice(0, 300), ...(extra ?? {}) })
    .eq("id", c.id)
  if (deferErr) console.error(`[publish-newsletters] campaign NOT marked deferred: ${deferErr.message}`)
  processKernelEvent({
    event:       KernelEvent.NEWSLETTER_SEND_DEFERRED,
    brokerageId: c.brokerage_id,
    entityType:  "newsletter_campaign",
    entityId:    c.id,
    metadata:    { reason, campaign_name: c.campaign_name },
  }).catch((err) => console.error(`[publish-newsletters] NEWSLETTER_SEND_DEFERRED emit failed for ${c.id}:`, err))
  return {
    campaign_id: c.id, brokerage_id: c.brokerage_id, agent_id: c.agent_id,
    outcome: "deferred", recipients: 0, sent: 0, suppressed: 0, errors: 0,
    reason,
  }
}

async function publishCampaign(svc: ReturnType<typeof createServiceClient>, c: CampaignRow): Promise<CampaignResult> {
  // newsletter_sections.newsletter_id FKs to newsletter_campaigns.id — so the
  // "newsletter" for section assembly is the campaign itself. There is no
  // separate newsletters row to pull sections from.
  const newsletterId: string = c.id
  // WAVE 155 (155G2): the stored issue. The creator stores an array issue as its JSON section list (lib/kernel/
  // content-creators.ts createNewsletterCampaign), and this sender used `c.content` verbatim as the email's intro HTML —
  // every recipient got the raw JSON above the real sections. The array is not an intro (its sections render from
  // newsletter_sections); prose / HTML content still is. The per-section provenance rides on that array.
  const planner = await import("@/lib/kernel/newsletter/section-planner")
  const issue = planner.parseStoredIssue(c.content)
  const introHtml = issue.introHtml

  // Brokerage-wide newsletter cooldown (1/7d default). Per-segment scoping is
  // a follow-up — the campaign row doesn't carry the audience segment yet
  // and adding the join would silently filter most setups to zero matches.
  const cap = await evaluateBroadcastDeconflict({
    brokerageId:  c.brokerage_id,
    channel:      "newsletter",
    segment:      null,
    systemSource: "publish-newsletters",
  })
  if (!cap.allowed) {
    return await deferCampaign(svc, c, `broadcast_cap:${cap.reason ?? "exceeded"}`)
  }

  // ── Wave 21 COMPOSITION GATE ─────────────────────────────────────────────
  // Three checks. Any failure marks status='deferred' with a structured
  // defer_reason and emits NEWSLETTER_SEND_DEFERRED so the marketing-agent
  // observability surfaces (admin page + weekly snapshot) show WHY a campaign
  // didn't send, instead of the campaign silently going out half-baked.
  //
  // Check (1) — video render completion for AI-generated campaigns.
  // m136 — the readiness decision tree is now in lib/kernel/composition-gate
  // so listing-promo/podcast/direct-mail can call the same surface when
  // they onboard. The newsletter publisher feeds in its config + send_date
  // and reacts to the four-shape decision; the embed HTML stays here
  // because it's channel-specific.
  let videoEmbed = ""
  if (c.is_ai_generated === true) {
    const decision = await checkAssetReadiness({
      assetId:  c.id,
      sendDate: c.send_date,
      config:   ASSET_READINESS_CONFIGS.newsletter_video,
    })
    switch (decision.kind) {
      case "not_staged":
        return await deferCampaign(svc, c, `video_${decision.reason}`)
      case "defer":
        return await deferCampaign(svc, c, `video_${decision.reason}`)
      case "wait":
        return {
          campaign_id: c.id, brokerage_id: c.brokerage_id, agent_id: c.agent_id,
          outcome: "skipped_concurrent", recipients: 0, sent: 0, suppressed: 0, errors: 0,
          reason: `video_${decision.reason}`,
        }
      case "ready":
        videoEmbed = [
          `<div style="margin:0 0 24px 0;text-align:center">`,
          `  <video controls preload="metadata" style="max-width:100%;border-radius:8px;">`,
          `    <source src="${decision.url}" type="video/mp4">`,
          `    Your email client doesn't support video — `,
          `    <a href="${decision.url}">click here to watch</a>.`,
          `  </video>`,
          `</div>`,
        ].join("\n")
        break
    }
  }

  // Check (2) — section presence. The Wave 20 decomposer should have
  // populated at least one newsletter_sections row. When that's zero AND
  // the campaign body itself is empty, the assembled email would be blank;
  // defer instead of sending a 1-pixel email blast.
  // Code-review pass 2 — section presence is necessary but not sufficient:
  // if every section has target_personas/target_locations set AND the
  // campaign body is empty, a recipient whose persona/location matches
  // NONE gets a blank email. Require at least one persona-AND-location
  // universal section (no targeting columns set) OR a non-empty body.
  const sectionGate = await svc
    .from("newsletter_sections")
    .select("target_personas, target_locations", { count: "exact" })
    .eq("newsletter_id", c.id)
    .eq("brokerage_id", c.brokerage_id)
  // WAVE 159 (ZN — P10, CLAUDE.md §3): a REFUSED sections read is not "no sections" — it defers by name, before the claim.
  if (sectionGate.error) return await deferCampaign(svc, c, `sections_unreadable:${sectionGate.error.message ?? "refused"}`)
  const sectionRows = (sectionGate.data ?? []) as Array<{
    target_personas:  string[] | null
    target_locations: { cities?: string[]; states?: string[]; zip_codes?: string[] } | null
  }>
  const sectionCount  = sectionGate.count ?? sectionRows.length
  const hasCampaignBody  = ((introHtml ?? "").trim().length > 0)
  const hasUniversalSection = sectionRows.some((s) => {
    const personaScoped  = Array.isArray(s.target_personas)  && s.target_personas.length > 0
    const locationScoped = !!s.target_locations && (
      (s.target_locations.cities?.length ?? 0) +
      (s.target_locations.states?.length ?? 0) +
      (s.target_locations.zip_codes?.length ?? 0)
    ) > 0
    return !personaScoped && !locationScoped
  })
  if (sectionCount === 0 && !hasCampaignBody) {
    return await deferCampaign(svc, c, "sections_missing:empty_body")
  }
  if (!hasUniversalSection && !hasCampaignBody) {
    return await deferCampaign(svc, c, "sections_missing:no_universal_fallback")
  }

  // Check (2.2) — WAVE 155 (155G2, directive G3): PER-SECTION PROVENANCE, re-checked against the live rows before the
  // campaign is claimed — so before any recipient is mailed. A canceled / postponed / past event, a listing that is no
  // longer ACTIVE (sold), a retired resource or a stale market row HOLDS the issue (deferred + back to review); a refused
  // read defers it (fail closed — "nobody checked" never reads as "checked and fine"). An issue with no recorded
  // provenance (manual editor copy) passes here; the human who wrote it is covered by the approval rail.
  const provenance = await planner.verifyIssueProvenance(svc, c.brokerage_id, issue.provenance)
  if (!provenance.ok) {
    return await deferCampaign(svc, c, provenance.reason, provenance.hold ? { approval_status: "pending_review" } : undefined)
  }

  // Check (2.3) — WAVE 159 (ZN, Z07 / Z09 / Z17): THE EDITORIAL REVIEW at send. An issue written under the editorial contract
  // carries its record (thesis, market pulse, held modules, cards); it is signed with the CAMPAIGN tenant's brand frame and
  // re-scored by the arbiter's rubric. A critical failure (an unsourced figure, an off-thesis module, a missing business
  // address or agent identity, another tenant's brand, an image without alt text) HOLDS the issue — deferred and back to
  // review — before it is claimed. A sender whose identity cannot be resolved defers (fail closed: never mailed unsigned).
  // A manual / pre-contract issue has no record and keeps the gates above (the human author is covered by the approval rail).
  const editorial = planner.editorialFromStoredIssue(issue.sections)
  if (!editorial && planner.editorialRecordMissing(issue.sections)) {
    return await deferCampaign(svc, c, "editorial_review:record_missing", { approval_status: "pending_review" })
  }
  let brandFrame: Awaited<ReturnType<typeof resolveNewsletterSendFrame>> | null = null
  if (editorial) {
    brandFrame = await resolveNewsletterSendFrame(svc, c)
    if (!brandFrame.ok) return await deferCampaign(svc, c, `sender_identity_unresolved:${brandFrame.reason}`)
    const review = planner.scoreEditorialIssue({ sections: (issue.sections ?? []) as never, editorial, stage: "send", tenantId: c.brokerage_id, frame: brandFrame.frame })
    if (review.blocked) return await deferCampaign(svc, c, planner.editorialBlockReason(review), { approval_status: "pending_review" })
  }
  const frame = brandFrame?.ok ? brandFrame.frame : null
  const issueDate = String(c.send_date ?? new Date().toISOString()).slice(0, 10)

  // Check (2.5) — SEO SCORE GATE/NUDGE (orphan doctrine §1.2 reader for
  // newsletter_seo_scores — until now the 8 columns getSEOScore() writes had
  // no reader at all, cron included). Looked up via the campaign's OWN
  // scheduled-send ledger row (newsletter_scheduled_sends.newsletter_id =
  // c.id — the same join get-seo-score.ts's tenant check uses), most recent
  // first, since a re-scheduled campaign can carry more than one ledger row.
  // A campaign with NO stored score (htmlContent was never supplied to
  // getSEOScore — schedule-newsletter.ts:192) is NOT gated: scoring is
  // opt-in, and blocking every unscored send would refuse campaigns that
  // never asked to be measured. A LOW score defers exactly like the other
  // composition-gate checks above AND nudges campaign_orchestrator over the
  // manager bus — a signal, never an outbound send (§ "Paid spend and
  // outbound sends stay gated" / LANE_RULES). The threshold matches the
  // editor's own amber/red boundary (newsletters-client.tsx:1533).
  // TOMBSTONE (m618) — the signal used to route campaign_orchestrator ->
  // marketing_agent (retired). campaign_orchestrator now owns both the send
  // schedule and the content/SEO lane, so a same-manager route is invalid
  // (validSignalRoute requires from !== to); data_steward (the SEO-scoring
  // pipeline that detected the low score, same shape as the other
  // data_steward -> campaign_orchestrator content-pipeline signals in
  // lib/kernel/event-reactor.ts) reports it instead.
  const SEO_SCORE_GATE_THRESHOLD = 70
  try {
    const { data: ledgerRow } = await svc
      .from("newsletter_scheduled_sends")
      .select("id")
      .eq("newsletter_id", c.id)
      .eq("brokerage_id", c.brokerage_id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle()
    if (ledgerRow?.id) {
      const { data: seoRow, error: seoError } = await svc
        .from("newsletter_seo_scores")
        .select("overall_seo_score")
        .eq("scheduled_send_id", ledgerRow.id)
        .maybeSingle()
      if (seoError) {
        console.error(`[publish-newsletters] SEO score lookup refused for ${c.id}:`, seoError.message)
      } else if (seoRow && seoRow.overall_seo_score < SEO_SCORE_GATE_THRESHOLD) {
        const { publishManagerSignal } = await import("@/lib/kernel/manager-signals")
        await publishManagerSignal({
          brokerageId: c.brokerage_id,
          fromManager: "data_steward",
          toManager: "campaign_orchestrator",
          signalType: "newsletter_seo_score_low",
          message: `"${c.campaign_name ?? c.subject_line ?? c.id}" scored ${seoRow.overall_seo_score}/100 — below the ${SEO_SCORE_GATE_THRESHOLD} send threshold. Held, not sent.`,
          entityType: "newsletter_campaign",
          entityId: c.id,
          payload: { overall_seo_score: seoRow.overall_seo_score, threshold: SEO_SCORE_GATE_THRESHOLD },
        }, svc)
        return await deferCampaign(svc, c, `seo_score_low:${seoRow.overall_seo_score}`)
      }
    }
  } catch (seoGateErr) {
    // Fail OPEN here, deliberately: the SEO gate is a quality nudge layered on
    // top of the compliance/composition gates above, not a substitute for
    // them. A refused lookup must not silently hold every campaign hostage.
    console.error(`[publish-newsletters] SEO score gate threw for ${c.id} (continuing):`, seoGateErr)
  }

  // WAVE 159 (ZN, Z09): WHO this edition may reach and WHO it is sent AS, decided before the compliance gate and the claim
  // (agent edition: its agent's list, as that agent's users seat via agents.user_id; brokerage edition: the creating staff
  // seat's record scope, as that seat — resolveEditionAudience). CLAUDE.md §3: `agents.id` and `users.id` are DISJOINT, so an
  // id of the wrong class resolves to no seat and DEFERS by name here — it is never handed to the gate as if it were a user.
  const audience = await resolveEditionAudience(svc, c)
  if (!audience.ok) return await deferCampaign(svc, c, audience.reason)

  // Check (3) — final-shape compliance gate. Per-section evaluateOutbound runs
  // at draft time inside aiWriteNewsletterContent (broadcast shape), but the
  // FINAL assembled email body (video embed + sections stitched into one
  // document) has never been gated as a single unit. Some patterns only
  // surface once the document is composed (e.g. a benign section title +
  // a benign section body that, side-by-side, read as protected-class
  // adjacency). Run one final broadcast-shape evaluateOutbound on the
  // assembled preview HTML. The compliance fence catches it here, in the
  // last 30 seconds before send, instead of after a thousand recipients.
  let previewSections: Awaited<ReturnType<typeof resolveSectionsForRecipient>>
  try {
    previewSections = await resolveSectionsForRecipient({
      brokerageId:       c.brokerage_id,
      newsletterId:      c.id,
      recipientPersona:  null,
      recipientLocation: null,
    })
  } catch (e) {
    return await deferCampaign(svc, c, `sections_unreadable:${(e as Error)?.message ?? String(e)}`)
  }
  const previewAssembled = assembleNewsletterHtml({
    context: {
      campaignId:       c.id,
      brokerageId:      c.brokerage_id,
      newsletterId,
      campaignSubject:  c.subject_line,
      campaignBodyHtml: videoEmbed + (introHtml ?? ""),
    },
    sections: previewSections,
    editorial, brand: frame, storedSections: issue.sections, issueDate,
  })
  const finalCompliance = await evaluateTenantOutbound({
    // The ACTOR is a USERS id (compliance_events.actor_user_id → users). It was `created_by ?? agent_id ?? brokerage_id` — an
    // agents id, or the tenant id, whenever the creator was unset (CLAUDE.md §3). SURVIVOR: audience.actorUserId above.
    actorContext: { userId: audience.actorUserId, role: audience.actorRole, brokerageId: c.brokerage_id },
    journeyType:  "seller",
    // 'other' is the canonical Persona value when no specific persona
    // narrows the broadcast; the per-recipient pass later uses the actual
    // contact persona — this gate runs on the broadcast-shape preview.
    persona:      "other",
    messageType:  "email",
    content:      previewAssembled.text,
    // BROADCAST SHAPE (86C): no contact. The stub id "broadcast_preview" it carried is not a
    // uuid, so compliance_events.entity_id (uuid) refused the audit row (22P02) on every run,
    // and the per-contact gates it pretended to satisfy belong to the per-recipient pass.
    //
    // FAIL CLOSED (86C): a gate that throws DEFERS the campaign (deferCampaign below) instead of
    // reading as allowed — "nobody checked" must never render as "checked and fine" (§4).
  }, svc).catch((e: unknown) => ({ allowed: false, violations: [`gate_unavailable:${e instanceof Error ? e.message : String(e)}`] }))
  if (!finalCompliance.allowed) {
    return await deferCampaign(svc, c, `final_compliance:${finalCompliance.violations.slice(0, 3).join("|") || "blocked"}`)
  }

  // WAVE 153 (lane 153P — lane 153K carried finding): the sender domain is REQUIRED. It fell back to the literal
  // "platform.com" — a domain nobody here owns, so every newsletter would have gone out from a stranger's address
  // (and been refused or spam-foldered by the provider). Unset → the campaign DEFERS by name before it is claimed.
  const newsletterFromDomain = process.env.NEWSLETTER_FROM_DOMAIN?.trim()
  if (!newsletterFromDomain) {
    return await deferCampaign(svc, c, "sender_unset:NEWSLETTER_FROM_DOMAIN")
  }

  // TOMBSTONE (wave 159, ZN follow-up): the sender's users id was crossed here, AFTER the compliance gate had already run on a
  // mixed-class id. SURVIVOR: resolveEditionAudience (lib/kernel/newsletter/assemble.ts) returns the actor's users id
  // (`audience.actorUserId`, via agents.user_id for an agent edition), resolved above before the final compliance gate.
  const senderUserId = audience.actorUserId

  // Claim the campaign so concurrent ticks don't re-send it.
  const { data: claimed, error: claimErr } = await svc
    .from("newsletter_campaigns")
    .update({ status: "sending" })
    .eq("id", c.id)
    .in("status", ["scheduled"])
    .select("id")
  if (claimErr) console.error(`[publish-newsletters] campaign claim refused (treated as not claimed): ${claimErr.message}`)
  if (!claimed?.length) {
    return {
      campaign_id: c.id, brokerage_id: c.brokerage_id, agent_id: c.agent_id,
      outcome: "skipped_concurrent", recipients: 0, sent: 0, suppressed: 0, errors: 0,
    }
  }

  // Resolve subscriber list. Note: newsletter_subscribers schema today does
  // NOT carry a segment column — the segment filter is applied via the linked
  // newsletter's audience_segment AND the contact's lifecycle_state mapping
  // (so a "lifetime_customer" segment maps to contacts with that state).
  let subs: SubscriberRow[] = []
  // WAVE 159 round Z (ZRB B3): WHY the list could not be read, when it could not. Null = the read SUCCEEDED (zero rows is then a
  // real empty audience). A refused / errored / thrown read used to leave `subs = []` and fall into the empty branch below,
  // which stamped the edition SENT to nobody (outcome sent_empty, errors 0) — an issue silently lost.
  let subsUnread: string | null = null
  try {
    let q = svc
      .from("newsletter_subscribers")
      .select("id, contact_id, email, first_name, last_name, status, brokerage_id, agent_id, contact:contacts(contact_persona, city, state, zip_code)")
      .eq("brokerage_id", c.brokerage_id)
      // CANONICAL subscriber status is 'subscribed' (the status CHECK constraint allows only
      // subscribed/unsubscribed/bounced/complained — 'active' is NOT a legal value and matched
      // ZERO rows, silently dropping EVERY recipient of EVERY newsletter). Fixed to 'subscribed'.
      .eq("status", "subscribed")
    // TOMBSTONE (wave 159, ZN): `ownerAgent = c.agent_id ?? c.created_by` compared a users id to an agents-class column for
    // every brokerage edition (zero recipients, stamped sent). SURVIVOR: resolveEditionAudience / narrowToEditionScope
    // (lib/kernel/newsletter/assemble.ts), decided above before the claim.
    if (audience.edition === "agent") q = q.eq("agent_id", audience.agentId)
    const { data, error } = await q
    if (error) {
      // Surface so the team sees degradation instead of silently sending
      // un-localized newsletters.
      console.error(`[publish-newsletters] subscriber join failed for campaign ${c.id}:`, error.message)
      subsUnread = `subscribers_unreadable:${error.message ?? "refused"}`
    } else {
      subs = (data ?? []) as unknown as SubscriberRow[]
      if (audience.edition === "brokerage") {
        const narrowed = await narrowToEditionScope(svc, c.brokerage_id, subs, audience.scope)
        if (!narrowed.ok) {
          console.error(`[publish-newsletters] brokerage edition ${c.id} not narrowed to its scope — mailing nobody: ${narrowed.reason}`)
          subs = []
          subsUnread = narrowed.reason
        } else subs = narrowed.subs
      }
    }
  } catch (e) {
    console.error(`[publish-newsletters] subscriber query threw for campaign ${c.id}:`, (e as Error).message)
    subs = []
    subsUnread = `subscribers_unreadable:${(e as Error).message ?? "threw"}`
  }

  // The claim is RELEASED (sending → scheduled, only while this tick still holds it) with the reason, and the failure is
  // COUNTED: nothing was mailed, nothing is marked sent, and the next tick tries again — the same treatment as a delegated
  // newsletter whose check could not be read (held for the next tick). The release reads its rows back (CLAUDE.md §3: a
  // zero-row update resolves like one that worked).
  if (subsUnread) {
    const reason = subsUnread.slice(0, 300)
    const { data: released, error: releaseErr } = await svc.from("newsletter_campaigns")
      .update({ status: "scheduled", defer_reason: reason })
      .eq("id", c.id).eq("status", "sending")
      .select("id")
    const releasedOk = !releaseErr && (released ?? []).length === 1
    if (!releasedOk) console.error(`[publish-newsletters] claim on ${c.id} NOT released after an unreadable audience: ${releaseErr?.message ?? "matched no row"}`)
    return {
      campaign_id: c.id, brokerage_id: c.brokerage_id, agent_id: c.agent_id,
      outcome: "held_unread_audience", recipients: 0, sent: 0, suppressed: 0, errors: 1,
      reason: releasedOk ? reason : `${reason} — and the claim could not be released (${releaseErr?.message ?? "matched no row"}); the issue is left in 'sending' and needs a person`,
    }
  }

  if (subs.length === 0) {
    const { error: emptySentErr } = await svc.from("newsletter_campaigns").update({ status: "sent" }).eq("id", c.id)
    if (emptySentErr) console.error(`[publish-newsletters] empty campaign NOT marked sent: ${emptySentErr.message}`)
    return {
      campaign_id: c.id, brokerage_id: c.brokerage_id, agent_id: c.agent_id,
      outcome: "sent_empty", recipients: 0, sent: 0, suppressed: 0, errors: 0,
    }
  }

  // Wave 22 (a + b) — per-persona video variants. Wave 28 generalized to
  // asset_persona_renders(asset_type, asset_id, persona). We fetch the
  // whole map in ONE query before the recipient loop, then look up
  // per-recipient by their contact_persona. Recipients whose persona has
  // no completed row fall back to the universal videoEmbed assembled above.
  const personaVariantMap = new Map<string, { composite_video_url: string | null; thumbnail_url: string | null }>()
  try {
    const { data: variants } = await svc
      .from("asset_persona_renders")
      .select("persona, composite_video_url, thumbnail_url")
      .eq("asset_type", "newsletter_campaign")
      .eq("asset_id", c.id)
      .eq("status", "completed")
    for (const v of (variants ?? []) as Array<{ persona: string; composite_video_url: string | null; thumbnail_url: string | null }>) {
      personaVariantMap.set(v.persona, { composite_video_url: v.composite_video_url, thumbnail_url: v.thumbnail_url })
    }
  } catch (e) {
    // Variant lookup failure is non-fatal — every recipient gets the
    // universal videoEmbed, same as before Wave 22.
    console.error(`[publish-newsletters] persona variant lookup failed for ${c.id}:`, (e as Error).message)
  }

  // Buyer notification preferences — honor the recipient's OWN "Marketing Emails" / "Email"
  // toggles (settings panel). A buyer who opted out of marketing must never get the newsletter,
  // even if still a subscriber row. Batch-loaded once (no per-recipient N+1); defaults = opt-in.
  const prefsMap = new Map<string, BuyerNotificationPreferences>()
  try {
    const contactIds = Array.from(new Set(subs.map((s) => s.contact_id).filter(Boolean))) as string[]
    if (contactIds.length) {
      const { data: cfRows } = await svc.from("contacts").select("id, metadata").in("id", contactIds)
      for (const row of (cfRows ?? []) as Array<{ id: string; metadata: any }>) {
        prefsMap.set(row.id, resolveBuyerNotificationPreferences(row.metadata))
      }
    }
  } catch (e) {
    console.error(`[publish-newsletters] preference batch load failed for ${c.id}:`, (e as Error).message)
  }

  // WAVE 155 (155G2 — lane 155E carry-in 1): the ONE QR slot, resolved ONCE per campaign through THE minter
  // (lib/marketing/tracked-qr.ts resolveArtifactQrSlot, slot `email_link`): in an email it is a clickable TRACKED link to a
  // real public page (the planned listing, else the agent's public profile). No destination / held / refused → no block.
  const nlQr = await planner.resolveNewsletterEmailQr(svc, c, issue.provenance)
  if (!nlQr.qr) console.warn(`[publish-newsletters] campaign ${c.id}: no QR link (${nlQr.status})`)

  // For each subscriber: resolve persona → sections → assemble → dispatch → log.
  let sent = 0, suppressed = 0, errors = 0
  const fromAddress = `newsletter@${newsletterFromDomain}`

  for (const s of subs) {
    if (!s.email) continue

    // Honor the buyer's marketing/email opt-out (their settings panel is real, not cosmetic).
    if (s.contact_id) {
      const prefs = prefsMap.get(s.contact_id)
      if (prefs && !buyerWantsNotification(prefs, "marketing", "email")) {
        suppressed++
        try {
          // TOMBSTONE (orphan doctrine §1.1/§1.3, 2026-09-04) — `subject` is no
          // longer written here. SURVIVOR: newsletter_campaigns.subject_line,
          // reached from this row through campaign_id (the same join the send
          // list and the weekly measure already use). This was the LAST pair of
          // writers of the duplicate: app/actions/ai-newsletter.ts:1310 stopped
          // writing it in wave 26 and left the ruling in a comment there, and
          // this cron kept copying it — one subject, two homes, and the copy had
          // no reader at all (§6). The column is nullable in practice: the
          // ai-newsletter insert named above omits it on the platform's main
          // newsletter path, and PostgREST refuses the WHOLE row on a NOT NULL
          // violation (§3), so that path could not work if it were required.
          await sentinelWrite(svc, svc.from("newsletter_sends").insert({
            brokerage_id: c.brokerage_id, campaign_id: c.id, contact_id: s.contact_id,
            template_id: null, status: "suppressed",
            provider_message_id: null, sent_at: null,
          }), { table: "newsletter_sends", flow: "newsletter_suppressed_row", reason: "suppressed-recipient record; never blocks the remaining recipients" })
        } catch { /* non-blocking */ }
        continue
      }
    }

    // Idempotency check — already dispatched this campaign to this contact?
    if (s.contact_id) {
      try {
        const { data: prior } = await svc
          .from("newsletter_sends")
          .select("id")
          .eq("campaign_id", c.id)
          .eq("contact_id", s.contact_id)
          // newsletter_sends.status has no 'delivered' (queued|sent|failed|
          // bounced|opened|clicked|suppressed). 'sent' is the real "already went
          // out" marker and every later state implies it.
          .in("status", ["sent", "opened", "clicked"])
          .limit(1)
          .maybeSingle()
        if (prior) continue
      } catch { /* if the check fails, fall through and let dispatch run */ }
    }

    // Persona + LOCATION come from the join we did up at the subscribers
    // query — no per-recipient round-trip. A subscriber without a linked
    // contact (anonymous capture) has s.contact === null which is
    // semantically distinct from "query errored" (handled at the
    // subscribers-query layer above with explicit console.error).
    const persona  = s.contact?.contact_persona ?? null
    const location = s.contact ? { city: s.contact.city, state: s.contact.state, zip_code: s.contact.zip_code } : null

    // WAVE 159 (ZN — P10): a refused read for THIS recipient mails them nothing and counts an error (never an empty issue).
    let sections: Awaited<ReturnType<typeof resolveSectionsForRecipient>>
    try {
      sections = await resolveSectionsForRecipient({
        brokerageId:       c.brokerage_id,
        newsletterId,
        recipientPersona:  persona,
        recipientLocation: location,
      })
    } catch (e) {
      errors++
      console.error(`[publish-newsletters] campaign ${c.id}: sections unreadable for one recipient — not mailed: ${(e as Error)?.message ?? e}`)
      continue
    }

    // Wave 22 (a + b) — per-recipient video embed. When the recipient's
    // persona has a completed variant render, embed the persona overlay
    // MP4 + the persona thumbnail (poster attribute drives the inbox
    // preview). Otherwise fall back to the universal videoEmbed assembled
    // above. The universal main MP4 is always present (the composition gate
    // wouldn't have let us reach this point otherwise on AI campaigns).
    const variant = persona ? personaVariantMap.get(persona) ?? null : null
    const recipientVideoEmbed = (() => {
      // No video for this campaign at all (non-AI-generated path).
      if (!videoEmbed && !variant) return ""
      // Persona variant has both pieces (composite + thumbnail) → use them.
      if (variant?.composite_video_url) {
        return [
          `<div style="margin:0 0 24px 0;text-align:center">`,
          `  <video controls preload="metadata" ${variant.thumbnail_url ? `poster="${variant.thumbnail_url}"` : ""} style="max-width:100%;border-radius:8px;">`,
          `    <source src="${variant.composite_video_url}" type="video/mp4">`,
          `    Your email client doesn't support video — `,
          `    <a href="${variant.composite_video_url}">click here to watch</a>.`,
          `  </video>`,
          `</div>`,
        ].join("\n")
      }
      // Persona has only a thumbnail (overlay was skipped, e.g. ffmpeg
      // unavailable). Use the main video URL but pair it with the
      // persona-themed thumbnail so the inbox preview still differentiates.
      if (variant?.thumbnail_url && videoEmbed) {
        return videoEmbed.replace(/<video controls preload="metadata"/,
          `<video controls preload="metadata" poster="${variant.thumbnail_url}"`)
      }
      // No persona variant for this recipient — universal embed.
      return videoEmbed
    })()

    const assembled = assembleNewsletterHtml({
      context: {
        campaignId:       c.id,
        brokerageId:      c.brokerage_id,
        newsletterId,
        campaignSubject:  c.subject_line,
        campaignBodyHtml: recipientVideoEmbed
          ? `${recipientVideoEmbed}\n${introHtml ?? ""}`
          : introHtml,
      },
      sections,
      qr: nlQr.qr,
      editorial, brand: frame, storedSections: issue.sections, recipientPersona: persona, issueDate,
    })

    const result = await dispatchEmail({
      brokerageId:    c.brokerage_id,
      userId:         senderUserId,
      contactId:      s.contact_id ?? undefined,
      systemSource:   "newsletter",
      channelPurpose: "campaign",
      from:           fromAddress,
      to:             s.email,
      subject:        assembled.subject,
      html:           assembled.html,
      text:           assembled.text,
      metadata: {
        newsletter_campaign_id: c.id,
        newsletter_id:          newsletterId,
        rendered_section_ids:   assembled.rendered_section_ids,
      },
    })

    const status =
      result.success                                            ? "sent"
      : result.providerKey === "deconflict_gate"                ? "suppressed"
      : result.providerKey === "compliance_gate"                ? "suppressed"
                                                                : "failed"

    if (status === "sent")       sent++
    if (status === "suppressed") suppressed++
    if (status === "failed")     errors++

    try {
      // TOMBSTONE (§1.1/§1.3) — `subject` dropped; SURVIVOR is
      // newsletter_campaigns.subject_line via campaign_id. `assembled.subject`
      // IS that value (lib/kernel/newsletter/assemble.ts copies
      // context.campaignSubject), so this wrote the campaign's own subject back
      // onto every recipient row and nothing ever read the copy. See the fuller
      // tombstone on the suppressed-row insert above.
      await sentinelWrite(svc, svc.from("newsletter_sends").insert({
        brokerage_id:        c.brokerage_id,
        campaign_id:         c.id,
        contact_id:          s.contact_id,
        template_id:         null,
        status,
        provider_message_id: result.messageId ?? null,
        sent_at:             status === "sent" ? new Date().toISOString() : null,
      }), { table: "newsletter_sends", flow: "newsletter_send_row", reason: "per-recipient send row after the dispatch already happened; never blocks the remaining recipients" })
    } catch { /* row write failure shouldn't block remaining recipients */ }
  }

  const { error: sentStampErr } = await svc.from("newsletter_campaigns")
    .update({ status: "sent" })
    .eq("id", c.id)
  if (sentStampErr) console.error(`[publish-newsletters] campaign sent but NOT marked sent (it stays 'sending'): ${sentStampErr.message}`)

  // THE VERSION THAT WENT OUT (owner ruling 20 — wave 145, lane 145Z; lane 145G Outside-lane 4): the campaign's stored content
  // (its sections, as the final was staged — storedAs) is recorded as published, with the campaign's approval as the evidence.
  try {
    const { recordDoorPublication } = await import("@/lib/marketing/humanize-final")
    const sent = typeof c.content === "string" ? c.content : JSON.stringify(c.content ?? null)
    const rec = await recordDoorPublication(svc as any, {
      brokerageId: c.brokerage_id, assetKind: "newsletter", assetTable: "newsletter_campaigns", assetId: c.id, content: sent,
      approvedBy: null, approvedAt: null, via: "newsletter_send", ref: null,
    })
    if (!rec.ok) console.error(`[publish-newsletters] campaign ${c.id} sent, but the version that went out was NOT recorded: ${rec.error}`)
  } catch (e) {
    console.error(`[publish-newsletters] campaign ${c.id}: version record threw: ${(e as Error)?.message ?? e}`)
  }

  // ── CLOSE THE LEDGER ROW THE SCHEDULER OPENED ─────────────────────────────
  // newsletter_scheduled_sends is the send LEDGER: two schedulers
  // (app/actions/newsletter/schedule-newsletter.ts and
  // lib/kernel/marketing.ts:385) open a row with send_status='scheduled', and
  // nothing ever closed it. So `sent_time` — which the AI send-time optimiser
  // ORDERS BY (app/actions/ai-newsletter.ts:608) and which
  // getNewsletterAnalytics uses to pick "the latest send" — was NULL on every
  // row this product has ever written. PostgREST orders NULLs last, so the
  // optimiser's "50 most recent sends" was in practice an arbitrary 50, and the
  // analytics reader's "latest send" was whichever row happened to sort first.
  //
  // Stamped with the campaign's real completion time, and only for rows still
  // open, so a re-run of an already-published campaign cannot rewrite history.
  //
  // MATCHED ON newsletter_id ALONE, deliberately. That column FKs
  // newsletter_campaigns and `c` is the campaign this run just published inside
  // its own tenant, so the id IS the tenancy anchor. Adding
  // `.eq("brokerage_id", …)` would look stricter and be worse: one of the two
  // schedulers (lib/kernel/marketing.ts scheduleNewsletterSend) historically
  // inserted its ledger row with NO brokerage_id — that writer now carries the
  // tenant, but the rows it wrote before the fix are permanently untenanted,
  // and a brokerage predicate here would leave them open forever — a filter
  // that reads as tenancy while quietly excluding half the ledger.
  const { data: closedLedger, error: ledgerError } = await svc
    .from("newsletter_scheduled_sends")
    .update({ send_status: "sent", sent_time: new Date().toISOString() })
    .eq("newsletter_id", c.id)
    .is("sent_time", null)
    .select("id")
  if (ledgerError) {
    console.error(`[publish-newsletters] scheduled-send ledger not closed for ${c.id}: ${ledgerError.message}`)
  } else if ((closedLedger ?? []).length === 0) {
    // Zero rows is not automatically wrong — a campaign published straight from
    // the studio never opened a ledger row — but it IS the difference between
    // "already closed" and "the tenant predicate refused", and supabase-js
    // reports both as a clean empty array. Say which case this run saw.
    console.warn(`[publish-newsletters] no open scheduled-send ledger row for campaign ${c.id}`)
  }

  // Emit kernel event so notification rules + analytics pick this up.
  try {
    const { processKernelEvent } = await import("@/lib/kernel/notification-engine")
    const { KernelEvent }        = await import("@/lib/kernel/events")
    void processKernelEvent({
      event:      KernelEvent.NEWSLETTER_SENT,
      brokerageId: c.brokerage_id,
      entityType: "newsletter_campaign",
      entityId:   c.id,
    })
  } catch { /* notification engine is optional in this path */ }

  return {
    campaign_id: c.id, brokerage_id: c.brokerage_id, agent_id: c.agent_id,
    outcome: "sent", recipients: subs.length, sent, suppressed, errors,
  }
}
