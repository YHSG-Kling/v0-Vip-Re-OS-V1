/**
 * lib/video/promo-approval-loop.ts — THE LISTING-PROMO LOOP'S MISSING STAGES (wave 160, pilot B). Not a second rail: the
 * ledger is listing_promo_videos, the piece is its ai_video_projects row, the approval is the existing approvals queue
 * (approval_status), the tick is the existing listing-promo-render and approval-push crons, spend is consumeAutonomyEnvelope
 * ('asset_renders', only where the tenant set a cap), a render is paid for on the tier's video meter (video-metering.ts),
 * notices are notifications, a hold is an exception-centre item, evidence is withActionLedger.
 *
 *   script proposed (queued) → a person approves → tier and cap → render (remotion_pending) → finished video and drafts reviewed
 *   → measured → underperforms → next piece proposed → approved → commissioned.
 * Waiting: the agent is told once, the brokerage once at 24 h, and at 72 h the piece closes and the agent is told.
 */
import { TENANT_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"

const PROMO_ESCALATE_HOURS = 24
const PROMO_EXPIRE_HOURS = 72

type Svc = any
type Row = Record<string, any>

/** AI off (platform or tenant halt): observe and tell, execute nothing. A halt that cannot be read counts as a halt. */
export async function promoAiHalted(svc: Svc, brokerageId: string): Promise<boolean> {
  try {
    const { loadPlatformHalt } = await import("@/lib/platform/platform-controls")
    const { loadTenantAutonomyHalt } = await import("@/lib/managers/autonomy-gate")
    return (await loadPlatformHalt(svc, { strict: true })).halted || (await loadTenantAutonomyHalt(brokerageId, svc, { strict: true })).halted
  } catch { return true }
}

/** One evidence row per consequential step, once per key. */
export async function notePromoStep(svc: Svc, s: { brokerageId: string; stage: string; subjectId: string; detail?: Row; userId?: string | null }): Promise<void> {
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  await withActionLedger<boolean>(
    { brokerageId: s.brokerageId, action: `video.promo.${s.stage}`, actor: s.userId ? { type: "user", userId: s.userId } : { type: "manager", managerKey: "asset_manager" },
      subject: { type: "ai_video_project", id: s.subjectId }, reasonCode: "CAMPAIGN_STEP", idempotencyKey: `video.promo.${s.stage}:${s.subjectId}`, detail: s.detail ?? {} },
    async () => true,
    { settle: () => ({ status: "executed", outcome: s.stage }), replay: () => false },
    { client: svc },
  )
}

/** One notice per (person, type, piece). A refused read sends nothing and is reported. */
async function tell(svc: Svc, n: { brokerageId: string; userId: string; type: string; entityId: string; title: string; body: string; priority?: "medium" | "high" }, errors: string[]): Promise<boolean> {
  const seen = await svc.from("notifications").select("id").eq("user_id", n.userId).eq("type", n.type).eq("entity_id", n.entityId).limit(1)
  if (seen.error) { errors.push(`notifications read refused: ${seen.error.message}`); return false }
  if ((seen.data ?? []).length) return false
  const { error } = await svc.from("notifications").insert({ user_id: n.userId, brokerage_id: n.brokerageId, type: n.type, title: n.title, body: n.body, entity_type: "ai_video_project", entity_id: n.entityId, priority: n.priority ?? "medium", is_read: false })
  if (error) errors.push(`notification refused: ${error.message}`)
  return !error
}

const userOfAgent = async (svc: Svc, agentId: string | null): Promise<string | null> => {
  if (!agentId) return null
  const { data } = await svc.from("agents").select("user_id").eq("id", agentId).maybeSingle()
  return (data?.user_id as string | null) ?? null
}

/** The seat that may approve this piece: its own agent, or the brokerage's admin roster. */
async function approverAllowed(svc: Svc, project: Row): Promise<boolean> {
  if (!project.approved_by) return false
  if (project.approved_by === (await userOfAgent(svc, project.agent_id))) return true
  const { data, error } = await svc.from("users").select("brokerage_id, user_type").eq("id", project.approved_by).maybeSingle()
  return !error && !!data && data.brokerage_id === project.brokerage_id && TENANT_ADMIN_USER_TYPES.has(String(data.user_type))
}

const PROJECT = "id, brokerage_id, agent_id, listing_id, title, status, approval_status, approved_by, approved_at, video_url, video_metadata, created_at"

async function stagedProjectOf(svc: Svc, ledgerId: string): Promise<{ project: Row | null; error?: string }> {
  const { data, error } = await svc.from("ai_video_projects").select(PROJECT).contains("video_metadata", { promo_ledger_id: ledgerId }).order("created_at", { ascending: false }).limit(1)
  return error ? { project: null, error: error.message } : { project: (data?.[0] as Row) ?? null }
}

const HELD_FLOW = "video_render_held"

/** An approved piece that cannot render says why, names who can release it, and is one open item in the exception centre. */
async function holdRender(svc: Svc, project: Row, reason: string, releaser: string, errors: string[]): Promise<null> {
  const subject = `ai_video_project:${project.id}`
  const prior = await svc.from("self_heal_events").select("id").eq("brokerage_id", project.brokerage_id).eq("subject", subject).eq("action", HELD_FLOW).eq("outcome", "escalated").limit(1)
  if (prior.error) errors.push(`exception items could not be read: ${prior.error.message}`)
  else if (!prior.data?.length) {
    const { recordSelfHeal } = await import("@/lib/kernel/self-heal-ledger")
    await recordSelfHeal(svc, { brokerageId: project.brokerage_id, domain: "data_flow", subject, action: HELD_FLOW, outcome: "escalated", detail: { flow: HELD_FLOW, reason: `${reason} ${releaser}` } })
  }
  const agent = await userOfAgent(svc, project.agent_id)
  if (agent) await tell(svc, { brokerageId: project.brokerage_id, userId: agent, type: "video_render_held", entityId: project.id, title: "Approved, not rendered yet", body: `${reason} ${releaser}` }, errors)
  return null
}

/** A held item that has now rendered is closed (append-only: a later 'healed' row). */
async function closeHold(svc: Svc, project: Row): Promise<void> {
  const subject = `ai_video_project:${project.id}`
  const prior = await svc.from("self_heal_events").select("id").eq("brokerage_id", project.brokerage_id).eq("subject", subject).eq("action", HELD_FLOW).eq("outcome", "escalated").limit(1)
  if (!prior.data?.length) return
  const { recordSelfHeal } = await import("@/lib/kernel/self-heal-ledger")
  await recordSelfHeal(svc, { brokerageId: project.brokerage_id, domain: "data_flow", subject, action: HELD_FLOW, outcome: "healed", detail: { flow: HELD_FLOW } })
}

/**
 * Seat and AI switch; then, for a render, the tier and any cap the tenant SET. No cap set = no cap: an approved script
 * renders on the tier (overage is billed, never refused). `render:false` is a proposal the Director meters itself.
 * Returns the envelope consumption (null when no cap applies), or false when nothing may happen.
 */
async function clearToSpend(svc: Svc, project: Row, now: Date, errors: string[], deps: LoopDeps): Promise<{ consumptionId: string | null } | false> {
  if (!(await approverAllowed(svc, project))) {
    await svc.from("ai_video_projects").update({ approval_status: "pending_review", approved_by: null, approved_at: null }).eq("id", project.id).eq("brokerage_id", project.brokerage_id)
    await notePromoStep(svc, { brokerageId: project.brokerage_id, stage: "approval_refused_wrong_seat", subjectId: project.id, detail: { approved_by: project.approved_by } })
    return false
  }
  if (await promoAiHalted(svc, project.brokerage_id)) return false
  // OI-W160-13 — no logo, no render, and no spend: checked before the tier and the meter.
  const { resolveReelBrand, LOGO_HOLD } = await import("@/lib/video/reel-brand")
  const reelBrand = await (deps.brand ?? resolveReelBrand)(svc, project.brokerage_id, { agentUserId: await userOfAgent(svc, project.agent_id) })
  if (!reelBrand.logoUrl) return (await holdRender(svc, project, LOGO_HOLD, "The agent, team lead or broker can release it by adding the logo.", errors)) ?? false
  const { gateVideoCreation } = await import("@/lib/video/video-metering")
  const tier = await (deps.gate ?? gateVideoCreation)({ brokerageId: project.brokerage_id, plannedSeconds: null })
  if (!tier.allowed) return (await holdRender(svc, project, tier.reason, "A broker or owner can release it by changing the plan.", errors)) ?? false
  const budgets = await import("@/lib/kernel/autonomy-budgets")
  const policy = await budgets.loadAutonomyBudgets(svc, project.brokerage_id)
  if (!policy.readable) return (await holdRender(svc, project, "The render limit could not be read, so nothing was spent.", "It is tried again on the next run; a broker or owner is told if it stays.", errors)) ?? false
  if (!(policy.asset_manager.max_renders_per_campaign > 0)) return { consumptionId: null }
  const v = await (deps.consume ?? budgets.consumeAutonomyEnvelope)(svc, {
    brokerageId: project.brokerage_id, envelope: "asset_renders", amount: 1, scopeKey: project.listing_id ?? project.id,
    subject: { type: "ai_video_project", id: project.id }, reasonCode: "CAMPAIGN_STEP", reasonDetail: "approved video render",
    idempotencyKey: `video.promo.render:${project.id}:${now.toISOString().slice(0, 10)}`, now,
  } as any)
  if (v.allowed) return { consumptionId: v.consumptionId }
  return (await holdRender(svc, project, `This brokerage's render limit for the campaign is reached (${v.reason}).`, "A broker or owner can raise the limit in the autonomy budgets.", errors)) ?? false
}

export interface LoopDeps {
  brand?: (svc: Svc, brokerageId: string, scope: { agentUserId: string | null }) => Promise<{ logoUrl: string | null }>
  gate?: (input: { brokerageId: string; plannedSeconds: number | null }) => Promise<{ allowed: boolean; reason: string }>
  meter?: (input: any) => Promise<void>
  consume?: (svc: Svc, input: any) => Promise<any>
  commission?: (situation: any, opts: any, svc: Svc) => Promise<{ ok: boolean; reason?: string; projectId?: string; videoProjectId?: string }>
}

/** The render tick, before it picks work: release what a person approved. */
export async function releaseApprovedPromos(svc: Svc, now: Date = new Date(), deps: LoopDeps = {}): Promise<{ released: number; commissioned: number; errors: string[] }> {
  const errors: string[] = []
  let released = 0, commissioned = 0
  const queued = await svc.from("listing_promo_videos").select("id, brokerage_id").eq("status", "queued").order("created_at", { ascending: true }).limit(100)
  if (queued.error) return { released, commissioned, errors: [`listing_promo_videos read refused: ${queued.error.message}`] }
  for (const row of (queued.data ?? []) as Row[]) {
    const { project, error } = await stagedProjectOf(svc, row.id)
    if (error) { errors.push(`could not check ${row.id}: ${error}`); continue }
    if (!project || project.brokerage_id !== row.brokerage_id) continue
    if (project.approval_status === "rejected") {
      await svc.from("listing_promo_videos").update({ status: "suppressed", error_message: "script rejected" }).eq("id", row.id).eq("status", "queued")
      await notePromoStep(svc, { brokerageId: row.brokerage_id, stage: "script_rejected", subjectId: project.id })
      continue
    }
    if (project.approval_status !== "approved") continue
    const cleared = await clearToSpend(svc, project, now, errors, deps)
    if (!cleared) continue
    const consumption = cleared.consumptionId
    const approval = { by: project.approved_by, at: project.approved_at ?? now.toISOString(), consumption_id: consumption }
    const stamped = await svc.from("ai_video_projects").update({ video_metadata: { ...(project.video_metadata ?? {}), script_approval: approval } }).eq("id", project.id).eq("brokerage_id", row.brokerage_id).select("id")
    const claim = stamped.error ? stamped : await svc.from("listing_promo_videos").update({ status: "remotion_pending", error_message: null }).eq("id", row.id).eq("status", "queued").select("id")
    if (claim.error || !claim.data?.length) {
      if (consumption) {
        const { releaseAutonomyEnvelope } = await import("@/lib/kernel/autonomy-budgets")
        await releaseAutonomyEnvelope(svc, { brokerageId: row.brokerage_id, consumptionId: consumption, reason: "the render was not queued" })
      }
      errors.push(`release of ${row.id} not recorded: ${claim.error?.message ?? "no row"}`)
      continue
    }
    released++
    // Paid once, by the one claim that queued it: one creation on the tier's video meter.
    const { meterVideoCreation } = await import("@/lib/video/video-metering")
    await (deps.meter ?? meterVideoCreation)({ brokerageId: row.brokerage_id, agentId: project.agent_id, userId: project.approved_by, plannedSeconds: null, feature: "listing_promo", projectId: project.id, autonomous: false })
    await closeHold(svc, project)
    await notePromoStep(svc, { brokerageId: row.brokerage_id, stage: "script_approved", subjectId: project.id, userId: project.approved_by, detail: approval })
  }

  // An approved next-piece proposal is commissioned through the Director (its own cut is reviewed before it goes anywhere).
  const proposals = await svc.from("ai_video_projects").select(PROJECT).eq("status", "draft").eq("approval_status", "approved").limit(100)
  if (proposals.error) return { released, commissioned, errors: [...errors, `proposals read refused: ${proposals.error.message}`] }
  for (const p of ((proposals.data ?? []) as Row[]).filter((r) => r.video_metadata?.next_piece)) {
    if (!(await clearToSpend(svc, p, now, errors, deps))) continue
    const claim = await svc.from("ai_video_projects").update({ status: "completed" }).eq("id", p.id).eq("status", "draft").select("id")
    if (claim.error || !claim.data?.length) continue
    const agentUserId = await userOfAgent(svc, p.agent_id)
    const commission = deps.commission ?? (async (s: any, o: any, c: Svc) => (await import("@/lib/video/video-director")).commissionVideo(s, o, c) as any)
    const next = p.video_metadata.next_piece
    const r = await commission({ kind: next.kind, tier: "standard", targetChannel: next.channel, facts: { listingId: p.listing_id, zip: next.zip, city: next.city, state: next.state } }, { brokerageId: p.brokerage_id, agentUserId, listingId: p.listing_id, discriminator: `next:${p.id}` }, svc)
      .catch((e: unknown) => ({ ok: false, reason: e instanceof Error ? e.message : String(e) }))
    if (r.ok) commissioned++
    else errors.push(`next piece ${p.id} not commissioned: ${r.reason}`)
    await notePromoStep(svc, { brokerageId: p.brokerage_id, stage: r.ok ? "next_piece_commissioned" : "next_piece_failed", subjectId: p.id, userId: p.approved_by, detail: { reason: r.reason ?? null } })
    if (!r.ok && agentUserId) await tell(svc, { brokerageId: p.brokerage_id, userId: agentUserId, type: "video_next_piece_failed", entityId: p.id, title: "The next video was not made", body: String(r.reason ?? "it was refused") }, errors)
  }
  return { released, commissioned, errors }
}

/** The approval-push tick: remind the agent, escalate once, expire. Brokerage-funded pieces (every automatic promo is). */
export async function sweepPromoApprovals(svc: Svc, now: Date = new Date()): Promise<{ reminded: number; escalated: number; expired: number; errors: string[] }> {
  const errors: string[] = []
  const out = { reminded: 0, escalated: 0, expired: 0, errors }
  type Waiting = { project: Row; since: string; what: string; close: () => Promise<boolean> }
  const waiting: Waiting[] = []
  const reject = async (p: Row) => {
    const w = await svc.from("ai_video_projects").update({ approval_status: "rejected", rejected_at: now.toISOString(), rejection_reason: `no decision in ${PROMO_EXPIRE_HOURS} hours` })
      .eq("id", p.id).eq("brokerage_id", p.brokerage_id).eq("approval_status", "pending_review").select("id")
    return !w.error && !!w.data?.length
  }
  const pend = await svc.from("ai_video_projects").select(PROJECT).eq("approval_status", "pending_review").eq("video_type", "listing_promo").limit(500)
  if (pend.error) { errors.push(`pending videos could not be checked: ${pend.error.message}`); return out }
  for (const p of (pend.data ?? []) as Row[]) {
    const ledgerId = p.video_metadata?.promo_ledger_id
    // Only pieces this loop made: an older pending video is never expired by it.
    if (!p.video_metadata?.shot_plan && !p.video_metadata?.script_approval && !p.video_metadata?.next_piece) continue
    const what = p.video_url ? "A finished video" : p.video_metadata?.next_piece ? "A next-video proposal" : "A video script"
    waiting.push({ project: p, since: p.video_url ? (p.video_metadata?.rendered_at ?? p.created_at) : p.created_at, what, close: async () => {
      const ok = await reject(p)
      if (ok && ledgerId && !p.video_url) await svc.from("listing_promo_videos").update({ status: "suppressed", error_message: "script approval expired" }).eq("id", ledgerId).eq("status", "queued")
      return ok
    } })
  }
  const drafted = await svc.from("listing_promo_videos").select("id, brokerage_id, agent_id, social_post_ids, created_at").eq("status", "social_drafted").limit(500)
  if (drafted.error) errors.push(`draft posts could not be checked: ${drafted.error.message}`)
  for (const l of (drafted.data ?? []) as Row[]) {
    if (!l.social_post_ids?.length) continue
    if (!(await stagedProjectOf(svc, l.id)).project?.video_metadata?.script_approval) continue
    const posts = await svc.from("social_posts").select("id, created_at").in("id", l.social_post_ids).eq("brokerage_id", l.brokerage_id).eq("approval_status", "pending")
    if (posts.error) { errors.push(`draft posts could not be checked: ${posts.error.message}`); continue }
    if (!posts.data?.length) continue
    waiting.push({ project: { id: l.id, brokerage_id: l.brokerage_id, agent_id: l.agent_id }, since: posts.data[0].created_at, what: "Draft posts", close: async () => {
      const w = await svc.from("social_posts").update({ approval_status: "rejected" }).in("id", l.social_post_ids).eq("brokerage_id", l.brokerage_id).eq("approval_status", "pending").select("id")
      return !w.error && !!w.data?.length
    } })
  }
  const { resolveOrgRecipients } = await import("@/lib/kernel/org-recipients")
  for (const w of waiting) {
    const p = w.project
    const agent = await userOfAgent(svc, p.agent_id)
    const age = (now.getTime() - new Date(w.since).getTime()) / 3_600_000
    const note = { brokerageId: p.brokerage_id, entityId: p.id }
    if (age >= PROMO_EXPIRE_HOURS) {
      if (!(await w.close())) continue
      out.expired++
      if (agent) await tell(svc, { ...note, userId: agent, type: "video_approval_expired", title: `${w.what} expired`, body: `No decision in ${PROMO_EXPIRE_HOURS} hours, so it was closed. Nothing was posted.` }, errors)
      await notePromoStep(svc, { brokerageId: p.brokerage_id, stage: "expired", subjectId: p.id, detail: { what: w.what } })
      continue
    }
    if (agent && await tell(svc, { ...note, userId: agent, type: "approval_needed", title: `${w.what} is waiting for you`, body: `Approve or reject it. It closes ${PROMO_EXPIRE_HOURS} hours after it was made.` }, errors)) out.reminded++
    if (age >= PROMO_ESCALATE_HOURS) {
      for (const userId of await resolveOrgRecipients(svc, p.brokerage_id, { limit: 20 })) {
        if (userId !== agent && await tell(svc, { ...note, userId, type: "approval_escalation", priority: "high", title: `${w.what} has waited ${PROMO_ESCALATE_HOURS} hours`, body: "The agent has not decided on a brokerage-funded video piece." }, errors)) out.escalated++
      }
    }
  }
  return out
}

/** ADJUST: a post well under the tenant's own baseline proposes the next piece. Proposal only; every figure is measured. */
export async function proposeNextPiece(svc: Svc, input: { brokerageId: string; post: { id: string; platform: string; listing_id: string | null; agent_id: string | null }; verdict: { impressions: number; engagementRate: number; baselineRate: number; lift: number } }): Promise<{ proposed: boolean; reason?: string }> {
  const { brokerageId, post, verdict } = input
  if (!post.listing_id || !post.agent_id) return { proposed: false, reason: "the post names no listing or agent" }
  for (const match of [{ underperformed_post_id: post.id }, { next_piece_for_listing: post.listing_id }]) {
    const seen = await svc.from("ai_video_projects").select("id, approval_status").eq("brokerage_id", brokerageId).contains("video_metadata", match).limit(20)
    if (seen.error) return { proposed: false, reason: `could not check: ${seen.error.message}` }
    if ((seen.data ?? []).some((r: Row) => "underperformed_post_id" in match || r.approval_status === "pending_review")) return { proposed: false, reason: "already proposed" }
  }
  const l = await svc.from("listings").select("zip, city, state").eq("id", post.listing_id).eq("brokerage_id", brokerageId).maybeSingle()
  if (l.error || !l.data) return { proposed: false, reason: "the listing could not be read" }
  const zip = String(l.data.zip ?? "").trim()
  const next = zip ? { kind: "market_update", what: `a market video for ${zip}` } : { kind: "new_listing", what: "a new opening line and format for this listing" }
  const pct = (v: number) => `${(v * 100).toFixed(1)}%`
  const reason = `your ${post.platform} post reached ${verdict.impressions} views at ${pct(verdict.engagementRate)} engagement, ${verdict.lift.toFixed(1)}× your 28-day baseline of ${pct(verdict.baselineRate)}`
  const made = await svc.from("ai_video_projects").insert({
    brokerage_id: brokerageId, agent_id: post.agent_id, listing_id: post.listing_id, video_type: "listing_promo", status: "draft", approval_status: "pending_review",
    title: `Next video proposed: ${next.what} — ${reason}`,
    video_metadata: { underperformed_post_id: post.id, next_piece_for_listing: post.listing_id, next_piece: { kind: next.kind, channel: post.platform, zip, city: l.data.city, state: l.data.state, reason, measured: verdict } },
  }).select("id").maybeSingle()
  if (made.error || !made.data) return { proposed: false, reason: made.error?.message ?? "no row" }
  await notePromoStep(svc, { brokerageId, stage: "next_piece_proposed", subjectId: made.data.id, detail: { reason, post_id: post.id } })
  const agent = await userOfAgent(svc, post.agent_id)
  if (agent) await tell(svc, { brokerageId, userId: agent, type: "approval_needed", entityId: made.data.id, title: `Next video: ${next.what}`, body: `Proposed because ${reason}. Approve it in the approvals queue, or reject it.` }, [])
  return { proposed: true }
}
