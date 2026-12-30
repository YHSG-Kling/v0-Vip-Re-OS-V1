// lib/campaigns/roi-calculator.ts
// LAYER 9.12 — Campaign ROI Calculator
// Aggregates performance data from existing tables, calculates ROI metrics,
// and writes to campaign_roi and channel_performance using UPSERT (ON CONFLICT).
// 
// CRITICAL: This module does NOT create a second analytics stack.
// It aggregates from existing performance tables only.

import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { KernelEvent } from "@/lib/kernel/events"
import { processKernelEvent } from "@/lib/kernel/notification-engine"
import { mayUseFeature } from "@/lib/billing/billing-access"
// Wave 152 (lane 152B): revenue and the return come from THE ROI reader's own definitions, so the cache row this
// file writes and the reader the dashboard renders cannot disagree (CLAUDE.md §6 — one formula).
import { loadRealizedCampaignRevenue, realizedReturnOnMarketingSpend } from "@/lib/intelligence/roi-ledger"

// TOMBSTONE (wave 152, lane 152B): `DEFAULT_AVG_COMMISSION = 7500` lived here and every campaign's and channel's
// revenue was `conversions × $7,500` — an invented figure stored in campaign_roi.total_revenue / channel_performance
// .revenue and divided into roi_percentage, while the real attributed commission sat unread in
// marketing_attribution_credits. Survivor: lib/intelligence/roi-ledger.ts loadRealizedCampaignRevenue (earned
// commission on CLOSED deals, split by attribution weight, NULL when a commission is not finalized). The same
// lane retired `qualifiedLeads = totalLeads × 0.3` (an invented qualification rate stored as a count): no
// qualification ledger is joined here, so qualified_leads / cost_per_qualified_lead are NULL — unknown, not 30%.

// ONE spelling of the newsletter lead-rate ESTIMATE (§6). It was written 0.02
// inline in both the campaign arm and the channel rollup, which is how the two
// silently disagree the day one of them is tuned. It is an ESTIMATE, not a
// measurement: no newsletter ledger records leads, so this multiplies recipients.
const NEWSLETTER_LEAD_RATE = 0.02

// ═══════════════════════════════════════════════════════════════════════════════
// 1. recalculateCampaignROI — Single campaign ROI calculation
// ═══════════════════════════════════════════════════════════════════════════════

