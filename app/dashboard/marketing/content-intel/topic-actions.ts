"use server"
/**
 * app/dashboard/marketing/content-intel/topic-actions.ts — THE TOPIC BANK'S SESSION DOORS (wave 145, lane 145G).
 *
 * Every export is a public endpoint (CLAUDE.md §4): async, the tenant from the SESSION (getAgentContext), never a parameter.
 *   · listTopicIntelligenceAction — the tenant's intelligence + local-fact topics with the evidence ruling 22 requires (source,
 *     timestamp, accessible engagement evidence + its basis, confidence) and where each stands in the ONE approval queue;
 *   · publishCommunityVideoAction — the community / event video door (lib/video/community-video-publish.ts);
 *   · stageTopicTvSpotAction — contract C5: an APPROVED topic + its creative → the Ads Manager's TV staging (a DRAFT; the
 *     launch keeps its own approval) (lib/marketing/ctv-lane.ts).
 * The two doors are the operational admin roster's (TENANT_ADMIN_USER_TYPES — a public broadcast and a TV draft are tenant
 * decisions); the list is readable by any member of the tenant.
 */
import { getAgentContext } from "@/lib/identity/get-agent-context"
import { createServiceClient } from "@/lib/supabase/service"
import { TENANT_ADMIN_USER_TYPES, TENANT_COMMERCE_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"
import { toCanonicalRole } from "@/lib/security/types"

/**
 * WAVE 159 (lane 159A4): THE ROSTER IS A ROLE, NOT A REACH. TENANT_ADMIN_USER_TYPES admitted a team lead (and the compliance
 * officer) to put ANY agent's video on the brokerage's public channel or into a TV draft. The publisher's reach is now the ONE
 * list scope (lib/auth/agent-work-oversight.ts): write reach (canWrite), and the video's agent inside it; a video with no agent
 * is the brokerage's own and needs the tenant-wide scope. (The compliance officer's send takes the scoped, audited compliance
 * write below instead — OC-4; their TV-spot staging stays refused: it obligates spend.) Read tenant-pinned,
 * errors read, before the ledger claim, the stamp, the queue or the gateway. Not exported (every export is an endpoint).
 */
async function videoInPublisherReach(ctx: { userId: string; brokerageId: string; userType: string | null }, videoId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const svc = createServiceClient()
  const { data, error } = await svc.from("ai_video_projects").select("agent_id").eq("id", videoId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
  if (error) return { ok: false, error: "That video could not be read right now." }
  if (!data) return { ok: false, error: "That video is not one of this brokerage's." }
  const { resolveAgentWorkListScope, agentWorkInListScope } = await import("@/lib/auth/agent-work-oversight")
  const listed = await resolveAgentWorkListScope(svc, { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType })
  if (!listed.ok) return { ok: false, error: listed.error }
  const owner = (data as { agent_id?: string | null }).agent_id ?? null
  const inReach = listed.scope.canWrite && (listed.scope.kind === "tenant" || (!!owner && agentWorkInListScope(listed.scope, { agentId: owner })))
  return inReach ? { ok: true } : { ok: false, error: "That video belongs to an agent outside the teams or offices you oversee." }
}

interface TopicIntelligenceRow {
  id: string
  title: string
  angle: string | null
  sourceClass: string
  source: string
  observedAt: string | null
  engagementBasis: string
  engagement: Record<string, number>
  confidence: number | null
  feeds: string[]
  sourceUrl: string | null
  expiresAt: string | null
  ideaStatus: string | null
  tvStatus: string | null
  /** For a TV-suited topic: the ONLY claims a spot made from it may make (its facts, with source + date) — what the person
   *  approving the TV topic is approving (lib/marketing/ctv-lane.ts tvSpotBriefFromTopic). Null = not a TV topic. */
  tvClaims: string[] | null
}

export async function listTopicIntelligenceAction(): Promise<{ success: true; topics: TopicIntelligenceRow[] } | { success: false; error: string }> {
  try {
    const ctx = await getAgentContext()
    if (!ctx.brokerageId) return { success: false, error: "Not authenticated" }
    const svc = createServiceClient()
    const { data, error } = await svc.from("content_topic_bank")
      .select("id, topic_title, value_angle, categories, source_url, expires_at, scraped_at, raw_data")
      .eq("brokerage_id", ctx.brokerageId).overlaps("categories", ["topic_intelligence", "local_intel"])
      .gt("expires_at", new Date().toISOString()).order("scraped_at", { ascending: false }).limit(100)
    if (error) return { success: false, error: `The topic bank could not be read: ${error.message}` }
    const rows = (data ?? []) as Array<{ id: string; topic_title: string; value_angle: string | null; categories: string[] | null; source_url: string | null; expires_at: string | null; scraped_at: string | null; raw_data: Record<string, any> | null }>
    const { TOPIC_CAMPAIGN_IDEA_ITEM_TYPE } = await import("@/lib/content-intel/topic-intelligence")
    const { LOCAL_CAMPAIGN_IDEA_ITEM_TYPE } = await import("@/lib/content-intel/local-intel")
    const { CTV_TOPIC_ITEM_TYPE, topicSuitsTv, tvSpotBriefFromTopic } = await import("@/lib/marketing/ctv-lane")
    const status = new Map<string, { idea: string | null; tv: string | null }>()
    if (rows.length) {
      const { data: items, error: itemErr } = await svc.from("approval_items").select("item_id, item_type, status")
        .eq("brokerage_id", ctx.brokerageId).in("item_id", rows.map((r) => r.id)).in("item_type", [TOPIC_CAMPAIGN_IDEA_ITEM_TYPE, LOCAL_CAMPAIGN_IDEA_ITEM_TYPE, CTV_TOPIC_ITEM_TYPE])
      if (itemErr) return { success: false, error: `Approval states could not be read: ${itemErr.message}` }
      for (const i of (items ?? []) as Array<{ item_id: string; item_type: string; status: string | null }>) {
        const cur = status.get(i.item_id) ?? { idea: null, tv: null }
        if (i.item_type === CTV_TOPIC_ITEM_TYPE) cur.tv = i.status
        else cur.idea = i.status
        status.set(i.item_id, cur)
      }
    }
    return {
      success: true,
      topics: rows.map((r) => {
        const ev = (r.raw_data?.topic_evidence ?? null) as Record<string, any> | null
        const local = (r.raw_data?.local_fact ?? null) as Record<string, any> | null
        return {
          id: r.id, title: r.topic_title, angle: r.value_angle,
          sourceClass: String(ev?.source_class ?? (local ? `local_${String(local.kind ?? "fact")}` : "topic")),
          source: String(ev?.source ?? local?.publisher ?? local?.provider ?? "—"),
          observedAt: (ev?.observed_at as string | undefined) ?? r.scraped_at,
          engagementBasis: String(ev?.engagement?.basis ?? (local ? "none" : "—")),
          engagement: (ev?.engagement?.metrics ?? {}) as Record<string, number>,
          confidence: typeof ev?.confidence === "number" ? ev.confidence : typeof local?.confidence === "number" ? local.confidence : null,
          feeds: Array.isArray(ev?.feeds) ? (ev?.feeds as string[]) : [],
          sourceUrl: r.source_url, expiresAt: r.expires_at,
          ideaStatus: status.get(r.id)?.idea ?? null, tvStatus: status.get(r.id)?.tv ?? null,
          tvClaims: topicSuitsTv({ categories: r.categories, evidence: ev as never }) ? tvSpotBriefFromTopic({ title: r.topic_title, valueAngle: r.value_angle, evidence: ev as never }).claims : null,
        }
      }),
    }
  } catch (e) {
    return { success: false, error: (e as Error)?.message ?? "Failed to load the topic bank" }
  }
}

/**
 * THE COMPLIANCE OFFICER SENDS A CAMPAIGN (wave 159 resume, lane 159A4 — owner ruling OC-4: "Compliance officers may inspect,
 * correct, approve and send campaigns … within their granted tenant/office/deal scope, through recorded role-based writes with
 * version checks, immutable audit"). The publish door refused the compliance officer as a safe default (canWrite is false on
 * their tenant-wide READ scope). Their send now goes through lane 159A0's ONE compliance write (lib/auth/agent-work-oversight.ts
 * authorizeComplianceWrite / withComplianceWrite, act `send_campaign`): the video is placed by its agent's office inside the
 * officer's CURRENT grant, the version the officer confirmed must still be the row's, and the audit row is claimed before the
 * publish. A send without a version is the CONFIRM step: the record is placed in the grant first (no write, no audit row), then
 * the officer is shown what they are about to send and its version to confirm with. Not exported (every export is an endpoint).
 */
type PublishResult = { success: true; socialPostId: string; alreadyQueued: boolean } | { success: false; error: string; confirm?: { version: string; title: string } }
async function complianceSendCommunityVideo(
  ctx: { userId: string; brokerageId: string; userType: string | null },
  input: { videoProjectId: string; topicId: string; expectedVersion: string | null; reason: string | null },
): Promise<PublishResult> {
  const svc = createServiceClient()
  const { data, error } = await svc.from("ai_video_projects").select("id, agent_id, title, updated_at").eq("id", input.videoProjectId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
  if (error) return { success: false, error: "That video could not be read right now." }
  if (!data) return { success: false, error: "That video is not one of this brokerage's." }
  const v = data as { id: string; agent_id: string | null; title: string | null; updated_at: string | null }
  const { authorizeComplianceWrite, withComplianceWrite } = await import("@/lib/auth/agent-work-oversight")
  const viewer = { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType }
  const req = {
    act: "send_campaign",
    target: v.agent_id ? { kind: "agent_work" as const, owner: { agentId: v.agent_id } } : { kind: "tenant" as const },
    record: { table: "ai_video_projects", id: v.id },
    expectedVersion: input.expectedVersion, currentVersion: v.updated_at, reason: input.reason,
  }
  if (!input.expectedVersion) {
    // The confirm step asks only "is this record inside your grant?" — the version it shows is the one the confirm must send.
    const placed = await authorizeComplianceWrite(svc, viewer, { ...req, expectedVersion: v.updated_at, currentVersion: v.updated_at })
    if (!placed.ok) return { success: false, error: placed.error }
    const title = v.title?.trim() || "this video"
    return { success: false, error: `Confirm sending "${title}" to the brokerage's public channel.`, confirm: { version: String(v.updated_at), title } }
  }
  const { publishCommunityVideo } = await import("@/lib/video/community-video-publish")
  type Sent = Awaited<ReturnType<typeof publishCommunityVideo>> | null
  const out = await withComplianceWrite<Sent>(svc, viewer, req, async ({ expectedVersion }) => {
    // The version is re-read INSIDE the audited write, immediately before the publish: a video changed since the officer
    // confirmed it is a conflict (0 rows), never a send.
    const cur = await svc.from("ai_video_projects").select("updated_at").eq("id", v.id).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    if (cur.error) return { error: "That video could not be re-read — nothing was sent." }
    if (String((cur.data as { updated_at?: string | null } | null)?.updated_at ?? "") !== expectedVersion) return { rows: 0, result: null }
    const r = await publishCommunityVideo({ brokerageId: ctx.brokerageId, actorUserId: ctx.userId, videoProjectId: v.id, topicId: input.topicId })
    return r.ok ? { rows: 1, result: r } : { error: r.reason }
  })
  if (!out.ok) return { success: false, error: out.error }
  const r = out.result
  return r && r.ok ? { success: true, socialPostId: r.socialPostId, alreadyQueued: r.alreadyQueued } : { success: false, error: "The video was not sent." }
}

export async function publishCommunityVideoAction(input: { videoProjectId: string; topicId: string; expectedVersion?: string | null; reason?: string | null }): Promise<PublishResult> {
  try {
    const ctx = await getAgentContext()
    if (!ctx.brokerageId || !ctx.userId) return { success: false, error: "Not authenticated" }
    if (!TENANT_ADMIN_USER_TYPES.has(ctx.userType ?? "")) return { success: false, error: "Publishing a community video is a brokerage administrator's decision." }
    const videoProjectId = String(input?.videoProjectId ?? ""), topicId = String(input?.topicId ?? "")
    if (toCanonicalRole(ctx.userType ?? null) === "compliance_officer") {
      return await complianceSendCommunityVideo({ userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType ?? null }, {
        videoProjectId, topicId, expectedVersion: input?.expectedVersion ? String(input.expectedVersion) : null, reason: input?.reason ? String(input.reason) : null,
      })
    }
    const reach = await videoInPublisherReach({ userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType ?? null }, videoProjectId)
    if (!reach.ok) return { success: false, error: reach.error }
    // WAVE 155 (155R17): the receipt — the SESSION's tenant admin and tenant; a publish is a COMMUNICATION act.
    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
    const brokerageId = ctx.brokerageId, actorUserId = ctx.userId
    const out = await ledgerSessionAction({ brokerageId, action: "marketing.community_video.publish", actor: { type: "user", userId: actorUserId }, subject: { type: "ai_video_project", id: videoProjectId }, riskClass: "COMMUNICATION", reasonCode: "HUMAN_REQUESTED", detail: { topic_id: topicId } }, async (): Promise<{ success: true; socialPostId: string; alreadyQueued: boolean } | { success: false; error: string }> => {
    const { publishCommunityVideo } = await import("@/lib/video/community-video-publish")
    const r = await publishCommunityVideo({ brokerageId, actorUserId, videoProjectId, topicId })
    return r.ok ? { success: true, socialPostId: r.socialPostId, alreadyQueued: r.alreadyQueued } : { success: false, error: r.reason }
    })
    return "socialPostId" in out ? out : { success: false, error: out.error ?? "Failed to publish the community video" }
  } catch (e) {
    return { success: false, error: (e as Error)?.message ?? "Failed to publish the community video" }
  }
}

export async function stageTopicTvSpotAction(input: { topicId: string; assetId: string; dailyBudgetCents: number; dmas?: string[]; cities?: string[]; zips?: string[] }): Promise<{ success: true; campaignId: string; warnings: string[] } | { success: false; error: string }> {
  try {
    const ctx = await getAgentContext()
    if (!ctx.brokerageId || !ctx.userId) return { success: false, error: "Not authenticated" }
    // A TV draft obligates the brokerage's spend at launch: the commerce tier (the roster minus the compliance officer), and the
    // creative's agent in the stager's write reach (wave 159, lane 159A4).
    if (!TENANT_COMMERCE_ADMIN_USER_TYPES.has(ctx.userType ?? "")) return { success: false, error: "Staging a TV spot is a brokerage administrator's decision." }
    const reach = await videoInPublisherReach({ userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType ?? null }, String(input?.assetId ?? ""))
    if (!reach.ok) return { success: false, error: reach.error }
    const clean =(xs: unknown) => (Array.isArray(xs) ? xs.map((x) => String(x ?? "").trim()).filter(Boolean).slice(0, 20) : [])
    const { stageTopicTvSpot } = await import("@/lib/marketing/ctv-lane")
    const r = await stageTopicTvSpot({
      brokerageId: ctx.brokerageId, agentUserId: ctx.userId, topicId: String(input?.topicId ?? ""), assetId: String(input?.assetId ?? ""),
      dailyBudgetCents: Math.round(Number(input?.dailyBudgetCents ?? 0)), targeting: { dmas: clean(input?.dmas), cities: clean(input?.cities), zips: clean(input?.zips) },
    })
    return r.ok ? { success: true, campaignId: r.campaignId, warnings: r.warnings } : { success: false, error: r.reason }
  } catch (e) {
    return { success: false, error: (e as Error)?.message ?? "Failed to stage the TV spot" }
  }
}

/**
 * Wave 155 (lane 155H — directive H4): TODAY'S INTELLIGENCE BRIEF for the caller's tenant (from the SESSION), per active
 * territory — lib/content-intel/topic-intelligence.ts buildTerritoryIntelligenceBrief. Readable by the same members as the topic
 * list above; the measured cost block (platform-covered intelligence spend per topic-linked asset) only for the operational
 * admin roster (TENANT_ADMIN_USER_TYPES). Read-only: it starts nothing.
 */
// The return type is INFERRED on purpose: a type-position `import("…").IntelligenceBrief` reads to the arbitration census
// (scripts/os-coverage-ledger.ts) as an edge to the whole module, which charged this read-only door with the topic pass's writes.
export async function getIntelligenceBriefAction() {
  try {
    const ctx = await getAgentContext()
    if (!ctx.brokerageId) return { success: false as const, error: "Not authenticated" }
    const { buildTerritoryIntelligenceBrief } = await import("@/lib/content-intel/topic-intelligence")
    const brief = await buildTerritoryIntelligenceBrief(createServiceClient(), ctx.brokerageId, { includeCost: TENANT_ADMIN_USER_TYPES.has(ctx.userType ?? "") })
    return brief.ok ? { success: true as const, brief } : { success: false as const, error: brief.error ?? "The brief could not be built." }
  } catch (e) {
    return { success: false as const, error: (e as Error)?.message ?? "Failed to build the intelligence brief" }
  }
}
