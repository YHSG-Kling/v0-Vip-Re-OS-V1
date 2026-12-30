/**
 * lib/ads/launch-assembler.ts
 *
 * Wave 44 — the bridge from our data model to the provider ad payload at launch
 * time. Loads a campaign's approved creative + targeting + connected page/lead
 * form, and assembles the AdBuildInput that ad-payload.ts validates + turns into
 * the real Meta/Google objects. Used by the launch handler so an ad can't reach a
 * provider missing a required param (or violating Fair Housing).
 */
import { tagAdDestination } from "./ad-destination"
import { createServiceClient } from "@/lib/supabase/service"
import type { ActionContext } from "@/lib/kernel/action-ledger"
import type { AdBuildInput, AdObjective, VideoAdPackageSpec } from "./connectors/ad-payload"
import { verifyOnCameraReleases, onCameraSubjectsOf } from "@/lib/video/video-staging"
import { getConnector, loadConnectorCredential } from "./connectors/registry"
import { adCredentialPlatform, adOwnerOfCampaign } from "./connection-status"
import { adProviderSaysServing } from "./connectors/types"
// THE LAST DOOR BEFORE THE PLATFORM. The define doors gate the exclusion slot
// when it is written; this one gates it again on the way OUT, because the row
// can be reached by paths that are not those doors (a support-time SQL update, a
// future writer) and because this is the only place the ids become real Meta
// audiences. Same gate, not a second one (CLAUDE.md §6).
import {
  verifyExclusionSlot,
  excludedAudienceIdsIn,
  includedAudienceIdsIn,
  type ExclusionAudienceRow,
} from "./audience-exclusion"
// WAVE 148 (lane 148C — owner ruling 1: compliance checks audience SELECTION and DELIVERY). The TARGETED slot is re-gated here
// too, with the SAME selection gates the define / populate doors run (no second gate — CLAUDE.md §6), plus the platform policy
// the look-alike lane recorded as data (housing has no platform look-alike model).
import { assertAudienceSegmentationAllowed } from "@/lib/lead-governance/protected-class-signals"
import { assertAudiencePersonaBasis } from "./audience-persona-basis"
import { LOOKALIKE_AD_POLICY } from "@/lib/kernel/lookalike-research"

type DeliveryAudienceRow = ExclusionAudienceRow & { audience_type?: string | null }

/** PURE. Why one TARGETED audience may not be delivered to in a housing ad, or null. */
function deliveryRefusalFor(row: DeliveryAudienceRow, campaignLabel: string): string | null {
  const name = (row.audience_name ?? row.id).toString()
  const rule = row.source_rule as { type?: unknown } | null | undefined
  if (!LOOKALIKE_AD_POLICY.lookalike_model_available_for_housing && (row.audience_type === "lookalike" || rule?.type === "lookalike_seed")) {
    return `campaign "${campaignLabel}" targets the look-alike audience "${name}" — housing is a special ad category with no platform look-alike model (${LOOKALIKE_AD_POLICY.summary}); a similarity model can reproduce a protected-class skew the seed carried. Target a governed CRM audience or a location instead.`
  }
  try {
    assertAudienceSegmentationAllowed(rule, name)
    assertAudiencePersonaBasis(rule, name)
  } catch (e) {
    return `campaign "${campaignLabel}" cannot deliver to audience "${name}" — ${(e as Error).message}`
  }
  return null
}

export interface AssembleResult { ok: boolean; input?: AdBuildInput; error?: string }

/**
 * Build the provider AdBuildInput from a campaign: its newest APPROVED creative,
 * its targeting_config (locations + page_id + lead_form_id + audience), budget, and
 * objective. The connected ad-account/page come from targeting_config (set when the
 * campaign is created) + the platform connection.
 */
/** OI-W160-13 (owner: "the brokerage or team logo needs to be on all marketing"): a picture ad carries the team's logo for a
 *  team campaign or an agent on a team, else the brokerage's. With none on file the ad is held with this next step. */