export async function recalculateCampaignROI(
  marketingCampaignId: string,
  brokerageId: string,
  useServiceClient = false
): Promise<{
  success: boolean
  error?: string
  roi?: {
    /** NULL when nothing records what the campaign cost (unknown is never $0). */
    total_spend: number | null
    total_leads: number
    /** NULL — no qualification ledger is joined (the old ×0.3 estimate is retired). */
    qualified_leads: number | null
    total_conversions: number
    /** Earned commission on CLOSED deals this campaign sourced (linear share); NULL when a credited closed deal's
     *  commission is not finalized. Never conversions × an average, never sale price. */
    total_revenue: number | null
    cost_per_lead: number | null
    cost_per_qualified_lead: number | null
    cost_per_conversion: number | null
    roi_percentage: number | null
    /** Wave 152: confirmed / partial / tenant_reported / unknown / none — the reader's cost vocabulary. */
    spend_status: "confirmed" | "partial" | "tenant_reported" | "unknown" | "none"
    /** Why roi_percentage is NULL, in plain words (null when it is a number). */
    roi_na: string | null
    /** Where total_spend came from — "derived" from the channel ledger (ad,
     *  direct_mail) or "stored" from hand-entered budget_spent (channels with
     *  no spend source). Never silent. */
    spend_source: "derived" | "stored"
    /** The hand-entered figure, published beside the derived one so a reader
     *  can see the disagreement instead of inheriting it. */
    stored_budget_spent: number
    /** The ledger-derived figure, or null where no ledger exists. */
    derived_channel_spend: number | null
    /** True when a ledger exists AND the stored figure disagrees with it. */
    spend_disagrees: boolean
    /** Human note on the derivation (which ledger, how many rows, partial?). */
    spend_note: string | null
    /** direct_mail only (wave 26 columns) — the raw response-row count behind
     *  total_leads, which now counts PEOPLE. Published so the reader can see
     *  how many rows collapsed onto one responder instead of inheriting the
     *  old row-count as a lead-count. Absent on other channels. */
    mail_response_rows?: number
    /** direct_mail only — response rows naming neither a contact nor a lead.
     *  Each is counted as its own person because nothing can collapse them;
     *  the blind spot beside the number. */
    mail_anonymous_responses?: number
  }
}> {
  try {
    const supabase = useServiceClient ? createServiceClient() : await createClient()

    // ══════════════════════════════════════════════════════════════════════════
    // STEP 1: Get marketing campaign details
    // ══════════════════════════════════════════════════════════════════════════
    const { data: campaign, error: campaignError } = await supabase
      .from("marketing_campaigns")
      .select("id, campaign_name, campaign_type, budget_spent, budget_total, status")
      .eq("id", marketingCampaignId)
      .eq("brokerage_id", brokerageId)
      .maybeSingle()

    if (campaignError || !campaign) {
      return { success: false, error: "Campaign not found" }
    }

    const campaignType = campaign.campaign_type

    // ── SPEND: DERIVED WHERE A LEDGER EXISTS, STORED ONLY WHERE NONE DOES ────
    // (§2/§6, 2026-09-02). This used to be `totalSpend = budget_spent ?? 0` for
    // every channel — a HAND-ENTERED figure on marketing_campaigns (its only
    // writers are the two create paths, app/actions/marketing-studio.ts:235 and
    // lib/kernel/marketing.ts:1534, both writing a literal 0; nothing in the
    // tree ever updates it from a ledger) — while the channel rollup below
    // DERIVES cost for the same money: ad = each ad campaign's newest ad_performance reading (lib/kernel/ads.ts
    // totalNewestAdReadings — wave 159 round QZ, lane XG; it was Σ over every snapshot), direct_mail
    // = Σ per_piece_cost × pieces_mailed. So a campaign's own row and the
    // channel it belongs to could disagree about what it cost and nothing said
    // so: cost_per_lead and roi_percentage were computed over a number the
    // ledger contradicted.
    //
    // THE CHOICE, with the consumer as evidence: campaign_roi.total_spend is
    // rendered as "Spend" per row and summed into the "Total Spend" card on
    // app/dashboard/campaigns/roi/roi-dashboard-client.tsx:266,:524 — ONE
    // figure, unlabelled as to source — and lib/kernel/reporting.ts:614-639
    // already renders total_spend and budget_spent SIDE BY SIDE as two fields
    // (plus budget_utilization off the stored one). So the dashboard gets the
    // derived figure where one exists, and the report is the surface that shows
    // both, each under its own name. Rule:
    //   · ad, direct_mail → DERIVED from the same ledgers the channel rollup
    //     reads (spendSource "derived"); the stored budget_spent is compared
    //     against it and a disagreement is LOGGED and RETURNED, never hidden.
    //   · social, newsletter, podcast, video → STORED budget_spent, because no
    //     spend source exists for them in the live schema (adjudicated at the
    //     channel rollup's revenue step below — a MISSING LEDGER, not a bug
    //     here). spendSource "stored" says so. No spend is invented for them.
    // campaign_roi has no column for the source or the disagreement
    // (scripts/schema-snapshot.ts:176), so both ride the return value and the
    // log; persisting them is a migration this lane does not write.
    const storedSpend = Number(campaign.budget_spent ?? 0)
    let derivedSpend: number | null = null
    let derivedSpendNote: string | null = null
    // Wave 152 (152B): a ledger that covers only part of the campaign (some mailings uncosted) is PARTIAL, and a lead
    // count that is a newsletter ESTIMATE is not a measured denominator — both make the cost ratios N/A.
    let spendPartial = false
    let leadsEstimated = false

    // ══════════════════════════════════════════════════════════════════════════
    // STEP 2: Aggregate performance data by campaign type
    // ══════════════════════════════════════════════════════════════════════════
    let totalLeads = 0
    let qualifiedLeads = 0
    let totalConversions = 0
    let mailResponseRows: number | undefined
    let mailAnonymousResponses: number | undefined

    // === SOCIAL campaigns ===
    if (campaignType === "social") {
      // Get social posts linked to this campaign.
      //
      // §1 repoint (2026-09-01): this branch used to demand
      // social_posts.kernel_event_id non-null — a column NO writer stamps
      // (lib/ads/ad-creator.ts:611 writes a literal null on ad_campaigns
      // "will be set by kernel event", and no kernel event ever sets either
      // table's copy) — so every social campaign structurally reported 0.
      // It also never filtered by campaign at all: any stamped post in the
      // brokerage would have counted toward every social campaign. The join
      // key that EXISTS is marketing_campaign_id — written by the video
      // distributor (lib/kernel/video.ts:916) and already read by the
      // sibling ROI rollup (lib/marketing/campaign-measurer.ts:60) and the
      // ad branch below (ad_campaigns.marketing_campaign_id). kernel_event_id
      // is no longer an open item — it RETIRED (m597, 2026-09-01): no
      // kernel_events table ever existed, no FK, no reader anywhere after this
      // repoint, and the one writer wrote a literal null. The durable event
      // link that DOES exist is lifecycle_events, written beside every publish
      // (app/actions/social-media-automation.ts:433, lib/ads/ad-creator.ts:626)
      // — a per-row stamp would just be a second spelling of that (§6). See
      // supabase/migrations/m597-kernel-event-id-five-copies-of-a-link-to-a-
      // table-that-does-not-exist.sql.
      const { data: socialPosts, error: socialPostsError } = await supabase
        .from("social_posts")
        .select("id")
        .eq("brokerage_id", brokerageId)
        .eq("marketing_campaign_id", marketingCampaignId)
      if (socialPostsError) {
        console.error("[ROI Calculator] social_posts read failed:", socialPostsError.message)
      }

      if (socialPosts && socialPosts.length > 0) {
        const postIds = socialPosts.map((p) => p.id)

        // Sum engagement metrics
        const { data: engagement } = await supabase
          .from("social_engagement_tracking")
          .select("clicks_count, leads_generated")
          .in("social_post_id", postIds)
          .eq("brokerage_id", brokerageId)

        if (engagement) {
          for (const e of engagement) {
            totalLeads += e.leads_generated ?? 0
          }
        }
      }
    }

    // === AD campaigns ===
    if (campaignType === "ad") {
      // Get ad campaigns linked to this marketing campaign. Both errors are now
      // READ (§3) — they were discarded, so a refused resolve was an honest-
      // looking zero. FAIL CLOSED like the other arms: the previous campaign_roi
      // row survives rather than a number nobody can stand behind.
      const { data: adCampaigns, error: adCampaignsError } = await supabase
        .from("ad_campaigns")
        .select("id")
        .eq("marketing_campaign_id", marketingCampaignId)
        .eq("brokerage_id", brokerageId)

      if (adCampaignsError) {
        console.error("[ROI Calculator] ad campaign resolve refused:", adCampaignsError.message)
        return { success: false, error: `ad campaign resolve refused: ${adCampaignsError.message}` }
      }

      if (adCampaigns && adCampaigns.length > 0) {
        const adCampaignIds = adCampaigns.map((a) => a.id)

        // The ad spend. `spend` was ALREADY SELECTED here and thrown away while
        // total_spend came from the hand-entered budget_spent — the ledger was
        // in hand and unused. It is the derived spend now.
        //
        // EACH AD CAMPAIGN'S NEWEST READING, added across the ad campaigns (wave
        // 159 round QZ, lane XG). Every ad_performance row is the platform's
        // last-30-days total as of its sync (lib/kernel/ads.ts, above
        // newestAdReadingPerCampaign), so Σ over every row counted the same
        // dollars once per 6-hour sync. The figure is therefore each campaign's
        // trailing 30 days as of its latest reading — a lifetime total is not
        // derivable from snapshots, and the note says which it is. Newest first,
        // so a row cap keeps the newest readings, never the oldest.
        const { data: adPerf, error: adPerfError } = await supabase
          .from("ad_performance")
          .select("id, ad_campaign_id, captured_at, spend, leads, conversions")
          .in("ad_campaign_id", adCampaignIds)
          .eq("brokerage_id", brokerageId)
          .order("captured_at", { ascending: false })

        if (adPerfError) {
          console.error("[ROI Calculator] ad_performance read refused:", adPerfError.message)
          return { success: false, error: `ad_performance read refused: ${adPerfError.message}` }
        }

        const { totalNewestAdReadings } = await import("@/lib/kernel/ads")
        // BROKERAGE MONEY ONLY (OI-W160-12): this is the brokerage's campaign ledger (lib/lead-assignment/paid-source-owner.ts).
        const { brokerageAdReadings } = await import("@/lib/lead-assignment/paid-source-owner")
        const ads = totalNewestAdReadings((await brokerageAdReadings(supabase, brokerageId, adPerf ?? [])).rows)
        totalLeads += ads.leads
        totalConversions += ads.conversions
        derivedSpend = ads.spend
        derivedSpendNote = `each ad campaign's newest ad_performance reading (its last 30 days as of ${ads.newestAt ? ads.newestAt.slice(0, 10) : "no reading"}): ${ads.campaigns} of ${adCampaignIds.length} ad campaign(s) have one, from ${ads.rowsRead} reading(s) read`
      } else {
        // No ad_campaigns child → the ledger exists but holds nothing for this
        // campaign: an HONEST ZERO, not "unknown". Stored budget_spent is not
        // consulted — a hand-typed figure for an ad campaign no ad ran under
        // is exactly the disagreement this block exists to surface.
        derivedSpend = 0
        derivedSpendNote = "no ad_campaigns rows under this campaign"
      }
    }

    // === DIRECT_MAIL campaigns ===
    if (campaignType === "direct_mail") {
      // THE FABRICATED NUMBER (fixed 2026-09-01). Every other arm scopes to the
      // campaign it claims to measure — social on marketing_campaign_id, ad on
      // ad_campaign_id — but this one read mail_response_tracking with NOTHING
      // but `.eq("brokerage_id", …)`. No campaign predicate at all. So EVERY
      // direct-mail campaign in a brokerage reported the SAME lead and
      // conversion count, cost_per_lead was total_spend divided by a
      // brokerage-wide response count, and any spend decision made on it was
      // made on a number that could not vary between campaigns.
      //
      // The join path is real and confirmed against scripts/schema-fk-map.ts:
      //   mail_response_tracking.campaign_id      → direct_mail_campaigns.id
      //   direct_mail_campaigns.marketing_campaign_id → marketing_campaigns.id
      // Resolved in TWO reads, not a bare embed: the resolve is tenant-anchored
      // on its own row, and both errors are DESTRUCTURED AND READ (§3 —
      // supabase-js RESOLVES refusals, so a discarded error degrades silently).
      const { data: mailCampaigns, error: mailCampaignsError } = await supabase
        .from("direct_mail_campaigns")
        // per_piece_cost / pieces_mailed: the SAME derivation the channel
        // rollup makes (spend = Σ per_piece_cost × pieces_mailed), now made at
        // campaign altitude too, so the two cannot disagree about this money.
        .select("id, per_piece_cost, pieces_mailed")
        .eq("marketing_campaign_id", marketingCampaignId)
        .eq("brokerage_id", brokerageId)

      if (mailCampaignsError) {
        // FAIL CLOSED (§4). A refused resolve must NEVER degrade back to the
        // brokerage-wide count — that is the exact defect this fix removes, and
        // "nobody checked" must not render as "checked and fine". Refusing here
        // also means the UPSERT below never lands a number nobody can stand
        // behind: the previous campaign_roi row survives, stale but honest.
        console.error(
          "[ROI Calculator] direct_mail campaign resolve refused:",
          mailCampaignsError.message
        )
        return {
          success: false,
          error: `direct_mail campaign resolve refused: ${mailCampaignsError.message}`,
        }
      }

      const mailCampaignIds = (mailCampaigns ?? []).map((c) => c.id)

      // ── DERIVE THE SPEND (same rule as the channel rollup) ─────────────────
      // A NULL per_piece_cost or pieces_mailed is "SPEND NOT RECORDED", never
      // $0. Costed children sum; uncosted ones are counted and published. If
      // NO child is costed the ledger has nothing to say and derivedSpend stays
      // null, so the stored budget_spent is used AND LABELLED as stored.
      {
        let mailSpend = 0
        let costed = 0
        let uncosted = 0
        for (const c of mailCampaigns ?? []) {
          const perPiece = c.per_piece_cost == null ? null : Number(c.per_piece_cost)
          const pieces = c.pieces_mailed == null ? null : Number(c.pieces_mailed)
          if (perPiece == null || pieces == null || !Number.isFinite(perPiece) || !Number.isFinite(pieces)) {
            uncosted++
            continue
          }
          mailSpend += perPiece * pieces
          costed++
        }
        if (costed > 0) {
          derivedSpend = mailSpend
          spendPartial = uncosted > 0
          derivedSpendNote =
            `Σ per_piece_cost × pieces_mailed over ${costed} costed direct_mail campaign(s)` +
            (uncosted > 0 ? `; ${uncosted} uncosted (spend NOT RECORDED, excluded — PARTIAL spend, ROI overstated)` : "")
        } else if (mailCampaignIds.length === 0) {
          derivedSpend = 0
          derivedSpendNote = "no direct_mail_campaigns rows under this campaign"
        } else {
          derivedSpendNote = `${uncosted} direct_mail campaign(s), none costed — spend NOT RECORDED, stored budget_spent used`
        }
      }

      // No direct-mail children → an HONEST ZERO. Not a brokerage-wide total.
      // (Skipping the read also avoids `.in("campaign_id", [])`, whose PostgREST
      // rendering is not worth relying on.)
      if (mailCampaignIds.length > 0) {
        const { data: mailResponses, error: mailResponsesError } = await supabase
          .from("mail_response_tracking")
          .select("id, response_type, contact_id, lead_id")
          .eq("brokerage_id", brokerageId)
          .in("campaign_id", mailCampaignIds)

        if (mailResponsesError) {
          console.error(
            "[ROI Calculator] mail_response_tracking read refused:",
            mailResponsesError.message
          )
          return {
            success: false,
            error: `mail_response_tracking read refused: ${mailResponsesError.message}`,
          }
        }

        // PER-PERSON, not per-row (wave 26 columns). Both writers —
        // app/actions/direct-mail.ts:652 and app/api/qr/scan/route.ts:170 —
        // stamp contact_id / lead_id on every response, and nothing read
        // them: this loop counted ROWS as LEADS, so one person who scanned a
        // postcard three times was three "leads" and cost_per_lead was a
        // third of the truth. A lead is a PERSON; the rows collapse onto the
        // person they name. The row count and the anonymous remainder are
        // published beside the number rather than folded into it.
        const { persons, converters, rows, anonymous } = collapseMailResponsesToPersons(mailResponses ?? [])
        totalLeads += persons
        totalConversions += converters
        mailResponseRows = rows
        mailAnonymousResponses = anonymous
        if (rows !== persons) {
          console.warn(
            `[ROI Calculator] campaign ${marketingCampaignId}: ${rows} mail response row(s) collapse onto ${persons} person(s) (${anonymous} anonymous, each counted once) — total_leads counts people.`
          )
        }
      }
    }

    // === NEWSLETTER campaigns ===
    if (campaignType === "newsletter") {
      // SAME DEFECT AS DIRECT MAIL, one channel over (fixed 2026-09-01):
      // newsletter_campaigns was filtered on brokerage_id ONLY, so every
      // newsletter campaign in a brokerage reported the identical estimated
      // lead count. The join key exists and is the same shape as everywhere
      // else — newsletter_campaigns.marketing_campaign_id (schema-fk-map :518).
      //   newsletter_scheduled_sends.newsletter_id → newsletter_campaigns.id
      //   newsletter_campaigns.marketing_campaign_id → marketing_campaigns.id
      const { data: newsletters, error: newslettersError } = await supabase
        .from("newsletter_campaigns")
        .select("id")
        .eq("marketing_campaign_id", marketingCampaignId)
        .eq("brokerage_id", brokerageId)

      if (newslettersError) {
        // FAIL CLOSED — a refused resolve must not degrade back to the
        // every-newsletter count this fix removes.
        console.error(
          "[ROI Calculator] newsletter campaign resolve refused:",
          newslettersError.message
        )
        return {
          success: false,
          error: `newsletter campaign resolve refused: ${newslettersError.message}`,
        }
      }

      const newsletterIds = (newsletters ?? []).map((n) => n.id)

      // No newsletters under this campaign → an HONEST ZERO.
      if (newsletterIds.length > 0) {
        const { data: sends, error: sendsError } = await supabase
          .from("newsletter_scheduled_sends")
          .select("recipient_count")
          // The tenant predicate was MISSING here entirely — the column exists
          // (schema-snapshot :441) and went unused, so the read leaned wholly on
          // the id list for its scoping.
          .eq("brokerage_id", brokerageId)
          .in("newsletter_id", newsletterIds)

        if (sendsError) {
          console.error(
            "[ROI Calculator] newsletter_scheduled_sends read refused:",
            sendsError.message
          )
          return {
            success: false,
            error: `newsletter_scheduled_sends read refused: ${sendsError.message}`,
          }
        }

        for (const s of sends ?? []) {
          totalLeads += Math.floor((s.recipient_count ?? 0) * NEWSLETTER_LEAD_RATE)
        }
        leadsEstimated = (sends ?? []).length > 0
      }
    }

    // === PODCAST campaigns ===
    if (campaignType === "podcast") {
      // THE JOIN KEY DOES EXIST — an earlier pass of this lane reported "no
      // campaign column on podcast_analytics_events, so no path", having looked
      // only at that one table. The path is two hops, exactly like direct mail:
      //   podcast_analytics_events.episode_id → podcast_episodes.id  (fk-map :577)
      //   podcast_episodes.marketing_campaign_id → marketing_campaigns.id (:582)
      // Before this, every podcast campaign in a brokerage reported the same
      // brokerage-wide CTA-click count.
      const { data: episodes, error: episodesError } = await supabase
        .from("podcast_episodes")
        .select("id")
        .eq("marketing_campaign_id", marketingCampaignId)
        .eq("brokerage_id", brokerageId)

      if (episodesError) {
        console.error("[ROI Calculator] podcast episode resolve refused:", episodesError.message)
        return {
          success: false,
          error: `podcast episode resolve refused: ${episodesError.message}`,
        }
      }

      const episodeIds = (episodes ?? []).map((e) => e.id)

      // No episodes under this campaign → an HONEST ZERO.
      if (episodeIds.length > 0) {
        const { data: podcastClicks, error: podcastClicksError } = await supabase
          .from("podcast_analytics_events")
          .select("id")
          .eq("brokerage_id", brokerageId)
          .eq("event_type", "cta_click")
          .in("episode_id", episodeIds)

        if (podcastClicksError) {
          console.error(
            "[ROI Calculator] podcast_analytics_events read refused:",
            podcastClicksError.message
          )
          return {
            success: false,
            error: `podcast_analytics_events read refused: ${podcastClicksError.message}`,
          }
        }

        totalLeads += (podcastClicks ?? []).length
      }
    }

    // === VIDEO campaigns ===
    if (campaignType === "video") {
      // THE JOIN KEY DOES EXIST, and it is better than the one an earlier pass
      // of this lane guessed at. That pass proposed
      // marketing_campaigns.source_video_project_id and called it
      // one-project-per-campaign; the real key runs the other way and is
      // many-to-one, so a campaign with several videos is measured whole:
      //   video_performance_tracking.video_project_id → ai_video_projects.id (fk-map :788)
      //   ai_video_projects.marketing_campaign_id → marketing_campaigns.id   (:188)
      // Only reads, and only tables this file already owns the ROI meaning of —
      // nothing under lib/video/** or remotion/** is touched.
      const { data: videoProjects, error: videoProjectsError } = await supabase
        .from("ai_video_projects")
        .select("id")
        .eq("marketing_campaign_id", marketingCampaignId)
        .eq("brokerage_id", brokerageId)

      if (videoProjectsError) {
        console.error("[ROI Calculator] video project resolve refused:", videoProjectsError.message)
        return {
          success: false,
          error: `video project resolve refused: ${videoProjectsError.message}`,
        }
      }

      const videoProjectIds = (videoProjects ?? []).map((p) => p.id)

      // No video projects under this campaign → an HONEST ZERO.
      if (videoProjectIds.length > 0) {
        const { data: videoPerf, error: videoPerfError } = await supabase
          .from("video_performance_tracking")
          .select("lead_conversions, unique_views")
          .eq("brokerage_id", brokerageId)
          .in("video_project_id", videoProjectIds)

        if (videoPerfError) {
          console.error(
            "[ROI Calculator] video_performance_tracking read refused:",
            videoPerfError.message
          )
          return {
            success: false,
            error: `video_performance_tracking read refused: ${videoPerfError.message}`,
          }
        }

        for (const v of videoPerf ?? []) {
          totalLeads += v.lead_conversions ?? 0
        }
      }
    }

    // ══════════════════════════════════════════════════════════════════════════
    // STEP 2b: Resolve the spend and SAY where it came from
    // ══════════════════════════════════════════════════════════════════════════
    const spendSource: "derived" | "stored" = derivedSpend != null ? "derived" : "stored"
    const totalSpend = derivedSpend ?? storedSpend
    // A stored figure that disagrees with its own ledger is the finding this
    // block exists for. It is a WARNING, not a refusal: the ledger wins, and the
    // person who typed budget_spent is told — the cron's success count does not
    // read this log, which is why it also rides the return value below.
    const spendDisagrees = derivedSpend != null && storedSpend !== derivedSpend
    if (spendDisagrees) {
      console.warn(
        `[ROI Calculator] campaign ${marketingCampaignId} (${campaignType}): stored marketing_campaigns.budget_spent=${storedSpend} ` +
        `≠ derived channel spend ${derivedSpend} (${derivedSpendNote}). total_spend uses the DERIVED figure; ` +
        `budget_spent is hand-entered and stale.`
      )
    }

    // ══════════════════════════════════════════════════════════════════════════
    // STEP 3: Calculate ROI metrics (wave 152, lane 152B — real outcomes only)
    // ══════════════════════════════════════════════════════════════════════════
    // The spend in the reader's vocabulary: a ledger figure is confirmed (or partial when some mailings carry no
    // cost, or none when the ledger holds nothing); with no ledger, a typed budget_spent is tenant_reported and a
    // 0 / missing one is UNKNOWN — the create paths write a literal 0, which is not a measured $0.
    const spendStatus: "confirmed" | "partial" | "tenant_reported" | "unknown" | "none" =
      derivedSpend != null ? (spendPartial ? "partial" : derivedSpend > 0 ? "confirmed" : "none")
      : storedSpend > 0 ? "tenant_reported" : "unknown"
    const recordedSpend = spendStatus === "unknown" ? null : totalSpend
    const spendComplete = spendStatus === "confirmed" || spendStatus === "tenant_reported"
    // qualified_leads: no qualification ledger is joined here — stored as NULL below (see the tombstone at the top).

    // REVENUE = earned commission on CLOSED deals this campaign sourced (its linear share of each), from the ROI
    // reader's loader. A credited closed deal whose commission is not finalized makes the figure NOT ESTABLISHED.
    const realized = await loadRealizedCampaignRevenue(supabase, brokerageId, [marketingCampaignId])
    if (!realized.ok) {
      // FAIL CLOSED: the previous row survives rather than a revenue nobody can stand behind.
      console.error("[ROI Calculator] realized revenue read refused:", realized.error)
      return { success: false, error: `realized revenue read refused: ${realized.error}` }
    }
    const mine = realized.byCampaign.get(marketingCampaignId)
    const totalRevenue: number | null = mine && mine.established ? mine.earnedCents / 100 : null

    // Cost metrics only over a COMPLETE spend and a MEASURED, non-zero count (a newsletter lead count is an estimate).
    const countable = spendComplete && totalSpend > 0
    const costPerLead = countable && !leadsEstimated && totalLeads > 0 ? totalSpend / totalLeads : null
    const costPerQualifiedLead = null
    const costPerConversion = countable && totalConversions > 0 ? totalSpend / totalConversions : null

    // The ONE formula (lib/intelligence/roi-ledger.ts realizedReturnOnMarketingSpend), as a percentage.
    const roiRatio = realizedReturnOnMarketingSpend({
      contributionCents: totalRevenue == null ? null : Math.round(totalRevenue * 100),
      spendCents: recordedSpend == null ? null : Math.round(recordedSpend * 100),
      spendStatus,
    })
    const roiPercentage = roiRatio.value == null ? null : roiRatio.value * 100

    // ══════════════════════════════════════════════════════════════════════════
    // STEP 4: UPSERT to campaign_roi (ON CONFLICT marketing_campaign_id)
    // ══════════════════════════════════════════════════════════════════════════
    const { error: upsertError } = await supabase.from("campaign_roi").upsert(
      {
        marketing_campaign_id: marketingCampaignId,
        brokerage_id: brokerageId,
        total_spend: recordedSpend,
        total_leads: totalLeads,
        qualified_leads: null,
        total_conversions: totalConversions,
        total_revenue: totalRevenue,
        cost_per_lead: costPerLead,
        cost_per_qualified_lead: costPerQualifiedLead,
        cost_per_conversion: costPerConversion,
        roi_percentage: roiPercentage,
        calculated_at: new Date().toISOString(),
      },
      {
        onConflict: "marketing_campaign_id",
      }
    )

    if (upsertError) {
      console.error("[ROI Calculator] Upsert error:", upsertError)
      return { success: false, error: upsertError.message }
    }

    // ══════════════════════════════════════════════════════════════════════════
    // STEP 5: Fire kernel event
    // ══════════════════════════════════════════════════════════════════════════
    await processKernelEvent({
      event: KernelEvent.CAMPAIGN_ROI_UPDATED,
      brokerageId,
      entityType: "marketing_campaign",
      entityId: marketingCampaignId,
    }).catch((err) => {
      console.error("[ROI Calculator] Event processing failed (non-blocking):", err)
    })

    return {
      success: true,
      roi: {
        total_spend: recordedSpend,
        total_leads: totalLeads,
        qualified_leads: null,
        total_conversions: totalConversions,
        total_revenue: totalRevenue,
        cost_per_lead: costPerLead,
        cost_per_qualified_lead: costPerQualifiedLead,
        cost_per_conversion: costPerConversion,
        roi_percentage: roiPercentage,
        spend_status: spendStatus,
        roi_na: roiRatio.na,
        spend_source: spendSource,
        stored_budget_spent: storedSpend,
        derived_channel_spend: derivedSpend,
        spend_disagrees: spendDisagrees,
        spend_note: derivedSpendNote,
        ...(mailResponseRows !== undefined
          ? { mail_response_rows: mailResponseRows, mail_anonymous_responses: mailAnonymousResponses ?? 0 }
          : {}),
      },
    }
  } catch (error: any) {
    console.error("[ROI Calculator] recalculateCampaignROI error:", error)
    return { success: false, error: error.message }
  }
}

