/**
 * lib/content-intel/performance-aggregator.ts
 *
 * Closes the loop on the content intelligence layer.
 *
 * Every time a topic seeds a generated asset (podcast script, newsletter
 * video, marketing plan item), the producer calls logTopicUses(). The daily
 * aggregator cron walks recent uses, looks up downstream engagement signals
 * for each asset (newsletter open/click rates, social_posts engagement,
 * podcast_episodes plays), and computes a rolling performance_score for
 * each topic — capped at 0..30 so the bonus is meaningful but never
 * dominates the base engagement_score (which is 0..100).
 *
 * The picker (pickTopics) adds performance_score to the adjusted_score so
 * winning topics compound (next pick scores them higher) and flops decay
 * (their performance_score drops back to 0 over time).
 */
import "server-only"
import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { rowOwnerScope, applyRowOwnerScope, type RowOwnerScope } from "@/lib/kernel/tenant-scope"
import { createServiceClient } from "@/lib/supabase/service"

/** Why the platform owns a topic row with no brokerage_id (lib/kernel/tenant-scope.ts rowOwnerScope's named branch). */
const PLATFORM_TOPIC = "a platform topic (brokerage_id IS NULL) — shared by design; it keeps every tenant's same-tenant credit"
import { isCampaignPersona } from "@/lib/campaigns/contact-sources"
import {
  TOPIC_VIDEO_ASSET_TYPE, TOPIC_VIDEO_PERSONA_KEY, scoreTopicVideoPersona, type TopicVideoOutcome,
} from "@/lib/video/topic-video"

export type AssetType =
  | "podcast_episode"
  | "newsletter_video"
  | "newsletter_campaign"
  | "social_post"
  | "blog_post"
  | "marketing_plan_item"
  // Wave 82C — the TS union had drifted from the live CHECK
  // (scripts/check-vocabularies.ts content_topic_uses.asset_type): both literals
  // below were already storable and already written (manager-signals.ts writes
  // situational_reel; farm mail writes direct_mail_postcard) but not typeable.
  | "situational_reel"
  | "direct_mail_postcard"
  // Wave 145 (lane 145G, contract C5): a streaming-TV spot made from an APPROVED topic claims it (lib/marketing/ctv-lane.ts);
  // the live CHECK gains the value in m866 (written, not applied — the integrator applies and regenerates the vocabulary cache).
  | "ctv_ad"

/**
 * Log that a topic was used to seed an asset. The producer calls this
 * AFTER the asset is created so asset_id is available. Returns the refusal
 * (wave 145, lane 145G) so a caller that must REPORT a lost claim can — the
 * console line stays for the fire-and-forget callers that ignore the result.
 */
export async function logTopicUses(args: {
  topicIds:     string[]
  brokerageId:  string
  assetType:    AssetType
  assetId?:     string | null
  /** agents.id of the claimant (m357). The office claim says WHO took the
   *  topic, so a broker can see which of their agents covered it. */
  agentId?:     string | null
}): Promise<{ error: string | null }> {
  if (args.topicIds.length === 0) return { error: null }
  const svc = createServiceClient()
  const rows = args.topicIds.map((topic_id) => ({
    topic_id,
    brokerage_id: args.brokerageId,
    asset_type:   args.assetType,
    asset_id:     args.assetId ?? null,
    agent_id:     args.agentId ?? null,
  }))
  // supabase-js RESOLVES a rejected insert rather than throwing, so the old
  // try/catch here could never fire — a failed claim was indistinguishable from
  // a successful one, and a lost claim is exactly how two agents in one office
  // end up writing the same article.
  const { error } = await svc.from("content_topic_uses").insert(rows)
  if (error) {
    console.error("[performance-aggregator] logTopicUses insert failed — topic claim NOT recorded:", error.message)
    return { error: error.message ?? "content_topic_uses insert refused" }
  }
  return { error: null }
}

/**
 * Aggregator — called by the daily cron. For each topic that's been used
 * in the last 30 days, computes a 0..30 score based on the engagement
 * signals from the assets it seeded. Writes back to
 * content_topic_bank.performance_score.
 *
 * Scoring heuristic (per topic):
 *   newsletter open rate  → up to 8 points
 *   newsletter click rate → up to 8 points
 *   social_posts likes+comments+shares (log-compressed) → up to 8 points
 *   podcast play_count (when wired) → up to 6 points
 * Total capped at 30.
 *
 * Pre-fetches all signal data in ~5 batch queries instead of running
 * nested per-asset round-trips inside the per-topic loop (fix from the
 * code-review N+1 finding).
 */