export const ADD_LOGO_FIRST = "Add your logo (Settings, then Brand) before this ad can run: every picture ad carries your team's or brokerage's logo."
export async function adLogoFor(supabase: { from: (t: string) => any }, brokerageId: string, campaign: { team_id?: string | null; agent_user_id?: string | null }): Promise<string | null> {
  let teamId = campaign.team_id ?? null
  if (!teamId && campaign.agent_user_id) {
    const { data, error } = await supabase.from("agents").select("team_id").eq("user_id", campaign.agent_user_id).eq("brokerage_id", brokerageId).maybeSingle()
    // unread is not "no team": hold the ad rather than put the wrong logo on it
    if (error) { console.error("[ad-logo] the agent's team could not be read:", error.message); return null }
    teamId = (data as { team_id?: string | null } | null)?.team_id ?? null
  }
  const { resolveBrandContext } = await import("@/lib/branding/resolve-brand-context")
  return (await resolveBrandContext({ brokerageId, teamId })).visual.logoUrl
}

export async function assembleAdFromCampaign(
  campaignId: string, client?: ReturnType<typeof createServiceClient>,
): Promise<AssembleResult> {
  const supabase = client ?? createServiceClient()

  const { data: c } = await supabase
    .from("ad_campaigns")
    .select("id, brokerage_id, platform, objective, campaign_name, daily_budget, targeting_config, status, team_id, agent_user_id")
    .eq("id", campaignId).maybeSingle()
  const campaign = c as {
    id: string; brokerage_id: string; platform: string; objective: string; campaign_name: string
    daily_budget: number | null; targeting_config: Record<string, any> | null; team_id?: string | null; agent_user_id?: string | null
  } | null
  if (!campaign) return { ok: false, error: "campaign not found" }

  // Newest approved creative for this campaign (the one the human released).
  const { data: cr } = await supabase
    .from("ad_creative_variations")
    .select("headline, primary_text, description, call_to_action, media_asset_url, destination_url, source_marketing_asset_id")
    .eq("ad_campaign_id", campaignId).eq("approval_status", "approved")
    .order("updated_at", { ascending: false }).limit(1).maybeSingle()
  if (!cr) return { ok: false, error: "no approved creative" }
  const creative = cr as { headline: string | null; primary_text: string | null; description: string | null; call_to_action: string | null; media_asset_url: string | null; destination_url: string | null; source_marketing_asset_id?: string | null }

  // ── A VIDEO AD'S PACKAGE (wave 159, lane ZV) ───────────────────────────────
  // A creative packaged from a video beat sheet carries its placement set, partnership readiness and on-camera subjects on its
  // marketing asset (lib/ads/ad-creative-engine.ts packageVideoAdCreative). Read back here, tenant-pinned with the error READ,
  // and the release is RE-CHECKED at launch for PAID use — a release withdrawn after packaging stops the ad here.
  let videoAd: VideoAdPackageSpec | null = null
  if (creative.source_marketing_asset_id) {
    const { data: asset, error: assetErr } = await supabase
      .from("marketing_assets")
      .select("id, metadata")
      .eq("id", creative.source_marketing_asset_id).eq("brokerage_id", campaign.brokerage_id)
      .maybeSingle()
    if (assetErr) return { ok: false, error: `could not read this creative's media asset: ${assetErr.message}` }
    const pkg = ((asset as { metadata?: Record<string, any> | null } | null)?.metadata ?? {}).video_ad as Record<string, any> | undefined
    if (pkg && typeof pkg === "object") {
      // B5 (wave 159 round Z, lane ZRA): the stored subjects are read by the one parser (who attached each release, the person it
      // names) and the release is re-checked against the video the package was cut from (`video_id`, written at packaging).
      const subjects = onCameraSubjectsOf({ video_metadata: { on_camera_subjects: pkg.on_camera_subjects } }).subjects
      const releaseRequired = pkg.release_required === true || subjects.length > 0
      const release = releaseRequired ? await verifyOnCameraReleases(supabase, { brokerageId: campaign.brokerage_id, subjects, use: "paid", videoId: typeof pkg.video_id === "string" ? pkg.video_id : null }) : null
      // The partnership is RE-JUDGED here from what is on record — the partner's account and the date their permission was
      // recorded — by the one rule (lib/ads/connectors/ad-payload.ts partnershipReadiness); a stored `ready: true` alone is never trusted.
      const stored = (pkg.partnership ?? { mode: "none" }) as { mode?: string; partner_handle?: string | null; permission_recorded_at?: string | null }
      const { partnershipReadiness } = await import("./connectors/ad-payload")
      const partnership = partnershipReadiness({ mode: stored.mode === "partnership" || stored.mode === "whitelisted" ? stored.mode : "none", partnerHandle: stored.partner_handle ?? null, permissionRecordedAt: stored.permission_recorded_at ?? null })
      videoAd = {
        format: String(pkg.format ?? ""),
        placements: (Array.isArray(pkg.placements) ? pkg.placements : []).map((p: Record<string, any>) => ({
          ratio: String(p.ratio ?? ""), mediaUrl: p.media_url ?? null, thumbnailUrl: p.thumbnail_url ?? null,
          brokerageIdentified: p.brokerage_identified === true, disclosureShown: p.disclosure_shown === true,
        })),
        partnership: { mode: partnership.mode, ready: partnership.ready, reason: partnership.reason },
        onCameraRelease: { required: releaseRequired, coversPaid: release ? release.ok : true, reason: release && !release.ok ? release.reasons.join("; ") : null },
      }
    }
  }

  const picture = campaign.platform === "facebook" || campaign.platform === "instagram"
  const logoUrl = picture ? await adLogoFor(supabase, campaign.brokerage_id, campaign) : null
  if (picture && !logoUrl) return { ok: false, error: ADD_LOGO_FIRST }

  const tc = campaign.targeting_config ?? {}
  const locations = Array.isArray(tc.locations) ? tc.locations : []

  // ── THE TWO AUDIENCE SLOTS BECOME REAL PLATFORM AUDIENCES HERE ─────────────
  //
  // `custom_audience_ids` was declared on both TargetingConfigs and written as
  // `[]` by three writers with NO READER anywhere (CLAUDE.md §1). This is the
  // reader: our audience-row ids resolve to the platform's own audience ids and
  // reach the Meta payload. `excluded_audience_ids` is its new opposite, and it
  // is GATED before it resolves — an audience that may not suppress must not
  // reach the platform's Exclude field, and this is the last place to say so.
  const includedIds = includedAudienceIdsIn(tc)
  const excludedIds = excludedAudienceIdsIn(tc)

  const exclusionVerdict = await verifyExclusionSlot({
    supabase,
    brokerageId: campaign.brokerage_id,
    targeting: tc,
    campaignLabel: campaign.campaign_name,
  })
  if (!exclusionVerdict.ok) return { ok: false, error: exclusionVerdict.refusal }

  let audienceRows: ExclusionAudienceRow[] = []
  if (includedIds.length > 0 || excludedIds.length > 0) {
    // Tenant-scoped, and the error is READ: supabase-js RESOLVES refusals, so
    // `data ?? []` on an unread error would silently launch a campaign with none
    // of the audiences the operator chose (CLAUDE.md §3).
    const { data: auds, error: audErr } = await supabase
      .from("facebook_custom_audiences")
      .select("id, audience_name, external_audience_id, status, audience_type, source_rule")
      .eq("brokerage_id", campaign.brokerage_id)
      .in("id", [...includedIds, ...excludedIds])
    if (audErr) return { ok: false, error: `could not read this campaign's audiences: ${audErr.message}` }
    audienceRows = (auds ?? []) as ExclusionAudienceRow[]
  }

  // ── THE RAW PLATFORM AUDIENCE ID (148C) ─────────────────────────────────────
  // `targeting_config.audience_external_id` had a reader (below) and NO writer anywhere — a raw platform id that only a hand edit
  // could fill, and the one path onto the platform that no selection gate had ever seen (a Meta audience built in Ads Manager on
  // age or interests would ship through it). It is KEPT, and now it must resolve to a governed audience of THIS brokerage.
  const rawExternalId = typeof tc.audience_external_id === "string" && tc.audience_external_id.trim() ? tc.audience_external_id.trim() : null
  let rawAudienceRow: DeliveryAudienceRow | null = null
  if (rawExternalId) {
    const { data: hit, error: hitErr } = await supabase
      .from("facebook_custom_audiences")
      .select("id, audience_name, external_audience_id, status, audience_type, source_rule")
      .eq("brokerage_id", campaign.brokerage_id)
      .eq("external_audience_id", rawExternalId)
      .maybeSingle()
    if (hitErr) return { ok: false, error: `could not verify targeting_config.audience_external_id: ${hitErr.message}` }
    if (!hit) {
      return {
        ok: false,
        error:
          `targeting_config.audience_external_id "${rawExternalId}" is not a governed audience of this brokerage — a raw platform ` +
          `audience id is never delivered to, because nothing here checked who it selects (protected characteristics, proxies, ` +
          `look-alike models). Build or sync the audience in this product and target it by id.`,
      }
    }
    rawAudienceRow = hit as DeliveryAudienceRow
  }

  const externalOf = new Map<string, string | null>()
  const nameOf = new Map<string, string>()
  for (const a of audienceRows) {
    externalOf.set(a.id, a.external_audience_id ?? null)
    nameOf.set(a.id, (a.audience_name ?? a.id).toString())
  }

  /**
   * FAIL CLOSED ON AN UNRESOLVABLE AUDIENCE, in BOTH slots and for opposite
   * reasons. An include that silently vanishes delivers a campaign to the wrong
   * people; an EXCLUDE that silently vanishes delivers it to people the operator
   * declared must not receive it — and that second one is the failure this whole
   * lane exists to prevent, so neither may be dropped quietly.
   */
  const resolveSlot = (ids: string[], slot: string): { ok: true; ids: string[] } | { ok: false; error: string } => {
    const out: string[] = []
    for (const id of ids) {
      if (!externalOf.has(id)) {
        return { ok: false, error: `${slot} names audience ${id}, which does not exist in this brokerage` }
      }
      const ext = externalOf.get(id) ?? null
      if (!ext) {
        return {
          ok: false,
          error:
            `${slot} names audience "${nameOf.get(id) ?? id}", which has never synced to the platform ` +
            `(no external_audience_id), so the platform cannot apply it. Sync that audience first — ` +
            `launching without it would ${slot === "excluded_audience_ids"
              ? "show this ad to the very people the campaign says to suppress"
              : "deliver this campaign to a different set of people than the one chosen"}.`,
        }
      }
      out.push(ext)
    }
    return { ok: true, ids: out }
  }

  const includedExternal = resolveSlot(includedIds, "custom_audience_ids")
  if (!includedExternal.ok) return { ok: false, error: includedExternal.error }
  const excludedExternal = resolveSlot(excludedIds, "excluded_audience_ids")
  if (!excludedExternal.ok) return { ok: false, error: excludedExternal.error }

  // ── THE TARGETED SLOT IS GATED ON THE WAY OUT (148C) — selection re-checked at delivery ───────────────────────────────
  const rowById = new Map(audienceRows.map((r) => [r.id, r as DeliveryAudienceRow]))
  const targetedRows = [...includedIds.map((id) => rowById.get(id)).filter((r): r is DeliveryAudienceRow => !!r), ...(rawAudienceRow ? [rawAudienceRow] : [])]
  for (const row of targetedRows) {
    const refusal = deliveryRefusalFor(row, campaign.campaign_name)
    if (refusal) return { ok: false, error: refusal }
  }
  const inclusionGated = true

  // Google Search publishes what the person approved on the ad plan (lib/ads/ad-plan.ts): keywords, negatives, lines.
  const plan = campaign.platform === "google" && tc.ad_plan?.approved_at ? tc.ad_plan : null
  const input: AdBuildInput = {
    platform:       campaign.platform as AdBuildInput["platform"],
    objective:      (campaign.objective as AdObjective) ?? "leads",
    campaignName:   campaign.campaign_name,
    dailyBudgetUsd: Number(campaign.daily_budget ?? 0),
    pageId:         (tc.page_id as string | null) ?? null,
    leadFormId:     (tc.lead_form_id as string | null) ?? null,
    creative: {
      headline:       creative.headline,
      primaryText:    creative.primary_text,
      description:    creative.description,
      callToAction:   creative.call_to_action,
      mediaAssetUrl:  creative.media_asset_url,
      logoUrl,
      // tagged again at launch, so a stored or hand-typed link still routes the lead to whoever paid
      destinationUrl: tagAdDestination(creative.destination_url, campaignId, { utmSource: campaign.platform, utmMedium: campaign.platform === "google" ? "paid_search" : "paid_social" }),
      videoAd,
      ...(plan ? { headlines: plan.copy.headlines as string[], descriptions: plan.copy.descriptions as string[] } : {}),
    },
    targeting: {
      ...(plan ? { keywordGroups: plan.channel.groups, negativeKeywords: plan.channel.negatives } : {}),
      locations: locations.map((l: any) => ({ city: l.city, state: l.state, zip: l.zip, radiusMiles: l.radius_miles ?? l.radiusMiles })),
      audienceExternalId: (tc.audience_external_id as string | null) ?? null,
      audienceExternalIds: includedExternal.ids,
      excludedAudienceExternalIds: excludedExternal.ids,
      // THE ONLY PLACE THIS IS SET, and it is set from the verdict rather than
      // asserted: `validateAdReadiness` refuses an ad that carries excluded
      // audiences without it, so deleting the gate call above does not quietly
      // publish an ungoverned suppression — it makes the ad unlaunchable. The
      // simulator mutation-tests exactly that.
      exclusionGovernance: exclusionVerdict.ok ? "gated" : undefined,
      // Set from the delivery gate above (every targeted audience passed it) — validateAdReadiness refuses targeted audiences
      // without it, so removing the gate makes the ad unlaunchable rather than quietly ungoverned.
      inclusionGovernance: inclusionGated ? "gated" : undefined,
      // The operator's interests reach the validator so a protected-class / proxy interest (an automation's free-text
      // `ad_audience_prompt` lands here) is REFUSED in words instead of silently dropped by the payload builder.
      interests: Array.isArray(tc.interests) ? (tc.interests as unknown[]).filter((x): x is string => typeof x === "string") : undefined,
      // WAVE 148 (148Z): the age pair IS carried now that its three writers (lib/workflow/adapters/ad-campaign.ts,
      // lib/wizard-staging/content-staging.ts, the ads dashboard) default to 18–65+ — a stored narrowing is an operator's
      // intent to narrow a HOUSING audience, and validateAdReadiness refuses it in words instead of the Meta builder silently
      // widening it. income_percentile has no platform field and no validator arm; its writers no longer default a cut.
      ageMin: typeof tc.age_min === "number" ? tc.age_min : undefined,
      ageMax: typeof tc.age_max === "number" ? tc.age_max : undefined,
    },
    specialAdCategory: "HOUSING",
  }
  return { ok: true, input }
}