/** The response types that mean a person RAISED A HAND, not merely looked.
 *  One spelling (§6) for both the campaign arm and the channel rollup. */
const MAIL_CONVERTING_RESPONSE_TYPES = new Set(["call", "form_submit", "appointment"])

/**
 * PURE (wave 26 columns) — collapse mail_response_tracking rows onto the
 * PEOPLE they name. A person is a contact_id, else a lead_id, else — when the
 * row names nobody — the row itself (nothing can merge two anonymous rows, so
 * each counts once and the count is returned as the blind spot).
 *
 *   persons    — distinct responders
 *   converters — distinct responders with at least one converting response
 *   rows       — the raw row count the old code reported as "leads"
 *   anonymous  — rows naming neither id (each is one of `persons`)
 */
// Module-private since 2026-09-08 — no importer outside this file (category B tranche).
function collapseMailResponsesToPersons(
  rows: Array<{ id?: string | null; response_type: string | null; contact_id?: string | null; lead_id?: string | null }>
): { persons: number; converters: number; rows: number; anonymous: number } {
  const seen = new Set<string>()
  const converted = new Set<string>()
  let anonymous = 0
  let anonIndex = 0
  for (const r of rows) {
    let key: string
    if (r.contact_id) key = `c:${r.contact_id}`
    else if (r.lead_id) key = `l:${r.lead_id}`
    else { key = `anon:${r.id ?? anonIndex++}`; anonymous++ }
    seen.add(key)
    if (r.response_type && MAIL_CONVERTING_RESPONSE_TYPES.has(r.response_type)) converted.add(key)
  }
  return { persons: seen.size, converters: converted.size, rows: rows.length, anonymous }
}