export async function aggregatePerformance(): Promise<{ topics_updated: number; topic_video_persona?: TopicVideoPersonaPassResult }> {
  const svc = createServiceClient()
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString()

  const { data: uses } = await svc
    .from("content_topic_uses")
    .select("topic_id, asset_type, asset_id, brokerage_id")
    .gte("used_at", since)
    .limit(5000)

  if (!uses || uses.length === 0) return { topics_updated: 0 }

  // Group by topic for the scorer; also collect the union of asset IDs per
  // type so we can pre-fetch all signal data in ~5 batch queries (instead
  // of per-asset queries inside the per-topic loop).
  const topicToAssets = new Map<string, Array<{ asset_type: AssetType; asset_id: string | null; brokerage_id: string | null }>>()
  const newsletterCampaignAssetIds = new Set<string>()
  const newsletterVideoAssetIds    = new Set<string>()
  const socialPostAssetIds         = new Set<string>()
  const podcastEpisodeAssetIds     = new Set<string>()
  const directMailAssetIds         = new Set<string>()

  for (const u of uses as Array<{ topic_id: string; asset_type: AssetType; asset_id: string | null; brokerage_id: string | null }>) {
    const list = topicToAssets.get(u.topic_id) ?? []
    list.push({ asset_type: u.asset_type, asset_id: u.asset_id, brokerage_id: u.brokerage_id ?? null })
    topicToAssets.set(u.topic_id, list)
    if (!u.asset_id) continue
    if (u.asset_type === "newsletter_campaign") newsletterCampaignAssetIds.add(u.asset_id)
    if (u.asset_type === "newsletter_video")    newsletterVideoAssetIds.add(u.asset_id)
    if (u.asset_type === "social_post")         socialPostAssetIds.add(u.asset_id)
    if (u.asset_type === "podcast_episode")     podcastEpisodeAssetIds.add(u.asset_id)
    if (u.asset_type === "direct_mail_postcard") directMailAssetIds.add(u.asset_id)
  }

  // WAVE 159 (lane 159G — directive: "first-party tracking signals (… QR scans, email clicks) feed the pool as aggregate
  // signals"). WHAT WAS WRONG: lib/farm-mail/dispatch-farm-mail.ts logs every postcard's topic use (asset_id =
  // direct_mail_campaigns.id) "so the aggregator can attribute QR scans … back to the topic", and its header says "the existing
  // aggregator already covers it" — but no line here ever read qr_scan_events: a scan on a postcard never reached its topic
  // (a write with no reader — CLAUDE.md §1, BUILD the missing half). NOW: the postcard's minted QR (direct_mail_campaigns
  // .qr_code_id) → its scans, counted as DISTINCT visitors (visitor_key), bot traffic excluded, each scan pinned to the
  // campaign's own tenant. Counts only — never who scanned.
  // A postcard counts for a topic only when the use row and the campaign belong to the SAME tenant (qrCampaignTenant).
  const qrCampaignTenant = new Map<string, string | null>()
  const qrVisitorsByCampaign = await distinctQrVisitorsByCampaign(svc, [...directMailAssetIds], qrCampaignTenant)

  // Batch-resolve newsletter_video ledger rows → their campaign IDs in
  // ONE query, then merge with the direct newsletter_campaign asset IDs.
  // WAVE 159 (159G, security pass): every asset's OWN tenant is read beside its signal (assetTenant, keyed "<kind>:<id>"), and
  // the scorer credits a topic only through a use row of that SAME tenant — the rule the QR signal above already follows. Before,
  // a use row of tenant B naming tenant A's newsletter or post earned B's topic A's open / click rates and engagement. Each read's
  // error is READ: a refused read is logged and credits nothing (never an invented figure).
  const assetTenant = new Map<string, string | null>()
  let videoLedgerToCampaign = new Map<string, string>()
  if (newsletterVideoAssetIds.size > 0) {
    try {
      const { data: ledgers, error: ledgerErr } = await svc.from("newsletter_video_renders")
        .select("id, newsletter_campaign_id, brokerage_id")
        .in("id", Array.from(newsletterVideoAssetIds))
      if (ledgerErr) console.error("[performance-aggregator] newsletter_video_renders read refused — no video credit this run:", ledgerErr.message)
      for (const r of (ledgers ?? []) as Array<{ id: string; newsletter_campaign_id: string | null; brokerage_id: string | null }>) {
        if (r.newsletter_campaign_id) videoLedgerToCampaign.set(r.id, r.newsletter_campaign_id)
        assetTenant.set(`newsletter_video:${r.id}`, r.brokerage_id ?? null)
      }
    } catch (e) {
      console.error("[performance-aggregator] newsletter_video_renders batch lookup failed:", (e as Error).message)
    }
  }

  // Pre-fetch newsletter_campaigns open/click rates for every campaign
  // we'll need (both direct asset references AND those resolved through
  // the video ledger).
  const allCampaignIds = new Set<string>([
    ...newsletterCampaignAssetIds,
    ...videoLedgerToCampaign.values(),
  ])
  const campaignRates = new Map<string, { open_rate: number; click_rate: number }>()
  if (allCampaignIds.size > 0) {
    try {
      const { data, error: campErr } = await svc.from("newsletter_campaigns")
        .select("id, open_rate, click_rate, brokerage_id")
        .in("id", Array.from(allCampaignIds))
      if (campErr) console.error("[performance-aggregator] newsletter_campaigns read refused — no newsletter credit this run:", campErr.message)
      for (const r of (data ?? []) as Array<{ id: string; open_rate: number | null; click_rate: number | null; brokerage_id: string | null }>) {
        campaignRates.set(r.id, { open_rate: r.open_rate ?? 0, click_rate: r.click_rate ?? 0 })
        assetTenant.set(`newsletter_campaign:${r.id}`, r.brokerage_id ?? null)
      }
    } catch (e) {
      console.error("[performance-aggregator] newsletter_campaigns batch lookup failed:", (e as Error).message)
    }
  }

  // Pre-fetch social_posts engagement.
  // Wave 34 — drift fix. The previous code read
  // social_posts.likes_count / comments_count / shares_count — columns
  // that DO NOT EXIST on the live schema. The canonical engagement
  // column is engagement_data jsonb with shape:
  //   { likes?: int, comments?: int, shares?: int, reactions?: int }
  // The signal had been silently returning zeros at runtime.
  const socialEngagement = new Map<string, number>()
  if (socialPostAssetIds.size > 0) {
    try {
      const { data, error: socialErr } = await svc.from("social_posts")
        .select("id, engagement_data, brokerage_id")
        .in("id", Array.from(socialPostAssetIds))
      if (socialErr) console.error("[performance-aggregator] social_posts read refused — no social credit this run:", socialErr.message)
      for (const r of (data ?? []) as Array<{ id: string; brokerage_id: string | null; engagement_data: { likes?: number | null; comments?: number | null; shares?: number | null; reactions?: number | null } | null }>) {
        const ed = r.engagement_data ?? {}
        const sum = (ed.likes ?? 0) + (ed.comments ?? 0) + (ed.shares ?? 0) + (ed.reactions ?? 0)
        socialEngagement.set(r.id, sum)
        assetTenant.set(`social_post:${r.id}`, r.brokerage_id ?? null)
      }
    } catch (e) {
      console.error("[performance-aggregator] social_posts batch lookup failed:", (e as Error).message)
    }
  }

  // Pre-fetch podcast plays.
  const podcastPlays = new Map<string, number>()
  if (podcastEpisodeAssetIds.size > 0) {
    try {
      // podcast_episodes has no play counter column yet — bucket at 0 (soft signal,
      // wired when a play_count exists).
      const { data } = await svc.from("podcast_episodes")
        .select("id")
        .in("id", Array.from(podcastEpisodeAssetIds))
      for (const r of (data ?? []) as Array<{ id: string }>) {
        podcastPlays.set(r.id, 0)
      }
    } catch (e) {
      console.error("[performance-aggregator] podcast_episodes batch lookup failed:", (e as Error).message)
    }
  }

  // WAVE 159 (159G, security pass): THE TOPIC'S OWN TENANT. A use row names a topic by id alone, so a use row of tenant B naming
  // tenant A's topic used to add B's (same-tenant) assets to A's score, and the score was written by id alone. Now each topic's
  // tenant is read once; a tenant's topic is scored only from that tenant's use rows and written under that tenant; a PLATFORM
  // topic (brokerage_id null) is shared by design and keeps every tenant's same-tenant credit. A refused read scores nothing
  // this pass (fail closed: no score is written from rows whose ownership was not read); a topic that is not found is skipped.
  // The owner is read through lib/kernel/tenant-scope.ts rowOwnerScope. It is a tenant, or the platform's own topic (brokerage_id
  // IS NULL, the named branch). A blank or missing value is REFUSED, so that topic is neither scored nor written. It never falls
  // through to the platform's rows.
  const topicOwner = new Map<string, { scope: RowOwnerScope } | { refused: string }>()
  const { data: topicRows, error: topicErr } = await svc.from("content_topic_bank").select("id, brokerage_id").in("id", Array.from(topicToAssets.keys()))
  if (topicErr) console.error("[performance-aggregator] content_topic_bank tenant read refused — no topic score written this pass:", topicErr.message)
  for (const r of (topicRows ?? []) as Array<{ id: string; brokerage_id?: unknown }>) {
    try { topicOwner.set(r.id, { scope: rowOwnerScope(r.brokerage_id, "performance-aggregator topic", PLATFORM_TOPIC) }) } catch (e) { topicOwner.set(r.id, { refused: (e as Error).message }) }
  }

  // Now score every topic — pure-data lookups against the pre-fetched maps.
  let updated = 0
  for (const [topicId, allAssets] of topicToAssets) {
    const held = topicErr ? undefined : topicOwner.get(topicId)
    if (!held) continue
    if ("refused" in held) { console.error(`[performance-aggregator] topic ${topicId} not scored — ${held.refused}`); continue }
    const owner = held.scope
    const assets = owner.kind === "tenant" ? allAssets.filter((a) => a.brokerage_id === owner.brokerageId) : allAssets
    const score = scoreTopicFromMaps(assets, {
      campaignRates,
      videoLedgerToCampaign,
      socialEngagement,
      podcastPlays,
      qrVisitorsByCampaign,
      qrCampaignTenant,
      assetTenant,
    })
    try {
      // The builder rides INSIDE sentinelWrite (which reads the error and ledgers a loss) — not bound to a name first, where the
      // refusal census cannot follow it into the wrapper.
      await sentinelWrite(svc, applyRowOwnerScope(svc.from("content_topic_bank")
        .update({ performance_score: Math.max(0, Math.min(30, Math.round(score))) })
        .eq("id", topicId), owner), { table: "content_topic_bank", flow: "content_topic_bank_write", reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent" })
      updated++
    } catch (e) {
      console.error(`[performance-aggregator] update score failed for topic ${topicId}:`, (e as Error).message)
    }
  }

  // Wave 23 — per-persona attribution. The global score above averages
  // engagement across all subscriber personas; this pass recomputes per
  // (topic, persona) from raw newsletter_sends ⨝ contacts so the picker
  // can rank topics differently when authoring persona-targeted sections.
  // Runs SECOND so the global update has already landed for cron observability.
  await aggregatePersonaPerformance(svc, since)
  // Wave 29 — extend per-(topic, persona) scoring to the blog channel.
  // Reads from blog_post_views + blog_post_share_clicks instead of
  // newsletter_sends because blog engagement is page views + share
  // clicks, not opens + clicks.
  await aggregateBlogPersonaPerformance(svc, since)
  // Wave 83 (lane 83F) — per-(topic, persona) scoring for autonomous TOPIC VIDEOS
  // (asset_type 'situational_reel'). Counted, so the cron's JSON says what it did.
  const topic_video_persona = await aggregateTopicVideoPersonaPerformance(svc, since)

  return { topics_updated: updated, topic_video_persona }
}

interface TopicVideoPersonaPassResult {
  uses: number
  projectsRead: number
  rowsWritten: number
  skipped: Record<string, number>
  refused: Record<string, string>
}

/**
 * Wave 83 (lane 83F) — per-(topic, persona) performance for autonomous topic videos.
 *
 * THE PERSONA is the one the runner spoke to (lib/video/topic-video-runner.ts stamps
 * it on the staged row: ai_video_projects.video_metadata[TOPIC_VIDEO_PERSONA_KEY]);
 * a topic video's viewers have no recipient lifecycle, so attribution is per VIDEO.
 * A row without the stamp is SKIPPED BY NAME — never guessed into a persona.
 * manager-signals' contact reels also claim situational_reel; since wave 84E they
 * stamp the SAME key in the SAME contact-persona vocabulary (lib/kernel/manager-signals.ts
 * claimSituationalReelTopic, normalised by topicPersonaOf), and are skipped only when
 * the contact has no persona. custom-video's office claims carry no stamp (no audience).
 *
 * THE OUTCOME is only what is really written for the project (see
 * lib/video/topic-video.ts TopicVideoOutcome): video_performance_tracking
 * (video_project_id), ai_video_projects.view_count (rpc increment), and
 * social_posts.engagement_data on the posts carrying the video_url.
 *
 * TENANT-SCOPED: every signal row must carry the SAME brokerage_id as the claim
 * (content_topic_uses.brokerage_id) — a project, tracking row or post from another
 * tenant is dropped and counted, never folded into this tenant's learning.
 *
 * Writes content_asset_persona_performance (asset_type 'situational_reel') with the
 * upsert .select()-ed and COUNTED; a refused read or write is recorded by name.
 */
async function aggregateTopicVideoPersonaPerformance(
  svc: ReturnType<typeof createServiceClient>,
  since: string,
): Promise<TopicVideoPersonaPassResult> {
  const out: TopicVideoPersonaPassResult = { uses: 0, projectsRead: 0, rowsWritten: 0, skipped: {}, refused: {} }
  const skip = (why: string, n = 1) => { out.skipped[why] = (out.skipped[why] ?? 0) + n }

  const { data: uses, error: usesErr } = await svc
    .from("content_topic_uses")
    .select("topic_id, asset_id, brokerage_id")
    .eq("asset_type", TOPIC_VIDEO_ASSET_TYPE)
    .gte("used_at", since)
    .not("asset_id", "is", null)
    .limit(5000)
  if (usesErr) { out.refused.content_topic_uses = usesErr.message; return out }
  const claims = (uses ?? []) as Array<{ topic_id: string; asset_id: string; brokerage_id: string }>
  out.uses = claims.length
  if (claims.length === 0) return out
  const projectIds = Array.from(new Set(claims.map((u) => u.asset_id)))

  // 1. The projects — tenant, persona stamp, public view counter, video_url.
  const { data: projects, error: projErr } = await svc
    .from("ai_video_projects")
    .select(`id, brokerage_id, video_url, view_count, persona:video_metadata->>${TOPIC_VIDEO_PERSONA_KEY}`)
    .in("id", projectIds)
  if (projErr) { out.refused.ai_video_projects = projErr.message; return out }
  type Project = { id: string; brokerage_id: string; video_url: string | null; view_count: number | null; persona: string | null }
  const projectById = new Map<string, Project>()
  for (const p of (projects ?? []) as Project[]) projectById.set(p.id, p)
  out.projectsRead = projectById.size

  // 2. Engagement tracking keyed by the project.
  const { data: tracking, error: trackErr } = await svc
    .from("video_performance_tracking")
    .select("video_project_id, brokerage_id, total_views, average_completion_rate, click_through_rate, lead_conversions")
    .in("video_project_id", projectIds)
  if (trackErr) out.refused.video_performance_tracking = trackErr.message
  type Tracking = { video_project_id: string; brokerage_id: string; total_views: number | null; average_completion_rate: number | null; click_through_rate: number | null; lead_conversions: number | null }
  const trackingByProject = new Map<string, Tracking[]>()
  for (const r of (tracking ?? []) as Tracking[]) {
    const p = projectById.get(r.video_project_id)
    if (!p || r.brokerage_id !== p.brokerage_id) { skip("tracking_other_tenant"); continue }
    trackingByProject.set(r.video_project_id, [...(trackingByProject.get(r.video_project_id) ?? []), r])
  }

  // 3. Social posts carrying the video (media_urls ⊇ video_url), same tenant only.
  const projectByUrl = new Map<string, Project>()
  for (const p of projectById.values()) if (p.video_url) projectByUrl.set(p.video_url, p)
  const socialByProject = new Map<string, number>()
  if (projectByUrl.size > 0) {
    const { data: posts, error: postErr } = await svc
      .from("social_posts")
      .select("brokerage_id, media_urls, engagement_data")
      .overlaps("media_urls", Array.from(projectByUrl.keys()))
      .limit(20000)
    if (postErr) out.refused.social_posts = postErr.message
    type Post = { brokerage_id: string; media_urls: string[] | null; engagement_data: { likes?: number | null; comments?: number | null; shares?: number | null; reactions?: number | null } | null }
    for (const post of (posts ?? []) as Post[]) {
      const ed = post.engagement_data ?? {}
      const sum = (ed.likes ?? 0) + (ed.comments ?? 0) + (ed.shares ?? 0) + (ed.reactions ?? 0)
      for (const url of post.media_urls ?? []) {
        const p = projectByUrl.get(url)
        if (!p) continue
        if (post.brokerage_id !== p.brokerage_id) { skip("social_post_other_tenant"); continue }
        socialByProject.set(p.id, (socialByProject.get(p.id) ?? 0) + sum)
      }
    }
  }

  // 4. Compose (topic × persona) from each claim's project outcome.
  const byTopicPersona = new Map<string, TopicVideoOutcome[]>()
  for (const u of claims) {
    const p = projectById.get(u.asset_id)
    if (!p) { skip("project_not_found"); continue }
    if (p.brokerage_id !== u.brokerage_id) { skip("project_other_tenant"); continue }
    const persona = (p.persona ?? "").trim()
    if (!persona || persona === "other" || !isCampaignPersona(persona)) { skip("no_persona_stamp"); continue }
    const rows = trackingByProject.get(p.id) ?? []
    const trackedViews = rows.reduce((s, r) => s + (r.total_views ?? 0), 0)
    const weighted = (pick: (r: Tracking) => number | null) => trackedViews > 0
      ? rows.reduce((s, r) => s + (pick(r) ?? 0) * (r.total_views ?? 0), 0) / trackedViews
      : 0
    const key = `${u.topic_id}|${persona}`
    byTopicPersona.set(key, [...(byTopicPersona.get(key) ?? []), {
      trackedViews,
      completionPct: weighted((r) => r.average_completion_rate),
      clickPct: weighted((r) => r.click_through_rate),
      leadConversions: rows.reduce((s, r) => s + (r.lead_conversions ?? 0), 0),
      publicViews: p.view_count ?? 0,
      socialEngagements: socialByProject.get(p.id) ?? 0,
    }])
  }

  const computedAt = new Date().toISOString()
  const upserts: Array<Record<string, unknown>> = []
  for (const [key, outcomes] of byTopicPersona) {
    const s = scoreTopicVideoPersona(outcomes)
    if (!s) { skip("below_min_samples"); continue }
    const [topic_id, persona] = key.split("|")
    upserts.push({
      topic_id,
      asset_type: TOPIC_VIDEO_ASSET_TYPE,
      persona,
      persona_open_rate: s.completionRate,
      persona_click_rate: s.clickRate,
      persona_samples_count: s.samples,
      performance_score: s.performanceScore,
      computed_at: computedAt,
    })
  }

  for (let i = 0; i < upserts.length; i += 200) {
    const { data: written, error: writeErr } = await svc.from("content_asset_persona_performance")
      .upsert(upserts.slice(i, i + 200), { onConflict: "topic_id,asset_type,persona" })
      .select("id")
    if (writeErr) { out.refused.content_asset_persona_performance = writeErr.message; continue }
    out.rowsWritten += (written ?? []).length
  }
  if (Object.keys(out.refused).length > 0) console.error("[performance-aggregator] topic-video persona pass refusals:", out.refused)
  return out
}

/**
 * Wave 29 — per-(topic, persona) performance for the blog channel.
 * Joins content_topic_uses (asset_type='blog_post') ⨝ blog_post_views
 * ⨝ contacts (when viewer_contact_id is set) AND honors viewer_persona_snapshot
 * (when the inbound URL carried a persona tag from a tagged newsletter/social link).
 *
 * Scoring shape mirrors the newsletter aggregator's headroom (cap 16 for
 * the channel) but the inputs are different:
 *   · view rate per persona — up to 8 points (proxy for the "open" signal)
 *   · share-click rate per persona — up to 8 points (the "online visibility"
 *     signal the user explicitly framed: an article worth sharing is
 *     stronger than an article merely viewed)
 *
 * MIN_SAMPLES floor still applies (≥5 views per persona) so noisy buckets
 * don't outrank reliable signal.
 */
async function aggregateBlogPersonaPerformance(
  svc: ReturnType<typeof createServiceClient>,
  since: string,
): Promise<void> {
  // 1. Topic uses with asset_type='blog_post' in window.
  const { data: uses } = await svc
    .from("content_topic_uses")
    .select("topic_id, asset_id")
    .eq("asset_type", "blog_post")
    .gte("used_at", since)
    .not("asset_id", "is", null)
    .limit(5000)
  if (!uses || uses.length === 0) return

  const topicToBlogs = new Map<string, Set<string>>()
  const allBlogIds   = new Set<string>()
  for (const u of uses as Array<{ topic_id: string; asset_id: string }>) {
    const set = topicToBlogs.get(u.topic_id) ?? new Set()
    set.add(u.asset_id)
    topicToBlogs.set(u.topic_id, set)
    allBlogIds.add(u.asset_id)
  }
  if (allBlogIds.size === 0) return

  // 2. Batch read views + share clicks for these posts. Persona attribution
  //    walks: viewer_contact_id → contact.contact_persona FIRST; falls back
  //    to viewer_persona_snapshot (URL tag) when contact_id is null.
  const [viewsR, sharesR] = await Promise.all([
    svc.from("blog_post_views")
      .select("blog_post_id, viewer_persona_snapshot, contact:contacts!blog_post_views_viewer_contact_id_fkey(contact_persona)")
      .in("blog_post_id", Array.from(allBlogIds))
      .limit(50000),
    svc.from("blog_post_share_clicks")
      .select("blog_post_id, viewer_persona_snapshot, contact:contacts!blog_post_share_clicks_viewer_contact_id_fkey(contact_persona)")
      .in("blog_post_id", Array.from(allBlogIds))
      .limit(20000),
  ])

  type Bucket = { views: number; shares: number }
  const blogPersonaStats = new Map<string, Bucket>()  // key: `${blog_post_id}|${persona}`

  const personaFor = (row: { viewer_persona_snapshot: string | null; contact?: { contact_persona?: string | null } | Array<{ contact_persona?: string | null }> | null }): string | null => {
    const c = Array.isArray(row.contact) ? row.contact[0] : row.contact
    const cp = (c?.contact_persona ?? "").trim()
    if (cp) return cp
    const tag = (row.viewer_persona_snapshot ?? "").trim()
    return tag || null
  }

  for (const v of (viewsR.data ?? []) as Array<{ blog_post_id: string; viewer_persona_snapshot: string | null; contact?: { contact_persona?: string | null } | Array<{ contact_persona?: string | null }> | null }>) {
    const persona = personaFor(v)
    if (!persona) continue
    const k = `${v.blog_post_id}|${persona}`
    const cur = blogPersonaStats.get(k) ?? { views: 0, shares: 0 }
    cur.views++
    blogPersonaStats.set(k, cur)
  }
  for (const s of (sharesR.data ?? []) as Array<{ blog_post_id: string; viewer_persona_snapshot: string | null; contact?: { contact_persona?: string | null } | Array<{ contact_persona?: string | null }> | null }>) {
    const persona = personaFor(s)
    if (!persona) continue
    const k = `${s.blog_post_id}|${persona}`
    const cur = blogPersonaStats.get(k) ?? { views: 0, shares: 0 }
    cur.shares++
    blogPersonaStats.set(k, cur)
  }

  // 3. Compose (topic × persona) — sum across all blogs the topic seeded.
  type Agg = { views: number; shares: number }
  const topicPersonaAgg = new Map<string, Agg>()
  for (const [topicId, blogIds] of topicToBlogs.entries()) {
    for (const bid of blogIds) {
      for (const [k, stats] of blogPersonaStats.entries()) {
        const [bucketBlogId, persona] = k.split("|")
        if (bucketBlogId !== bid) continue
        const aggKey = `${topicId}|${persona}`
        const cur = topicPersonaAgg.get(aggKey) ?? { views: 0, shares: 0 }
        cur.views  += stats.views
        cur.shares += stats.shares
        topicPersonaAgg.set(aggKey, cur)
      }
    }
  }

  // 4. Score + upsert. View ≥5 floor; share clicks contribute the
  //    "online visibility" signal at higher per-event weight (each share
  //    is worth ~3 views as engagement). Capped at 16 to match newsletter
  //    channel headroom in the m136 0..30 scale.
  const MIN_SAMPLES = 5
  const upserts: Array<{
    topic_id: string
    asset_type: "blog_post"
    persona: string
    persona_open_rate: number
    persona_click_rate: number
    persona_samples_count: number
    performance_score: number
  }> = []
  for (const [aggKey, agg] of topicPersonaAgg.entries()) {
    if (agg.views < MIN_SAMPLES) continue
    const [topicId, persona] = aggKey.split("|")
    // Engagement model: views are the denominator; share rate maps to the
    // click-equivalent. Normalize both to 0..100 percent for stable scoring.
    const viewRate  = Math.min(100, 100)  // every row IS a view, so view_rate is implicit; report 100 to keep schema parity
    const shareRate = agg.views > 0 ? Math.min(100, (agg.shares / agg.views) * 100) : 0
    const score = Math.round(
      Math.min(16, 4 + (shareRate / 100) * 12)  // 4-point floor for the view itself + up to 12 for share lift
    )
    upserts.push({
      topic_id:               topicId,
      asset_type:             "blog_post",
      persona,
      persona_open_rate:      viewRate,
      persona_click_rate:     Math.round(shareRate * 100) / 100,
      persona_samples_count:  agg.views,
      performance_score:      Math.max(0, Math.min(30, score)),
    })
  }

  if (upserts.length === 0) return
  try {
    for (let i = 0; i < upserts.length; i += 200) {
      const chunk = upserts.slice(i, i + 200).map((u) => ({ ...u, computed_at: new Date().toISOString() }))
      await sentinelWrite(svc, svc.from("content_asset_persona_performance")
        .upsert(chunk, { onConflict: "topic_id,asset_type,persona" }), { table: "content_asset_persona_performance", flow: "content_asset_persona_performance_write", reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent" })
    }
  } catch (e) {
    console.error("[performance-aggregator] blog persona perf upsert failed:", (e as Error).message)
  }
}

/**
 * Wave 23 — recompute (topic × persona) performance scores from raw
 * per-recipient newsletter_sends. Joins:
 *   content_topic_uses (topic_id, asset_id=campaign_id)
 *     ⨝ newsletter_sends (campaign_id → contact_id, opened_at, clicked_at)
 *     ⨝ contacts (id → contact_persona)
 * groups by (topic_id, persona), computes open + click rates from the
 * per-recipient outcomes, and upserts content_topic_persona_performance.
 *
 * Score shape mirrors the global score (cap 0..30) so the picker can use
 * either value uniformly. The persona-specific bonus comes from the
 * sample_count gate: persona scores with fewer than MIN_SAMPLES backing
 * are NOT written (returns 'noisy' bucket) — the picker falls back to
 * the global topic score for sparse personas.
 *
 * Only newsletter signals are folded in here. Podcast + social don't
 * attribute per-persona today (no recipient lifecycle), so those stay
 * in the global score only.
 */
async function aggregatePersonaPerformance(
  svc: ReturnType<typeof createServiceClient>,
  since: string,
): Promise<void> {
  // Pull all topic uses against newsletter_campaign assets in the window —
  // the only asset type we can persona-attribute through newsletter_sends.
  const { data: uses } = await svc
    .from("content_topic_uses")
    .select("topic_id, asset_id")
    .eq("asset_type", "newsletter_campaign")
    .gte("used_at", since)
    .not("asset_id", "is", null)
    .limit(5000)
  if (!uses || uses.length === 0) return

  // Map topic → set of campaign IDs that seeded it.
  const topicToCampaigns = new Map<string, Set<string>>()
  const allCampaignIds = new Set<string>()
  for (const u of uses as Array<{ topic_id: string; asset_id: string }>) {
    if (!u.asset_id) continue
    const set = topicToCampaigns.get(u.topic_id) ?? new Set()
    set.add(u.asset_id)
    topicToCampaigns.set(u.topic_id, set)
    allCampaignIds.add(u.asset_id)
  }
  if (allCampaignIds.size === 0) return

  // Pull all per-recipient sends for these campaigns in ONE query, joined
  // to contacts for the persona. The aggregator runs daily — one batch
  // join is fine; the WHERE clause keys on the indexed campaign_id.
  const { data: sends } = await svc
    .from("newsletter_sends")
    .select("campaign_id, contact_id, opened_at, clicked_at, contact:contacts!newsletter_sends_contact_id_fkey(contact_persona)")
    .in("campaign_id", Array.from(allCampaignIds))
    .limit(50000)
  if (!sends || sends.length === 0) return

  // Build (campaign_id × persona) → { sent, opened, clicked } buckets.
  type Bucket = { sent: number; opened: number; clicked: number }
  const campaignPersonaStats = new Map<string, Bucket>()  // key: `${campaign_id}|${persona}`
  for (const row of sends as Array<{
    campaign_id: string
    contact_id: string | null
    opened_at: string | null
    clicked_at: string | null
    contact?: { contact_persona?: string | null } | Array<{ contact_persona?: string | null }> | null
  }>) {
    const cobj = Array.isArray(row.contact) ? row.contact[0] : row.contact
    const persona = (cobj?.contact_persona ?? "").trim()
    if (!persona) continue  // unattributable; falls into the global score only
    const key = `${row.campaign_id}|${persona}`
    const cur = campaignPersonaStats.get(key) ?? { sent: 0, opened: 0, clicked: 0 }
    cur.sent++
    if (row.opened_at)  cur.opened++
    if (row.clicked_at) cur.clicked++
    campaignPersonaStats.set(key, cur)
  }

  // Compose (topic × persona) → aggregated rates by walking each topic's
  // campaign set and summing per persona across those campaigns.
  type TopicPersonaAgg = {
    sent: number
    opened: number
    clicked: number
  }
  const topicPersonaAgg = new Map<string, TopicPersonaAgg>()  // key: `${topic_id}|${persona}`
  const personasPerTopic = new Map<string, Set<string>>()
  for (const [topicId, campaignIds] of topicToCampaigns.entries()) {
    const personasSeen = new Set<string>()
    for (const cid of campaignIds) {
      // Walk every (campaign × persona) bucket whose campaign is in this set
      for (const [key, stats] of campaignPersonaStats.entries()) {
        const [bucketCampaignId, persona] = key.split("|")
        if (bucketCampaignId !== cid) continue
        personasSeen.add(persona)
        const aggKey = `${topicId}|${persona}`
        const cur = topicPersonaAgg.get(aggKey) ?? { sent: 0, opened: 0, clicked: 0 }
        cur.sent    += stats.sent
        cur.opened  += stats.opened
        cur.clicked += stats.clicked
        topicPersonaAgg.set(aggKey, cur)
      }
    }
    personasPerTopic.set(topicId, personasSeen)
  }

  // Score each (topic, persona). Same shape as the global scorer for
  // newsletter signals: open_rate × 8 / 100 + click_rate × 8 / 100, capped
  // at 16 (the newsletter signal headroom). Persona-only — no podcast/social.
  const MIN_SAMPLES = 5  // below this we treat the persona score as noise and skip the write
  const upserts: Array<{
    topic_id: string
    persona: string
    persona_open_rate: number
    persona_click_rate: number
    persona_samples_count: number
    performance_score: number
  }> = []
  for (const [aggKey, agg] of topicPersonaAgg.entries()) {
    if (agg.sent < MIN_SAMPLES) continue
    const [topicId, persona] = aggKey.split("|")
    const openRate  = agg.sent > 0 ? Math.min(100, (agg.opened  / agg.sent) * 100) : 0
    const clickRate = agg.sent > 0 ? Math.min(100, (agg.clicked / agg.sent) * 100) : 0
    const score = Math.round(
      Math.min(16, (openRate / 100) * 8 + (clickRate / 100) * 8)
    )
    upserts.push({
      topic_id: topicId,
      persona,
      persona_open_rate:     Math.round(openRate * 100) / 100,
      persona_click_rate:    Math.round(clickRate * 100) / 100,
      persona_samples_count: agg.sent,
      performance_score:     Math.max(0, Math.min(30, score)),
    })
  }

  if (upserts.length === 0) return

  try {
    // Supabase doesn't batch upsert + onConflict by ARRAY param in one call;
    // chunk in groups of 200 to stay under URL-length + payload limits.
    for (let i = 0; i < upserts.length; i += 200) {
      const chunk = upserts.slice(i, i + 200).map((u) => ({ ...u, computed_at: new Date().toISOString() }))
      // m136 — generalize to (topic_id, asset_type, persona). The newsletter
      // aggregator pass stamps asset_type='newsletter_campaign'; future
      // per-channel aggregators (listing-promo, podcast, …) write their
      // own asset_type so the same topic can carry distinct scores per
      // medium for the same persona.
      const stamped = chunk.map((u) => ({ ...u, asset_type: "newsletter_campaign" }))
      await sentinelWrite(svc, svc.from("content_asset_persona_performance")
        .upsert(stamped, { onConflict: "topic_id,asset_type,persona" }), { table: "content_asset_persona_performance", flow: "content_asset_persona_performance_write", reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent" })
    }
  } catch (e) {
    console.error("[performance-aggregator] persona perf upsert failed:", (e as Error).message)
  }
}

function scoreTopicFromMaps(
  assets: Array<{ asset_type: AssetType; asset_id: string | null; brokerage_id?: string | null }>,
  maps: {
    campaignRates:          Map<string, { open_rate: number; click_rate: number }>
    videoLedgerToCampaign:  Map<string, string>
    socialEngagement:       Map<string, number>
    podcastPlays:           Map<string, number>
    qrVisitorsByCampaign?:  Map<string, number>
    /** campaign id → its tenant; a use row of another tenant naming the campaign earns nothing (fail closed). */
    qrCampaignTenant?:      Map<string, string | null>
    /** "<asset_type>:<id>" → the asset's own tenant (newsletter campaign, newsletter video, social post). */
    assetTenant:            Map<string, string | null>
  },
): number {
  let score = 0
  // The SAME-TENANT rule for every asset kind: credit only through a use row whose tenant is the asset's own (an unread asset —
  // absent from the map — is never the same tenant, so it credits nothing).
  const sameTenant = (key: string, useTenant: string | null | undefined) => !!useTenant && maps.assetTenant.has(key) && maps.assetTenant.get(key) === useTenant

  // QR signals (wave 159, 159G) — distinct human visitors who scanned this topic's postcards; 100 distinct visitors → the cap.
  const mailIds = assets
    .filter((a) => a.asset_type === "direct_mail_postcard" && a.asset_id && maps.qrCampaignTenant?.get(a.asset_id) === (a.brokerage_id ?? null) && !!a.brokerage_id)
    .map((a) => a.asset_id as string)
  if (mailIds.length > 0 && maps.qrVisitorsByCampaign) {
    const total = mailIds.reduce((s, id) => s + (maps.qrVisitorsByCampaign!.get(id) ?? 0), 0)
    score += Math.min(8, 8 * Math.log10(total + 1) / 2)
  }

  // Newsletter signals — both direct campaign asset refs AND newsletter_video
  // ledger refs that resolve to a campaign.
  const campaignRatesForTopic: Array<{ open_rate: number; click_rate: number }> = []
  for (const a of assets) {
    if (!a.asset_id) continue
    if (a.asset_type === "newsletter_campaign") {
      const r = sameTenant(`newsletter_campaign:${a.asset_id}`, a.brokerage_id) ? maps.campaignRates.get(a.asset_id) : undefined
      if (r) campaignRatesForTopic.push(r)
    } else if (a.asset_type === "newsletter_video") {
      const campaignId = maps.videoLedgerToCampaign.get(a.asset_id)
      if (campaignId && sameTenant(`newsletter_video:${a.asset_id}`, a.brokerage_id) && sameTenant(`newsletter_campaign:${campaignId}`, a.brokerage_id)) {
        const r = maps.campaignRates.get(campaignId)
        if (r) campaignRatesForTopic.push(r)
      }
    }
  }
  if (campaignRatesForTopic.length > 0) {
    const avgOpen  = avg(campaignRatesForTopic.map((r) => r.open_rate))
    const avgClick = avg(campaignRatesForTopic.map((r) => r.click_rate))
    score += Math.min(8, (avgOpen  / 0.35) * 8)
    score += Math.min(8, (avgClick / 0.06) * 8)
  }

  // Social signals — sum across all this topic's social_post asset IDs.
  const socialIds = assets.filter((a) => a.asset_type === "social_post" && a.asset_id && sameTenant(`social_post:${a.asset_id}`, a.brokerage_id)).map((a) => a.asset_id as string)
  if (socialIds.length > 0) {
    const total = socialIds.reduce((s, id) => s + (maps.socialEngagement.get(id) ?? 0), 0)
    score += Math.min(8, 8 * Math.log10(total + 1) / 3)
  }

  // Podcast signals.
  const podcastIds = assets.filter((a) => a.asset_type === "podcast_episode" && a.asset_id).map((a) => a.asset_id as string)
  if (podcastIds.length > 0) {
    const total = podcastIds.reduce((s, id) => s + (maps.podcastPlays.get(id) ?? 0), 0)
    score += Math.min(6, 6 * Math.log10(total + 1) / 3)
  }

  return score
}

/**
 * WAVE 159 (159G): direct_mail_campaigns.id → DISTINCT non-bot QR visitors on that piece's minted code, every scan pinned to the
 * campaign's own tenant (a scan row of another tenant on the same code id is not counted). `tenantOut` receives each campaign's
 * tenant so the scorer credits a topic only through a use row of that same tenant. A refused read is LOGGED and counts
 * nothing (the topic simply earns no QR points this run) — never an invented figure. Module-private: its one caller is
 * aggregatePerformance above, and scripts/wave159-g-guard.ts §I proves it through that scheduled door.
 */
async function distinctQrVisitorsByCampaign(svc: { from: (t: string) => any }, campaignIds: readonly string[], tenantOut?: Map<string, string | null>): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  if (campaignIds.length === 0) return out
  const { data: camps, error: campErr } = await svc.from("direct_mail_campaigns").select("id, brokerage_id, qr_code_id").in("id", [...campaignIds])
  if (campErr) { console.error("[performance-aggregator] direct_mail_campaigns read refused — no QR attribution this run:", campErr.message); return out }
  const byCode = new Map<string, { id: string; brokerage_id: string | null }>()
  for (const c of (camps ?? []) as Array<{ id: string; brokerage_id: string | null; qr_code_id: string | null }>) {
    tenantOut?.set(c.id, c.brokerage_id)
    if (c.qr_code_id) byCode.set(c.qr_code_id, { id: c.id, brokerage_id: c.brokerage_id })
  }
  if (byCode.size === 0) return out
  const { data: scans, error: scanErr } = await svc.from("qr_scan_events").select("qr_code_id, brokerage_id, visitor_key, traffic_class").in("qr_code_id", [...byCode.keys()]).limit(20000)
  if (scanErr) { console.error("[performance-aggregator] qr_scan_events read refused — no QR attribution this run:", scanErr.message); return out }
  const visitors = new Map<string, Set<string>>()
  for (const s of (scans ?? []) as Array<{ qr_code_id: string | null; brokerage_id: string | null; visitor_key: string | null; traffic_class: string | null }>) {
    const camp = s.qr_code_id ? byCode.get(s.qr_code_id) : undefined
    if (!camp || !s.visitor_key || s.traffic_class === "bot" || s.brokerage_id !== camp.brokerage_id) continue
    const set = visitors.get(camp.id) ?? new Set<string>()
    set.add(s.visitor_key)
    visitors.set(camp.id, set)
  }
  for (const [id, set] of visitors) out.set(id, set.size)
  return out
}

function avg(nums: number[]): number {
  return nums.length === 0 ? 0 : nums.reduce((a, b) => a + b, 0) / nums.length
}