export interface PublishResult { published: number; failed: number }

/**
 * Publisher (async hop): for a brokerage's 'launching' campaigns that have an
 * assembled payload but no external id yet, call the connector to actually create
 * the PAUSED campaign on the platform and store the external id (status → live).
 * A provider failure keeps the campaign 'launching' and records the error (no fake
 * live state). Best-effort per campaign; credential-gated.
 */
export async function publishLaunchingCampaigns(
  brokerageId: string, client?: ReturnType<typeof createServiceClient>,
  /** WAVE 155 (155R8): who stated this publish when it is not the sweep (a model / inbound proposal states `trustClass`). */
  origin?: Pick<ActionContext, "trustClass" | "sink" | "cycle"> | null,
): Promise<PublishResult> {
  const supabase = client ?? createServiceClient()
  const { data: campaigns } = await supabase
    .from("ad_campaigns")
    .select("id, platform, targeting_config, agent_user_id, team_id")
    .eq("brokerage_id", brokerageId).eq("status", "launching")
  const list = (campaigns ?? []) as Array<{ id: string; platform: string; targeting_config: Record<string, any> | null; agent_user_id?: string | null; team_id?: string | null }>

  // WAVE 155 (lane 155R8, D 152) — THE ONE DECISION RECORD AT THE AD-BUDGET SINK: with something to publish, the pure sink rule
  // decides before any credential or provider call; the batch runs inside ledgerToolCall (claim → publish → settle on ONE row per
  // run; nothing to publish = no row, as before). The sweep's own trust is the tenant's: each row reached 'launching' through the
  // human launch gate. Round trips: claim + settle per non-empty run (refusal: 1 insert).
  // Created earlier and due to be switched on: its start date arrived, or a person pressed Try again.
  const { data: waiting, error: waitErr } = await supabase.from("ad_campaigns").select("id, platform, targeting_config, agent_user_id, team_id")
    .eq("brokerage_id", brokerageId).eq("status", "paused").in("targeting_config->>activation_step", ["due", "scheduled"])
  if (waitErr) console.error(`[ad-publish] waiting switch-ons could not be read: ${waitErr.message}`)
  for (const c of (waiting ?? []) as typeof list) {
    const connector = getConnector(c.platform)
    const cred = await loadConnectorCredential(brokerageId, adCredentialPlatform(c.platform), supabase, { credentialId: c.targeting_config?.payer?.credential_id, owner: adOwnerOfCampaign(c) })
    if (connector) await activateLaunched(supabase, brokerageId, c.id, connector, cred)
  }
  if (list.length === 0) return { published: 0, failed: 0 }
  const { ledgerToolCall, governanceRecord } = await import("@/lib/kernel/action-ledger")
  const trustClass = origin?.trustClass ?? "tenant_policy"
  const approvalBasis = origin?.sink?.verification?.kind === "authorized_human" ? "human_approval" : "policy_permitted"
  const run = await ledgerToolCall<PublishResult & { success: boolean }>({
    brokerageId, action: "ads.campaign.publish", channel: "ad_budget_sink", actor: { type: "system" }, subject: { type: "brokerage", id: brokerageId },
    riskClass: "FINANCIAL", systemSource: "ads_publish", cycle: origin?.cycle ?? null, trustClass, approvalBasis,
    dependencies: list.slice(0, 20).map((c) => ({ type: "ad_campaign", id: c.id, version: null })),
    sink: origin?.sink ?? null,
    detail: { campaigns: list.length, governance: governanceRecord({
      plane: "tool_boundary", verdict: "allow", scope: { brokerageId }, actor: { type: "system", id: null }, entity: { type: "brokerage", id: brokerageId, version: null },
      objective: "ads.campaign.publish", policyConstraints: ["sink rule (D 152): ad budget", "status 'launching' (the human launch gate)", "assembleAdFromCampaign payload", "loadConnectorCredential"],
      rationale: `paid ad publish at the sink; origin ${trustClass}`, trustClass, approvalBasis, verification: origin?.sink?.verification ?? null,
    }) },
  }, async () => {
  let published = 0, failed = 0
  const credCache = new Map<string, Awaited<ReturnType<typeof loadConnectorCredential>>>()
  for (const c of list) {
    const tc = c.targeting_config ?? {}
    if (tc.external_campaign_id) continue            // already published
    const structure = tc.assembled_ad as Record<string, unknown> | undefined
    if (!structure) continue                          // not assembled (shouldn't happen post-launch gate)
    const platform = adCredentialPlatform(c.platform)
    const connector = getConnector(c.platform)
    if (!connector) { failed++; continue }
    const paysFrom = { credentialId: c.targeting_config?.payer?.credential_id as string | undefined, owner: adOwnerOfCampaign(c) }
    const account = `${platform}:${paysFrom.credentialId ?? JSON.stringify(paysFrom.owner)}`
    if (!credCache.has(account)) credCache.set(account, await loadConnectorCredential(brokerageId, platform, supabase, paysFrom))
    const cred = credCache.get(account)
    if (!cred) { failed++; continue }

    const res = await connector.publishCampaign({ structure, cred })
    if (res.ok) {
      // The provider campaign now EXISTS (and can spend). A refused 'live' stamp
      // loses its external id, so the next run would publish it AGAIN — never silent.
      // WAVE 160 (lane F5): every object is created PAUSED, so "live" is what the provider READS BACK, never what was sent. The
      // campaign is recorded paused and awaiting activation; a launch a person approved is switched on below.
      const stamped = { ...tc, external_campaign_id: res.externalCampaignId ?? null, last_publish_error: null, provider_activation: "awaiting", activation_step: null, provider_activation_note: "Created on the ad platform. It is not running yet." }
      const { data: saved, error: liveErr } = await supabase.from("ad_campaigns").update({ status: "paused", targeting_config: stamped })
        .eq("id", c.id).eq("brokerage_id", brokerageId).eq("status", "launching").select("id")
      if (liveErr || !saved?.length) {
        console.error(`[ad-publish] campaign ${c.id} published as ${res.externalCampaignId ?? "?"} but the stamp was refused: ${liveErr?.message ?? "no row matched"}`)
        // nothing may run unrecorded
        if (res.externalCampaignId) await connector.pauseCampaign?.({ campaignExternalId: res.externalCampaignId, cred }).catch(() => null)
        failed++
        continue
      }
      if (res.externalCampaignId && (tc as { launch_approved_by?: string }).launch_approved_by) await activateLaunched(supabase, brokerageId, c.id, connector, cred)
      published++
      // THE VERSION THAT WENT OUT IS RECORDED (wave 146, lane 146E — ruling 9 / contract C4 version ledger): each
      // approved creative's copy is recorded against its final (published_via ads_<platform>, ref = the provider id).
      // Best-effort AFTER the provider accepted — a refused record is said, never silent, and never un-publishes.
      try {
        const { data: approved, error: apErr } = await supabase.from("ad_creative_variations").select("id, primary_text, updated_at")
          .eq("ad_campaign_id", c.id).eq("brokerage_id", brokerageId).eq("approval_status", "approved")
        if (apErr) console.error(`[ad-publish] campaign ${c.id}: approved creatives unreadable — publication not recorded: ${apErr.message}`)
        const { recordDoorPublication } = await import("@/lib/marketing/humanize-final")
        for (const cr of (approved ?? []) as Array<{ id: string; primary_text: string | null; updated_at: string | null }>) {
          if (!cr.primary_text?.trim()) continue
          const rec = await recordDoorPublication(supabase as never, { brokerageId, assetKind: "ad_creative", assetTable: "ad_creative_variations", assetId: cr.id, content: cr.primary_text, approvedBy: null, approvedAt: cr.updated_at, via: `ads_${c.platform}`, ref: res.externalCampaignId ?? null })
          if (!rec.ok) console.error(`[ad-publish] creative ${cr.id}: the published version was NOT recorded — ${rec.error}`)
        }
      } catch (e) {
        console.error(`[ad-publish] campaign ${c.id}: publication record threw — ${(e as Error)?.message ?? e}`)
      }
    } else {
      const { error: errStampErr } = await supabase.from("ad_campaigns").update({
        targeting_config: { ...tc, last_publish_error: res.error ?? "publish failed" },
      }).eq("id", c.id)
      if (errStampErr) console.error(`[ad-publish] campaign ${c.id} publish failed (${res.error ?? "?"}) and the error stamp was refused: ${errStampErr.message}`)
      failed++
    }
  }
  return { published, failed, success: failed === 0 || published > 0 }
  })
  return "published" in run ? { published: run.published, failed: run.failed } : { published: 0, failed: list.length }
}