// ═══════════════════════════════════════════════════════════════════════════════
// 2. recalculateChannelPerformance — Aggregate by channel for date window
// ═══════════════════════════════════════════════════════════════════════════════

export async function recalculateChannelPerformance(
  brokerageId: string,
  windowStart: string, // YYYY-MM-DD
  windowEnd: string,   // YYYY-MM-DD
  useServiceClient = false,
  /** Proof seam (scripts/marketing-attribution-guard.ts): an injected client; production callers omit it. */
  client?: any,
): Promise<{
  success: boolean
  error?: string
  channels?: Array<{
    channel_type: string
    /** NULL when the channel has no spend ledger (unknown, never $0) — wave 152. */
    spend: number | null
    /** NULL when no ledger MEASURES this channel's leads (wave 155: newsletter) — unmeasured, never an estimate and never 0. */
    leads: number | null
    conversions: number
    /** Earned commission on deals closed in the window that this channel's campaigns sourced; NULL when not established. */
    revenue: number | null
    roi_percentage: number | null
  }>
  /**
   * WAVE 155 (lane 155J — owner R9; carries lane 155D Outside-lane 3): video is an ARTIFACT, not a channel. Its measured
   * outcomes are reported HERE, by artifact, and never as a channel_performance row: the leads it carried are already the
   * delivering channel's (an email / social / newsletter send), so a "video" channel row would count the same lead twice.
   */
  artifacts?: Array<{ artifact: string; leads: number; spend: null; note: string }>
}> {
  try {
    const supabase = (client as ReturnType<typeof createServiceClient> | undefined) ?? (useServiceClient ? createServiceClient() : await createClient())

    // THE WINDOW'S LAST DAY (integrator, wave 159 round QZ; lane XG CROSS-LANE 7). windowEnd is a calendar day (YYYY-MM-DD), and
    // a timestamp column compared with it reads midnight at the START of that day — `.lte(created_at, "2026-12-31")` dropped
    // everything on the 31st, so every channel lost the last day of each month (the cron passes the month's last day). The
    // reads below take everything BEFORE the next day. A full timestamp passed in is used as given.
    const windowEndBefore = /^\d{4}-\d{2}-\d{2}$/.test(windowEnd)
      ? new Date(Date.parse(`${windowEnd}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
      : windowEnd

    // R9: "video" is NOT here (it was) — see `artifacts` below.
    const channelTypes = ["social", "newsletter", "direct_mail", "ad", "podcast"]
    const results: Array<{
      channel_type: string
      spend: number | null
      leads: number | null
      conversions: number
      revenue: number | null
      roi_percentage: number | null
    }> = []

    for (const channelType of channelTypes) {
      let spend = 0
      let leads = 0
      // Wave 155 (155J): false when no ledger measures this channel's leads (the stored value is then NULL, never a guess).
      let leadsMeasured = true
      let conversions = 0
      // Wave 152 (152B): the channel's cost in the reader's vocabulary. Only `ad` and `direct_mail` have a spend
      // ledger; every other channel's spend is UNKNOWN (stored NULL), never $0.
      let channelSpendStatus: "confirmed" | "partial" | "unknown" | "none" = "unknown"

      // ════════════════════════════════════════════════════════════════════════
      // Aggregate by channel type
      // ════════════════════════════════════════════════════════════════════════

      if (channelType === "social") {
        // NO SPEND SOURCE EXISTS: social_posts and social_engagement_tracking
        // carry no cost/spend/budget column (paid social lives on the `ad`
        // channel via ad_performance.spend). spend stays 0 → roi_percentage
        // stays null.
        const { data: engagement, error: engagementError } = await supabase
          .from("social_engagement_tracking")
          .select("clicks_count, leads_generated")
          .eq("brokerage_id", brokerageId)
          .gte("captured_at", windowStart)
          .lt("captured_at", windowEndBefore)

        if (engagementError) {
          console.error("[ROI Calculator] social_engagement_tracking read refused:", engagementError.message)
          return { success: false, error: `social_engagement_tracking read refused: ${engagementError.message}` }
        }
        for (const e of engagement ?? []) {
          leads += e.leads_generated ?? 0
        }
      }

      if (channelType === "ad") {
        // A TIME-WINDOWED reader (wave 159 round QZ, lane XG): it keeps the window's rows, and takes EACH CAMPAIGN'S NEWEST
        // reading inside the window (lib/kernel/ads.ts totalNewestAdReadings) — the platform's last 30 days as of that sync.
        // Adding every row in the window counted each campaign's same 30 days once per 6-hour sync. Blind spot: a snapshot's
        // 30 days do not line up with this window's dates; the newest one inside it is the closest reading there is.
        const { data: adPerf, error: adPerfError } = await supabase
          .from("ad_performance")
          .select("id, ad_campaign_id, captured_at, spend, leads, conversions")
          .eq("brokerage_id", brokerageId)
          .gte("captured_at", windowStart)
          .lt("captured_at", windowEndBefore)
          .order("captured_at", { ascending: false })

        // §3: a refused read is not "no ads ran" (wave 152 — this error was discarded).
        if (adPerfError) {
          console.error("[ROI Calculator] ad_performance read refused:", adPerfError.message)
          return { success: false, error: `ad_performance read refused: ${adPerfError.message}` }
        }
        const { totalNewestAdReadings } = await import("@/lib/kernel/ads")
        const { brokerageAdReadings } = await import("@/lib/lead-assignment/paid-source-owner")
        const ads = totalNewestAdReadings((await brokerageAdReadings(supabase, brokerageId, adPerf ?? [])).rows)
        const unpriced = ads.unpriced
        spend += ads.spend
        leads += ads.leads
        conversions += ads.conversions
        channelSpendStatus = unpriced > 0 ? (spend > 0 ? "partial" : "unknown") : spend > 0 ? "confirmed" : "none"
      }

      if (channelType === "direct_mail") {
        // Same unscoped SHAPE as the campaign arm above, at a different
        // altitude. Here brokerage-wide IS the right denominator — this is a
        // CHANNEL rollup, not a campaign one — so the fix is not a campaign
        // predicate. It is the other two halves the campaign arm was missing:
        //   (a) ANCHOR ACROSS THE JOIN. A response row is counted only when its
        //       campaign_id resolves to a direct_mail_campaigns row owned by
        //       THIS brokerage, so a mis-stamped or cross-tenant
        //       mail_response_tracking.brokerage_id cannot inflate the channel.
        //   (b) READ THE ERRORS. Both reads used to discard theirs, and a
        //       refused read is byte-identical to a real zero — the channel
        //       would have reported "0 direct-mail leads" as a fact.
        // Blind spot published beside the number (§2): responses whose
        // campaign_id names no campaign of this brokerage are EXCLUDED and
        // counted. Both live writers (app/actions/direct-mail.ts:652,
        // app/api/qr/scan/route.ts:170) always stamp a real campaign_id, so
        // this count is expected to be 0 — a non-zero one is a finding.
        //
        // THE MISSING SPEND HALF (built 2026-09-01). Only the `ad` channel ever
        // accumulated spend, so direct_mail — like four other channels — always
        // computed `roi_percentage: null`: an ROI dashboard that structurally
        // could not show ROI. Direct mail is the one channel whose cost IS
        // recorded today, on the campaign row itself:
        //     spend = Σ per_piece_cost × pieces_mailed
        // DERIVED, never stored a second time (§6) — channel_performance.spend
        // is a rollup of the campaign rows, not a rival ledger.
        // A NULL per_piece_cost or pieces_mailed is "SPEND NOT RECORDED", NOT
        // zero: a zero denominator would mint an infinite or fabricated ROI out
        // of a campaign nobody costed. Those campaigns are excluded from spend
        // and COUNTED, and the count is published beside the number — a spend
        // that covers only part of the channel overstates its ROI, and the
        // reader has to be told which case they are looking at.
        // Placed in the window by `mailing_date` (when the money was spent);
        // a campaign with no mailing_date cannot be placed and is counted too.
        const { data: mailCampaigns, error: mailCampaignsError } = await supabase
          .from("direct_mail_campaigns")
          .select("id, per_piece_cost, pieces_mailed, mailing_date")
          .eq("brokerage_id", brokerageId)

        if (mailCampaignsError) {
          // FAIL CLOSED (§4): refuse rather than upsert a channel row derived
          // from an unanchored count. Channels already written this pass are
          // independent rows and stay correct.
          console.error(
            "[ROI Calculator] direct_mail campaign resolve refused:",
            mailCampaignsError.message
          )
          return {
            success: false,
            error: `direct_mail campaign resolve refused: ${mailCampaignsError.message}`,
          }
        }

        const ownedMailCampaigns = mailCampaigns ?? []
        const ownedMailCampaignIds = new Set(ownedMailCampaigns.map((c) => c.id as string))

        // ── DERIVE THE SPEND ────────────────────────────────────────────────
        let costedCampaigns = 0
        let uncostedInWindow = 0
        let undatedCampaigns = 0
        for (const c of ownedMailCampaigns) {
          const mailingDate = c.mailing_date as string | null
          if (!mailingDate) { undatedCampaigns++; continue }
          if (mailingDate < windowStart || mailingDate > windowEnd) continue
          const perPiece = c.per_piece_cost == null ? null : Number(c.per_piece_cost)
          const pieces = c.pieces_mailed == null ? null : Number(c.pieces_mailed)
          if (perPiece == null || pieces == null || !Number.isFinite(perPiece) || !Number.isFinite(pieces)) {
            uncostedInWindow++ // spend NOT RECORDED — never counted as 0
            continue
          }
          spend += perPiece * pieces
          costedCampaigns++
        }
        channelSpendStatus = uncostedInWindow > 0 || undatedCampaigns > 0 ? (spend > 0 ? "partial" : "unknown") : spend > 0 ? "confirmed" : "none"
        if (uncostedInWindow > 0 || undatedCampaigns > 0) {
          console.warn(
            `[ROI Calculator] direct_mail channel spend ${windowStart}..${windowEnd}: derived from ${costedCampaigns} campaign(s); ` +
            `${uncostedInWindow} in-window campaign(s) record no per_piece_cost/pieces_mailed (spend NOT RECORDED, excluded — not counted as $0), ` +
            `${undatedCampaigns} campaign(s) carry no mailing_date and could not be placed in the window. ` +
            `roi_percentage below is therefore computed over PARTIAL spend and overstates ROI for this channel.`
          )
        }

        const { data: mailResponses, error: mailResponsesError } = await supabase
          .from("mail_response_tracking")
          .select("id, response_type, campaign_id, contact_id, lead_id")
          .eq("brokerage_id", brokerageId)
          .gte("created_at", windowStart)
          .lt("created_at", windowEndBefore)

        if (mailResponsesError) {
          console.error(
            "[ROI Calculator] mail_response_tracking read refused:",
            mailResponsesError.message
          )
          return {
            success: false,
            error: `mail_response_tracking read refused: ${mailResponsesError.message}`,
          }
        }

        const rows = mailResponses ?? []
        const owned = rows.filter(
          (r) => r.campaign_id != null && ownedMailCampaignIds.has(r.campaign_id as string)
        )
        const orphaned = rows.length - owned.length
        if (orphaned > 0) {
          console.warn(
            `[ROI Calculator] direct_mail channel: ${orphaned} of ${rows.length} response rows in ${windowStart}..${windowEnd} name no direct_mail_campaigns row of brokerage ${brokerageId} — EXCLUDED from the channel count.`
          )
        }

        // PER-PERSON (wave 26 columns) — same collapse as the campaign arm:
        // channel_performance.leads is people who responded, not rows filed.
        // A person who responded to two campaigns in the window is one lead
        // of the CHANNEL (this is the channel rollup), and the row count is
        // published beside it.
        const collapsed = collapseMailResponsesToPersons(owned)
        leads += collapsed.persons
        conversions += collapsed.converters
        if (collapsed.rows !== collapsed.persons) {
          console.warn(
            `[ROI Calculator] direct_mail channel ${windowStart}..${windowEnd}: ${collapsed.rows} response row(s) collapse onto ${collapsed.persons} person(s) (${collapsed.anonymous} anonymous, each counted once) — leads counts people.`
          )
        }
      }

      if (channelType === "newsletter") {
        // THIS READ HAD NO TENANT PREDICATE AT ALL — not a campaign one, a
        // BROKERAGE one. Every other brokerage's scheduled sends were counted
        // into this brokerage's newsletter channel. The column exists
        // (schema-snapshot :441); it simply went unused. Fixed 2026-09-01.
        // NO SPEND SOURCE EXISTS for this channel: neither newsletter_campaigns
        // nor newsletter_scheduled_sends carries a cost/spend/budget column, so
        // spend stays 0 and roi_percentage stays null — honestly unknown, not
        // zero-cost. Building it needs a cost column, which is a migration.
        const { data: sends, error: sendsError } = await supabase
          .from("newsletter_scheduled_sends")
          .select("recipient_count")
          .eq("brokerage_id", brokerageId)
          .gte("scheduled_time", windowStart)
          .lt("scheduled_time", windowEndBefore)

        if (sendsError) {
          console.error("[ROI Calculator] newsletter_scheduled_sends read refused:", sendsError.message)
          return {
            success: false,
            error: `newsletter_scheduled_sends read refused: ${sendsError.message}`,
          }
        }

        // WAVE 155 (lane 155J — directive J4 "attribution is measured, never a model's estimate"): this rollup STORED
        // recipients × NEWSLETTER_LEAD_RATE as the channel's `leads` — an invented conversion count no ledger recorded,
        // read on the Channel Comparison tab as a measured number. No newsletter ledger records a lead, so the channel's
        // leads are UNMEASURED: stored NULL and shown "Unknown". (The campaign arm keeps its estimate, flagged
        // `leadsEstimated` and never summed with a measured count.) The read above still runs, so a refused read refuses.
        void (sends ?? []).length
        leadsMeasured = false
      }

      if (channelType === "podcast") {
        // NO SPEND SOURCE EXISTS: podcast_analytics_events and podcast_episodes
        // carry no cost/spend/budget column. spend stays 0 → roi_percentage
        // stays null. Unknown, not free.
        const { data: events, error: eventsError } = await supabase
          .from("podcast_analytics_events")
          .select("id")
          .eq("brokerage_id", brokerageId)
          .eq("event_type", "cta_click")
          .gte("created_at", windowStart)
          .lt("created_at", windowEndBefore)

        if (eventsError) {
          console.error("[ROI Calculator] podcast_analytics_events read refused:", eventsError.message)
          return { success: false, error: `podcast_analytics_events read refused: ${eventsError.message}` }
        }
        leads += (events ?? []).length
      }

      // Calculate revenue and ROI.
      // `spend > 0 ? … : null` is the honest half that was already here: a
      // channel whose cost is not recorded reports roi_percentage NULL, never a
      // number. Of the five channels only `ad` (ad_performance.spend) and now
      // `direct_mail` (per_piece_cost × pieces_mailed) have a spend source in
      // the live schema at all — social, newsletter and podcast have no
      // cost column on any table this rollup reads, so their ROI stays null by
      // construction until one is added. That is a MISSING LEDGER, not a bug in
      // this file.
      //
      // Wave 152 (152B): REVENUE is the earned commission on deals that CLOSED in this window and that this channel's
      // campaigns sourced (their linear share) — THE ROI reader's loader, not conversions × an average. NULL when a
      // credited closed deal's commission is not finalized. The return is the reader's ONE formula.
      const { data: typedCampaigns, error: typedError } = await supabase
        .from("marketing_campaigns")
        .select("id")
        .eq("brokerage_id", brokerageId)
        .eq("campaign_type", channelType)
      if (typedError) {
        console.error("[ROI Calculator] channel campaigns read refused:", typedError.message)
        return { success: false, error: `channel campaigns read refused: ${typedError.message}` }
      }
      const typedIds = (typedCampaigns ?? []).map((c: { id: string }) => c.id)
      let revenue: number | null = 0
      if (typedIds.length > 0) {
        const realized = await loadRealizedCampaignRevenue(supabase, brokerageId, typedIds, { sinceDay: windowStart, untilDay: windowEnd })
        if (!realized.ok) {
          console.error("[ROI Calculator] channel realized revenue read refused:", realized.error)
          return { success: false, error: `channel realized revenue read refused: ${realized.error}` }
        }
        const vals = [...realized.byCampaign.values()]
        revenue = vals.every((x) => x.established) ? vals.reduce((s, x) => s + x.earnedCents, 0) / 100 : null
      }
      const storedSpend: number | null = channelSpendStatus === "unknown" ? null : spend
      const roi = realizedReturnOnMarketingSpend({
        contributionCents: revenue == null ? null : Math.round(revenue * 100),
        spendCents: storedSpend == null ? null : Math.round(storedSpend * 100),
        spendStatus: channelSpendStatus,
      })
      const roiPercentage = roi.value == null ? null : roi.value * 100

      const storedLeads: number | null = leadsMeasured ? leads : null
      results.push({
        channel_type: channelType,
        spend: storedSpend,
        leads: storedLeads,
        conversions,
        revenue,
        roi_percentage: roiPercentage,
      })

      // ════════════════════════════════════════════════════════════════════════
      // UPSERT to channel_performance
      // (ON CONFLICT brokerage_id, channel_type, window_start, window_end)
      // ════════════════════════════════════════════════════════════════════════
      await sentinelWrite(supabase, supabase.from("channel_performance").upsert(
        {
          brokerage_id: brokerageId,
          channel_type: channelType,
          window_start: windowStart,
          window_end: windowEnd,
          spend: storedSpend,
          leads: storedLeads,
          conversions,
          revenue,
          roi_percentage: roiPercentage,
          calculated_at: new Date().toISOString(),
        },
        {
          onConflict: "brokerage_id,channel_type,window_start,window_end",
        }
      ), { table: "channel_performance", flow: "channel_performance_write", reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent" })
    }

    // ── R9: THE VIDEO ARTIFACT BREAKDOWN (was the "video" channel arm) ─────────────────────────────────────────────
    // RECONCILED (§6, 2026-09-02) — kept from the retired arm: video_performance_tracking.estimated_roi was a second
    // spelling of video ROI (lead_conversions × $500, no cost subtracted); it is no longer written or read anywhere.
    // NO SPEND SOURCE EXISTS: video_performance_tracking and ai_video_projects carry no cost column, so spend is null.
    const { data: videoPerf, error: videoPerfError } = await supabase
      .from("video_performance_tracking")
      .select("lead_conversions")
      .eq("brokerage_id", brokerageId)
      .gte("created_at", windowStart)
      .lt("created_at", windowEndBefore)
    if (videoPerfError) {
      console.error("[ROI Calculator] video_performance_tracking read refused:", videoPerfError.message)
      return { success: false, error: `video_performance_tracking read refused: ${videoPerfError.message}` }
    }
    const videoLeads = (videoPerf ?? []).reduce((n: number, v: { lead_conversions?: number | null }) => n + (v.lead_conversions ?? 0), 0)
    const artifacts = [{
      artifact: "video", leads: videoLeads, spend: null as null,
      note: "Video is an artifact, not a channel: these leads arrived through the email, social or newsletter send that delivered the video and are already counted on that channel — shown here as a breakdown, never added to a channel total. What the renders cost is not recorded.",
    }]

    return { success: true, channels: results, artifacts }
  } catch (error: any) {
    console.error("[ROI Calculator] recalculateChannelPerformance error:", error)
    return { success: false, error: error.message }
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// 3. getCampaignROIData — Read aggregated ROI data for dashboard
// ═══════════════════════════════════════════════════════════════════════════════

export async function getCampaignROIData(
  brokerageId: string,
  userId: string,
  filters?: {
    campaignType?: string
    status?: string
    agentUserId?: string
    dateFrom?: string
    dateTo?: string
  }
): Promise<{
  success: boolean
  error?: string
  campaigns?: any[]
  summary?: {
    total_spend: number
    total_leads: number
    total_conversions: number
    avg_roi_percentage: number | null
    best_channel: string | null
  }
}> {
  try {
    // ══════════════════════════════════════════════════════════════════════════
    // Kernel gate: canAccessFeature
    // ══════════════════════════════════════════════════════════════════════════
    const access = await mayUseFeature(userId, "campaign_roi_dashboard")
    if (!access.allowed) {
      return { success: false, error: access.reason ?? "Feature not available" }
    }

    const supabase = await createClient()

    // Build query for campaign_roi with marketing_campaigns join
    let query = supabase
      .from("campaign_roi")
      .select(`
        *,
        marketing_campaigns (
          id,
          campaign_name,
          campaign_type,
          status,
          agent_user_id,
          created_at
        )
      `)
      .eq("brokerage_id", brokerageId)
      .order("roi_percentage", { ascending: false, nullsFirst: false })

    // Apply filters via joined table
    if (filters?.campaignType) {
      query = query.eq("marketing_campaigns.campaign_type", filters.campaignType)
    }
    if (filters?.status) {
      query = query.eq("marketing_campaigns.status", filters.status)
    }
    if (filters?.agentUserId) {
      query = query.eq("marketing_campaigns.agent_user_id", filters.agentUserId)
    }

    const { data: campaigns, error: queryError } = await query

    if (queryError) {
      return { success: false, error: queryError.message }
    }

    // Calculate summary metrics
    let totalSpend = 0
    let totalLeads = 0
    let totalConversions = 0
    let roiSum = 0
    let roiCount = 0

    for (const c of campaigns || []) {
      totalSpend += c.total_spend ?? 0
      totalLeads += c.total_leads ?? 0
      totalConversions += c.total_conversions ?? 0
      if (c.roi_percentage !== null) {
        roiSum += c.roi_percentage
        roiCount++
      }
    }

    const avgRoiPercentage = roiCount > 0 ? roiSum / roiCount : null

    // Get best performing channel
    const { data: channelPerf } = await supabase
      .from("channel_performance")
      .select("channel_type, roi_percentage")
      .eq("brokerage_id", brokerageId)
      .order("roi_percentage", { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle()

    const bestChannel = channelPerf?.channel_type ?? null

    return {
      success: true,
      campaigns: campaigns || [],
      summary: {
        total_spend: totalSpend,
        total_leads: totalLeads,
        total_conversions: totalConversions,
        avg_roi_percentage: avgRoiPercentage,
        best_channel: bestChannel,
      },
    }
  } catch (error: any) {
    console.error("[ROI Calculator] getCampaignROIData error:", error)
    return { success: false, error: error.message }
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// 4. getChannelPerformanceData — Get channel comparison data
// ═══════════════════════════════════════════════════════════════════════════════

export async function getChannelPerformanceData(
  brokerageId: string,
  userId: string,
  windowStart?: string,
  windowEnd?: string
): Promise<{
  success: boolean
  error?: string
  channels?: any[]
}> {
  try {
    // Kernel gate
    const access = await mayUseFeature(userId, "campaign_roi_dashboard")
    if (!access.allowed) {
      return { success: false, error: access.reason ?? "Feature not available" }
    }

    const supabase = await createClient()

    let query = supabase
      .from("channel_performance")
      .select("*")
      .eq("brokerage_id", brokerageId)
      .order("roi_percentage", { ascending: false, nullsFirst: false })

    if (windowStart) {
      query = query.gte("window_start", windowStart)
    }
    if (windowEnd) {
      query = query.lte("window_end", windowEnd)
    }

    const { data: channels, error: queryError } = await query

    if (queryError) {
      return { success: false, error: queryError.message }
    }

    return { success: true, channels: channels || [] }
  } catch (error: any) {
    console.error("[ROI Calculator] getChannelPerformanceData error:", error)
    return { success: false, error: error.message }
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// 5. getTopCampaigns — Get leaderboard of top 5 campaigns by ROI
// ═══════════════════════════════════════════════════════════════════════════════

export async function getTopCampaigns(
  brokerageId: string,
  userId: string,
  limit = 5
): Promise<{
  success: boolean
  error?: string
  campaigns?: any[]
}> {
  try {
    const access = await mayUseFeature(userId, "campaign_roi_dashboard")
    if (!access.allowed) {
      return { success: false, error: access.reason ?? "Feature not available" }
    }

    const supabase = await createClient()

    const { data: campaigns, error: queryError } = await supabase
      .from("campaign_roi")
      .select(`
        *,
        marketing_campaigns (
          campaign_name,
          campaign_type
        )
      `)
      .eq("brokerage_id", brokerageId)
      .not("roi_percentage", "is", null)
      .gt("roi_percentage", 0)
      .order("roi_percentage", { ascending: false })
      .limit(limit)

    if (queryError) {
      return { success: false, error: queryError.message }
    }

    return { success: true, campaigns: campaigns || [] }
  } catch (error: any) {
    console.error("[ROI Calculator] getTopCampaigns error:", error)
    return { success: false, error: error.message }
  }
}