/** The switch-on half (wave 160 F5): only a launch a person approved, only when what the platform holds matches the card, and
 *  'live' only on the platform's readback. */
async function activateLaunched(
  supabase: ReturnType<typeof createServiceClient>, brokerageId: string, campaignId: string,
  connector: NonNullable<ReturnType<typeof getConnector>>, cred: Awaited<ReturnType<typeof loadConnectorCredential>>,
): Promise<boolean> {
  // THE ROW AS IT IS NOW — never the copy read before the publish.
  const { data: fresh, error: freshErr } = await supabase.from("ad_campaigns")
    .select("id, platform, status, agent_user_id, team_id, daily_budget, lifetime_budget, start_date, end_date, targeting_config")
    .eq("id", campaignId).eq("brokerage_id", brokerageId).maybeSingle()
  const c = fresh as { id: string; platform: string; status: string; agent_user_id?: string | null; team_id?: string | null; daily_budget?: number | null; lifetime_budget?: number | null; start_date?: string | null; end_date?: string | null; targeting_config: Record<string, any> | null } | null
  if (freshErr || !c) { console.error(`[ad-publish] campaign ${campaignId}: not switched on, the row could not be read: ${freshErr?.message ?? "no row"}`); return false }
  const tc = c.targeting_config ?? {}
  if (c.status !== "paused" || tc.provider_activation !== "awaiting") return false
  if (!connector.activateCampaign || !tc.launch_approved_by) return false
  const external = String(tc.external_campaign_id)
  const step: string | null = tc.activation_step ?? null
  // Compare-and-set on the status AND the step read above.
  const write = async (from: string | null, status: "paused" | "live", patch: Record<string, unknown>): Promise<boolean> => {
    let q = supabase.from("ad_campaigns").update({ status, targeting_config: { ...tc, ...patch } })
      .eq("id", c.id).eq("brokerage_id", brokerageId).eq("status", "paused")
    q = from === null ? q.is("targeting_config->>activation_step", null) : q.eq("targeting_config->>activation_step", from)
    const { data, error } = await q.select("id")
    if (error || !data?.length) console.error(`[ad-publish] campaign ${c.id}: activation state not saved: ${error?.message ?? "no row matched"}`)
    return !error && !!data?.length
  }
  const hold = async (activation_step: string, note: string) => { await write(step, "paused", { activation_step, provider_activation_note: note }); return false }
  const notAllowed = await approverRefusal(supabase, brokerageId, c, tc)
  if (notAllowed) return hold("held", `Not switched on: ${notAllowed}.`)
  const { spendControlDifferences } = await import("./connectors/ad-payload")
  const differences = spendControlDifferences(c.platform, c, tc.assembled_ad)
  if (differences.length) return hold("held", `Not switched on: ${differences.join("; ")}. Make the two match (here, then Try again — or in the platform's ads manager and turn it on there).`)
  if (startsLater(c.start_date)) return write(step, "paused", { activation_step: "scheduled", provider_activation_note: `Created and waiting: it will be switched on on its start date, ${c.start_date}.` })
  if (!cred) return hold("failed", "It was created but not switched on: the ad account is not connected.")
  if (!(await write(step, "paused", { activation_step: "switching_on", provider_activation_note: "Being switched on." }))) return false
  const on = await connector.activateCampaign({ campaignExternalId: external, cred }).catch((e) => ({ ok: false as const, reason: (e as Error).message }))
  if (!on.ok) {
    // A switch-on can fail half way, so the platform is told to pause again.
    await connector.pauseCampaign?.({ campaignExternalId: external, cred }).catch(() => null)
    await write("switching_on", "paused", { activation_step: "failed", provider_activation_note: `It was created but could not be switched on, so it is not running: ${on.reason}` })
    return false
  }
  const st = connector.fetchStatus
    ? await connector.fetchStatus({ campaignExternalId: external, cred }).catch((e) => ({ ok: false as const, reason: (e as Error).message }))
    : { ok: false as const, reason: "no status readback" }
  const serving = st.ok && adProviderSaysServing(st.state)
  const saved = await write("switching_on", serving ? "live" : "paused", {
    activation_step: "requested", provider_status: st.ok ? { state: st.state, review: st.review, read_at: new Date().toISOString() } : { state: null, review: null, read_error: st.reason, read_at: new Date().toISOString() },
    provider_activation: serving ? null : "awaiting",
    provider_activation_note: serving ? null : c.platform === "google"
      ? "Switched on — waiting for Google's review. It shows Live here once Google reports it approved and running."
      : "Switched on. The platform has not reported it running yet (ads are usually reviewed first); it shows Live here once it does.",
  })
  // Someone paused it here while the platform was being told to switch on: theirs wins.
  if (!saved) await connector.pauseCampaign?.({ campaignExternalId: external, cred }).catch(() => null)
  return saved
}

const startsLater = (start: string | null | undefined) => !!start && start.slice(0, 10) > new Date().toISOString().slice(0, 10)

/** Why the recorded approver may no longer switch this on, or null. The same level rule as the launch, asked again now. */
async function approverRefusal(
  supabase: ReturnType<typeof createServiceClient>, brokerageId: string,
  c: { platform: string; agent_user_id?: string | null; team_id?: string | null; targeting_config: Record<string, any> | null }, tc: Record<string, any>,
): Promise<string | null> {
  const { adSpendAuthority } = await import("./ad-manager")
  const now = await adSpendAuthority(supabase, brokerageId, String(tc.launch_approved_by), c)
  if (!now.mayRelease) return now.reason ?? `only ${now.waitsFor} can release this spend`
  if (tc.payer && now.payer && (tc.payer.owner_type !== now.payer.owner_type || tc.payer.owner_id !== now.payer.owner_id)) return "who pays changed after it was approved"
  return null
}
