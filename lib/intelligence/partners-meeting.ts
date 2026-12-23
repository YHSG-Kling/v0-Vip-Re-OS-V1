// lib/intelligence/partners-meeting.ts
//
// SUNDAY NIGHT PARTNERS' MEETING — the week, presented by your AI team. Every Sunday
// evening the eleven managers sit down with the broker the way human partners do: here's
// what we ran this week — the plays we called, the fires we put out, the briefings we
// whispered, the relationships we recovered, the deals we closed — and here's the ONE
// thing waiting on you (your approval queue).
//
// Delivered as a D-ID avatar video in the user's CONFIGURED assistant voice when their
// voice profile has a photo, as assistant-voice AUDIO when it has a voice but no photo,
// and as the written memo only when neither is configured — on EVERY tier (media is
// never a tier downgrade). Producer is an injectable vendor seam (no D-ID/TTS spend in
// tests); every number comes from a real table — nothing fabricated.

import { createServiceClient } from "@/lib/supabase/service"
import { dealCommission, toPipeline, forecastGci } from "@/lib/kernel/commission-forecaster"
import { summarizeComplianceLedger, PREFLIGHT_GATE } from "@/lib/kernel/compliance-ledger"
import { TRANSACTION_STATUSES_OPEN } from "@/lib/transactions/transaction-status"
// PURE (no DB, no server-only) — the companion-card gate and the hint cutter.
import { companionCard, seoHintFromNarration, SEO_HINT_MAX_CHARS, VIDEO_COVER_THUMB } from "@/lib/geo/video-landing"
import { compactDollarsMoney } from "@/lib/format/money"
import { BROKERAGE_FINANCE_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"

type Svc = ReturnType<typeof createServiceClient>

export interface WeekInBusiness {
  weekLabel: string
  teamPlays: number
  fireDrills: number
  whispers: number
  consentFallbacks: number
  withdrawnRespectfully: number
  handoffs: number
  dissents: number
  proposalsSent: number
  proposalsPending: number
  dealsClosed: number
  /** Finance Manager's line: gross commission BOOKED from deals closed this week. */
  gciClosedThisWeek: number
  /** Probability-weighted gross commission still in the in-progress pipeline (Σ commission × win%). */
  gciWeightedPipeline: number
  /** Compliance Officer's line: outbound decisions pre-flighted this week. */
  complianceReviewed: number
  /** …of those, how many needed a Fair Housing / consent fix (advisory + blocked). */
  complianceAdvisories: number
  /** …and how many a human RELEASED over an open objection — the number a broker must defend. */
  complianceReleasedOverObjection: number
  /** TRUST DELTAS (optional — older callers omit them): autonomy the broker
   *  GRANTED this week, acts run under already-granted autonomy, and the
   *  date conflicts the document kernel caught before they cost a deal. */
  autonomyGrantsThisWeek?: number
  autonomousActsThisWeek?: number
  docConflictsCaughtThisWeek?: number
}

// TOMBSTONE (§1.1, 2026-09-08): local `fmtUsd` lived here; survivor lib/format/money.ts:compactDollarsMoney
const fmtUsd = compactDollarsMoney

/** Pure: the partners'-meeting script — spoken, warm, only lines the team actually
 *  earned (zero weeks don't get fabricated wins), always ends on the pending queue. */
export function composePartnersMeetingScript(w: WeekInBusiness, audienceName?: string | null): string {
  const parts: string[] = []
  parts.push(`${audienceName ? `${audienceName}, good` : "Good"} evening — your team, checking in on ${w.weekLabel}.`)
  if (w.dealsClosed > 0) parts.push(`We closed ${w.dealsClosed} deal${w.dealsClosed === 1 ? "" : "s"} this week.`)
  // Finance Manager's line — only the money the team actually earned/forecast (a dry week stays silent).
  if (w.gciClosedThisWeek > 0 || w.gciWeightedPipeline > 0) {
    const booked = w.gciClosedThisWeek > 0 ? `${fmtUsd(w.gciClosedThisWeek)} in gross commission booked this week` : `no commission booked this week`
    const pipeline = w.gciWeightedPipeline > 0 ? `, with ${fmtUsd(w.gciWeightedPipeline)} weighted in the pipeline` : ""
    parts.push(`Finance Manager: ${booked}${pipeline}.`)
  }
  if (w.teamPlays > 0) parts.push(`The managers huddled and ran ${w.teamPlays} coordinated team play${w.teamPlays === 1 ? "" : "s"} instead of scattered touches.`)
  if (w.fireDrills > 0) parts.push(`We caught ${w.fireDrills} uncovered deadline${w.fireDrills === 1 ? "" : "s"} before ${w.fireDrills === 1 ? "it" : "they"} burned a deal — save plans went out the same hour.`)
  if (w.whispers > 0) parts.push(`${w.whispers} appointment briefing${w.whispers === 1 ? "" : "s"} whispered before you walked in.`)
  if (w.consentFallbacks > 0) parts.push(`${w.consentFallbacks} client${w.consentFallbacks === 1 ? "" : "s"} who opted out ${w.consentFallbacks === 1 ? "was" : "were"} acknowledged on the channel they still allow — relationship kept.`)
  if (w.withdrawnRespectfully > 0) parts.push(`${w.withdrawnRespectfully} relationship${w.withdrawnRespectfully === 1 ? "" : "s"} released respectfully after every recovery step came back empty.`)
  if (w.handoffs > 0) parts.push(`${w.handoffs} manager-to-manager handoff${w.handoffs === 1 ? "" : "s"} crossed the bus without you lifting a finger.`)
  if (w.dissents > 0) parts.push(`Quality control: peer review raised ${w.dissents} objection${w.dissents === 1 ? "" : "s"} before anything reached your desk.`)
  if (w.complianceReviewed > 0) {
    const fixes = w.complianceAdvisories > 0
      ? ` ${w.complianceAdvisories} needed a Fair Housing or consent fix and ${w.complianceAdvisories === 1 ? "was" : "were"} flagged before release.`
      : ` Every one cleared Fair Housing and consent.`
    let line = `Compliance Officer: ${w.complianceReviewed} outbound message${w.complianceReviewed === 1 ? "" : "s"} pre-flighted this week.${fixes}`
    if (w.complianceReleasedOverObjection > 0) {
      line += ` ${w.complianceReleasedOverObjection} ${w.complianceReleasedOverObjection === 1 ? "was" : "were"} released over an open objection — on the record for your review.`
    }
    parts.push(line)
  }
  // The trust deltas — the graduated-autonomy story, spoken. Only earned lines.
  const grantsWk = w.autonomyGrantsThisWeek ?? 0
  const actsWk = w.autonomousActsThisWeek ?? 0
  const conflictsWk = w.docConflictsCaughtThisWeek ?? 0
  if (conflictsWk > 0) parts.push(`The document kernel caught ${conflictsWk} date conflict${conflictsWk === 1 ? "" : "s"} in the paperwork before ${conflictsWk === 1 ? "it" : "they"} cost a deal.`)
  if (grantsWk > 0) parts.push(`You granted the team ${grantsWk} new standing move${grantsWk === 1 ? "" : "s"} this week — autonomy it earned from your own approvals.`)
  if (actsWk > 0) parts.push(`It ran ${actsWk} action${actsWk === 1 ? "" : "s"} under autonomy you've already granted, every one on the policy ledger.`)
  if (w.proposalsSent > 0) parts.push(`${w.proposalsSent} approved message${w.proposalsSent === 1 ? "" : "s"} went out to clients.`)
  parts.push(
    w.proposalsPending > 0
      ? `One thing waits on you: ${w.proposalsPending} proposal${w.proposalsPending === 1 ? "" : "s"} in the approval queue. Clear ${w.proposalsPending === 1 ? "it" : "them"} and the team rolls into Monday at full speed.`
      : `Your approval queue is clear — the team rolls into Monday at full speed.`,
  )
  return parts.join(" ")
}

/** Vendor seam: turn the script into media for one user. Returns null → written memo.
 *  `durationSeconds` (video only) is the rendered clip's OWN measured length —
 *  see defaultProducer's probeRemoteVideoDurationSeconds call — threaded
 *  through to PartnersMeetingReel's `avatarDurationSeconds` prop so the
 *  presenter PIP can fade out at the clip's real end instead of freezing on
 *  its last frame (remotion/components/AvatarPIP.tsx's freeze-risk shape). */
export type MeetingProducer = (
  script: string, agentUserId: string,
) => Promise<{ kind: "video" | "audio"; url: string; durationSeconds?: number | null } | null>

const defaultProducer = (supabase: Svc, brokerageId: string): MeetingProducer => async (script, agentUserId) => {
  try {
    // WHO FRONTS IT (owner rule): an internal REPORT is presented by the named
    // AI ASSISTANT (ai_identity_profiles cascade — the same identity that
    // answers the phone), not the human's own clone — nobody wants to be
    // briefed by a mirror. Falls back to the human's clone when no assistant
    // is configured; memo when neither exists.
    const { resolveVideoIdentity } = await import("@/lib/video/video-identity")
    const identity = await resolveVideoIdentity(supabase, { brokerageId, agentUserId, purpose: "internal_report" })
    if (!identity.voiceId) return null
    const { generateVideo } = await import("@/lib/did")
    // V4 EXPRESSIVE HOST: when the assistant has a did_expressive_avatar_id
    // ("@avt_"), it presents as a MOVING sentiment-aligned avatar via
    // /expressives (lib/did routes by the id marker); else the photo path.
    const res = await generateVideo({
      script, voiceId: identity.voiceId, agentUserId, brokerageId,
      ...(identity.expressiveAvatarId
        ? { actorId: identity.expressiveAvatarId }
        : { avatarImageUrl: identity.avatarPhotoUrl, voiceOnly: !identity.avatarPhotoUrl }),
    })
    if (!res.videoUrl) return null
    const kind = identity.expressiveAvatarId || identity.avatarPhotoUrl ? "video" : "audio"
    // PARTNERS-MEETING-REEL AVATAR LENGTH (wave 62 — PartnersMeetingReel's own
    // file-header note recorded this UNRESOLVED: the presenter PIP rides ONE
    // continuous D-ID clip across the whole cards+ask window, and nothing
    // carried the clip's real length, so a short render just froze on its
    // last frame for the remainder. `res.videoUrl` here is already the
    // RE-HOSTED clip in our own bucket (lib/did's generateVideo does the
    // download; this file has no ffmpeg dependency of its own), so probing
    // it is the same ffmpeg-stderr Duration measurement
    // compositeBrollCutaways already trusts on the render coordinator's own
    // downloaded buffer — reused here via the one exported front door
    // instead of a second ffmpeg spawn. Best-effort: null never blocks the
    // meeting (avatarPipWindowFade/avatarFadeOutFrame already render exactly
    // as before when no measurement is present).
    let durationSeconds: number | null = null
    if (kind === "video") {
      try {
        const { probeRemoteVideoDurationSeconds } = await import("@/lib/video/composite-attribution")
        durationSeconds = await probeRemoteVideoDurationSeconds(res.videoUrl)
      } catch { /* best-effort — see comment above */ }
    }
    return { kind, url: res.videoUrl, durationSeconds }
  } catch { return null }
}

/**
 * What happened to the ONE reel a producer tries to queue per period (§6: one
 * vocabulary — the weekly show and the monthly board packet both speak it).
 *
 *   queued          a render row landed
 *   already_queued  the period's row exists; nothing to do
 *   refused         the CONTENT CONTRACT said no BEFORE any row or spend —
 *                   `reason` is the describeMissingContent sentence a manager reads
 *   failed          the insert or a resolver threw — `reason` is the message
 *
 * A refusal is COUNTED AND NAMED, never a bare `false`: the old boolean
 * collapsed "already queued" and "the backstop will cancel this" into the same
 * value, and the caller's best-effort catch turned both into silence.
 */
export type ReelQueueOutcome =
  | { status: "queued" }
  | { status: "already_queued"; reason: string }
  | { status: "refused"; reason: string }
  | { status: "failed"; reason: string }

export interface PartnersMeetingResult {
  meetings: number; video: number; audio: number; memo: number
  /** The weekly show's disposition (see ReelQueueOutcome). */
  reel: ReelQueueOutcome["status"]
  /** Present whenever `reel` is not "queued". */
  reelReason?: string
}

/**
 * Produce this week's partners' meeting for the brokerage's leadership (admin/broker
 * users; falls back to the brokerage's agents when no leadership user exists). One
 * meeting per user per week (notification-keyed idempotency).
 */
export async function producePartnersMeeting(
  brokerageId: string,
  opts: { now?: Date; producer?: MeetingProducer } = {},
  client?: Svc,
): Promise<PartnersMeetingResult> {
  const supabase = client ?? createServiceClient()
  const now = opts.now ?? new Date()
  const producer = opts.producer ?? defaultProducer(supabase, brokerageId)
  const weekAgo = new Date(now.getTime() - 7 * 86_400_000).toISOString()

  // ── The week, from the real tables ──
  const [plays, drills, whispers, fallbacks, withdraws, handoffs, dissents, sent, pending, closed] = await Promise.all([
    supabase.from("agent_client_messages").select("id", { count: "exact", head: true })
      .eq("brokerage_id", brokerageId).ilike("rationale", "TEAM PLAY%").gte("proposed_at", weekAgo),
    supabase.from("notifications").select("id", { count: "exact", head: true })
      .eq("brokerage_id", brokerageId).eq("type", "fire_drill").gte("created_at", weekAgo),
    supabase.from("notifications").select("id", { count: "exact", head: true })
      .eq("brokerage_id", brokerageId).eq("type", "whisper_brief").gte("created_at", weekAgo),
    supabase.from("agent_client_messages").select("id", { count: "exact", head: true })
      .eq("brokerage_id", brokerageId).ilike("rationale", "CONSENT RECOVERY%").gte("proposed_at", weekAgo),
    supabase.from("manager_signals").select("id", { count: "exact", head: true })
      .eq("brokerage_id", brokerageId).eq("signal_type", "contact_withdrawn").eq("status", "consumed").gte("created_at", weekAgo),
    supabase.from("manager_signals").select("id", { count: "exact", head: true })
      .eq("brokerage_id", brokerageId).eq("status", "consumed").gte("created_at", weekAgo),
    supabase.from("agent_client_messages").select("id", { count: "exact", head: true })
      .eq("brokerage_id", brokerageId).ilike("rationale", "%PEER REVIEW%DISSENTS%").gte("proposed_at", weekAgo),
    supabase.from("agent_client_messages").select("id", { count: "exact", head: true })
      .eq("brokerage_id", brokerageId).eq("status", "sent").gte("sent_at", weekAgo),
    supabase.from("agent_client_messages").select("id", { count: "exact", head: true })
      .eq("brokerage_id", brokerageId).eq("status", "proposed"),
    supabase.from("transactions").select("id", { count: "exact", head: true })
      .eq("brokerage_id", brokerageId).eq("status", "closed").gte("updated_at", weekAgo),
  ])

  // ── Finance Manager's numbers — gross commission booked this week + weighted pipeline, from the
  //    SAME pure commission math the forecaster uses (dealCommission/forecastGci) — no second formula. ──
  const [{ data: closedRows }, { data: pipelineRows }] = await Promise.all([
    supabase.from("transactions")
      .select("estimated_commission, commission_amount, commission_percentage, purchase_price")
      .eq("brokerage_id", brokerageId).eq("status", "closed").gte("updated_at", weekAgo).limit(500),
    supabase.from("transactions")
      .select("id, deal_name, property_address, estimated_commission, commission_amount, commission_percentage, purchase_price, win_probability, stage, estimated_close_date, close_date")
      .eq("brokerage_id", brokerageId).in("status", [...TRANSACTION_STATUSES_OPEN]).is("deleted_at", null).limit(500),
  ])
  const gciClosedThisWeek = ((closedRows ?? []) as any[]).reduce((s, t) => s + dealCommission(t), 0)
  const gciWeightedPipeline = forecastGci(0, toPipeline((pipelineRows ?? []) as any[]), now).weightedPipeline

  // Compliance Officer's week — the ledger this PR now writes (gate_name='compliance_preflight').
  const { data: ledgerRows } = await supabase.from("compliance_events")
    .select("severity, allowed, details")
    .eq("brokerage_id", brokerageId).eq("gate_name", PREFLIGHT_GATE).gte("created_at", weekAgo).limit(2000)
  const led = summarizeComplianceLedger((ledgerRows ?? []) as any[])

  // The trust deltas — from the SAME policy ledger every autonomy decision lives on.
  const [grantsWk, actsWk, conflictsWk] = await Promise.all([
    supabase.from("policy_decisions").select("id", { count: "exact", head: true })
      .eq("brokerage_id", brokerageId).eq("target_type", "autonomy_grant")
      .eq("recommended_action", "autonomy_granted").gte("created_at", weekAgo),
    supabase.from("policy_decisions").select("id", { count: "exact", head: true })
      .eq("brokerage_id", brokerageId)
      .in("recommended_action", ["auto_adopted_granted", "auto_tracked_granted", "auto_approved_by_grant"])
      .gte("created_at", weekAgo),
    supabase.from("policy_decisions").select("id", { count: "exact", head: true })
      .eq("brokerage_id", brokerageId).eq("target_type", "transaction_deadline")
      .eq("recommended_action", "confirm_deadline_correction").gte("created_at", weekAgo),
  ])

  const weekStart = new Date(now.getTime() - 7 * 86_400_000)
  const week: WeekInBusiness = {
    weekLabel: `the week of ${weekStart.toISOString().slice(0, 10)}`,
    teamPlays: plays.count ?? 0,
    fireDrills: drills.count ?? 0,
    whispers: whispers.count ?? 0,
    consentFallbacks: fallbacks.count ?? 0,
    withdrawnRespectfully: withdraws.count ?? 0,
    handoffs: handoffs.count ?? 0,
    dissents: dissents.count ?? 0,
    proposalsSent: sent.count ?? 0,
    proposalsPending: pending.count ?? 0,
    dealsClosed: closed.count ?? 0,
    gciClosedThisWeek,
    gciWeightedPipeline,
    complianceReviewed: led.total,
    complianceAdvisories: led.advisory + led.blocked,
    complianceReleasedOverObjection: led.approvedDespiteAdvisory,
    autonomyGrantsThisWeek: grantsWk.count ?? 0,
    autonomousActsThisWeek: actsWk.count ?? 0,
    docConflictsCaughtThisWeek: conflictsWk.count ?? 0,
  }

  // ── The partners: the people who read the WHOLE tenant's books ──
  // WAVE 159 (lane 159A1 — reach audit §7.2 "the partners-meeting GCI memo goes tenant-wide to office brokers"; report Q33
  // "owners tenant wide, brokers per location"; CLAUDE.md §5 "never the business's net to every agent"). The memo states the
  // TENANT's booked gross commission and weighted pipeline. It went to every finance-tier user type — an office broker of a
  // multi-office tenant got every office's money — and, when the tenant had no such user, to up to ten AGENTS. Now:
  //   · leadership: the finance tier, kept only where the person's reach is the whole tenant (lane 159A0's list scope,
  //     kind "tenant": the owner, the broker of a single-office tenant, a team lead whose team IS the tenant);
  //   · no such person: the tenancy's own principal only — a solo-tier agent (isSoloTierPrincipal) or the lead of a team-tier
  //     tenant's one team (resolveTenantPrincipalTeamLead) — never the rank-and-file agents.
  // Every read is read: a roster that cannot be read sends no meeting (fail closed), never a meeting to the wrong people.
  const { resolveAgentWorkListScope } = await import("@/lib/auth/agent-work-oversight")
  type Partner = { id: string; first_name: string | null }
  let audience: Partner[] = []
  const { data: leaders, error: leadersErr } = await supabase.from("users")
    .select("id, first_name, user_type").eq("brokerage_id", brokerageId).in("user_type", [...BROKERAGE_FINANCE_ADMIN_USER_TYPES]).limit(50)
  if (leadersErr) return { meetings: 0, video: 0, audio: 0, memo: 0, reel: "refused", reelReason: "The leadership roster could not be read — no meeting was sent this week." }
  for (const u of (leaders ?? []) as Array<Partner & { user_type: string | null }>) {
    if (audience.length >= 10) break
    const reach = await resolveAgentWorkListScope(supabase, { userId: u.id, brokerageId, userType: u.user_type })
    if (reach.ok && reach.scope.kind === "tenant") audience.push({ id: u.id, first_name: u.first_name })
  }
  if (audience.length === 0 && (leaders ?? []).length === 0) {
    const { data: agents, error: agentsErr } = await supabase.from("agents")
      .select("user_id").eq("brokerage_id", brokerageId).not("user_id", "is", null).limit(10)
    const ids = Array.from(new Set(((agents ?? []) as Array<{ user_id: string }>).map((a) => a.user_id)))
    if (!agentsErr && ids.length > 0) {
      const { data: us, error: usErr } = await supabase.from("users").select("id, first_name, user_type").in("id", ids).eq("brokerage_id", brokerageId).limit(10)
      const { isSoloTierPrincipal } = await import("@/lib/kernel/compliance/representation-gate")
      const { resolveTenantPrincipalTeamLead } = await import("@/lib/auth/resolve-user-role")
      for (const u of (usErr ? [] : us ?? []) as Array<Partner & { user_type: string | null }>) {
        const solo = await isSoloTierPrincipal(supabase, { brokerageId, userType: u.user_type })
        const lead = solo.ok && solo.isSolo ? null : await resolveTenantPrincipalTeamLead(supabase as never, u.id, brokerageId)
        if ((solo.ok && solo.isSolo) || (lead?.ok && lead.isPrincipal)) audience.push({ id: u.id, first_name: u.first_name })
      }
    }
  }

  let meetings = 0, video = 0, audio = 0, memo = 0
  let avatarClipUrl: string | null = null
  let avatarClipDurationSeconds: number | null = null
  let avatarUserId: string | null = null
  for (const user of audience) {
    // One meeting per user per week.
    const { data: already } = await supabase.from("notifications").select("id")
      .eq("user_id", user.id).eq("type", "partners_meeting")
      .gte("created_at", new Date(now.getTime() - 6 * 86_400_000).toISOString())
      .limit(1).maybeSingle()
    if (already) continue

    const script = composePartnersMeetingScript(week, user.first_name)
    const media = await producer(script, user.id)
    const { error } = await supabase.from("notifications").insert({
      user_id: user.id, brokerage_id: brokerageId, type: "partners_meeting",
      title: `🗓 Partners' meeting — ${week.weekLabel}`,
      body: media ? `${script}\n\n▶ ${media.kind === "video" ? "Watch" : "Listen"}: ${media.url}` : script,
      priority: "medium", is_read: false,
    })
    if (error) continue
    meetings += 1
    if (media?.kind === "video") {
      video += 1
      if (avatarClipUrl == null) { avatarClipUrl = media.url; avatarClipDurationSeconds = media.durationSeconds ?? null }
      avatarUserId = avatarUserId ?? user.id
    }
    else if (media?.kind === "audio") audio += 1
    else memo += 1
  }

  // ── The SHOW: one PartnersMeetingReel render per brokerage per week — the
  // same earned numbers as branded 1080p stat cards, with the D-ID avatar clip
  // (the broker's cloned voice, already generated above) in the PIP. Queued on
  // the shared render rail; the Monday ?phase=deliver sweep notifies leadership.
  // Best-effort — a render-queue hiccup never blocks the meeting itself, but
  // its disposition is REPORTED, not swallowed (a zero-activity week yields
  // `cards: []`, which the contract refuses; the caller must be able to see
  // "refused" rather than infer it from a missing video on Monday). ──
  let reel: ReelQueueOutcome
  try {
    reel = await queuePartnersMeetingReel(supabase, {
      brokerageId, week, avatarVideoUrl: avatarClipUrl,
      avatarDurationSeconds: avatarClipDurationSeconds,
      agentUserId: avatarUserId ?? audience[0]?.id ?? null, now,
    })
  } catch (e) {
    reel = { status: "failed", reason: e instanceof Error ? e.message : String(e) }
  }

  return {
    meetings, video, audio, memo,
    reel: reel.status,
    ...(reel.status === "queued" ? {} : { reelReason: reel.reason }),
  }
}

/** entity_type on the weekly show's render row (dedupe + delivery-sweep key). */
export const PARTNERS_MEETING_REEL_ENTITY = "partners_meeting_reel"

/** Queue ONE weekly-show render per brokerage per week, branded from the live
 *  tenant brand tables, with a branded VideoCoverThumb pass. Idempotent on the
 *  render ledger (entity + 6-day window). Returns the disposition, never a
 *  bare boolean (see ReelQueueOutcome). */
export async function queuePartnersMeetingReel(
  supabase: Svc,
  p: {
    brokerageId: string; week: WeekInBusiness; avatarVideoUrl: string | null
    /** D-ID's OWN measured render duration for the avatar clip (wave 62) —
     *  see MeetingProducer's docstring. Optional + additive. */
    avatarDurationSeconds?: number | null
    agentUserId: string | null; now: Date
  },
): Promise<ReelQueueOutcome> {
  const sinceIso = new Date(p.now.getTime() - 6 * 86_400_000).toISOString()
  const { data: existing } = await supabase.from("remotion_composition_renders").select("id")
    .eq("brokerage_id", p.brokerageId).eq("composition_id", "PartnersMeetingReel")
    .eq("entity_type", PARTNERS_MEETING_REEL_ENTITY).eq("entity_id", p.brokerageId)
    .gte("created_at", sinceIso).limit(1).maybeSingle()
  if (existing) return { status: "already_queued", reason: "one show per brokerage per week; this week's row exists" }

  const { resolveReelBrand } = await import("@/lib/video/reel-brand")
  const { resolveVideoIdentity } = await import("@/lib/video/video-identity")
  const [brand, identity] = await Promise.all([
    resolveReelBrand(supabase, p.brokerageId),
    // The named ASSISTANT hosts the show (photo PIP + on-screen name) — the
    // owner rule: reporting is presented TO the human, not BY the human.
    resolveVideoIdentity(supabase, { brokerageId: p.brokerageId, agentUserId: p.agentUserId, purpose: "internal_report" }),
  ])
  const { buildPartnersMeetingRenderRequest } = await import("@/lib/intelligence/partners-meeting-reel-props")
  const req = buildPartnersMeetingRenderRequest(p.week, {
    agentName: identity.speakerName, avatarVideoUrl: p.avatarVideoUrl,
    avatarDurationSeconds: p.avatarDurationSeconds ?? null,
    agentPhotoUrl: identity.avatarPhotoUrl, brand,
  })
  const props = req.inputProps as unknown as Record<string, unknown>
  // THE CONTENT GATE, before any spend (the voiceover below is a TTS call) and
  // before the insert — the same question the render backstop asks. Every
  // `cards.push` in partners-meeting-reel-props.ts is gated on a count > 0, so
  // a zero-activity week yields `cards: []`; the contract reads that as
  // unsupplied, render-composition would cancel the row, and this function
  // used to return `true` for it. Refused by NAME instead.
  const { missingContentProps, describeMissingContent } = await import("@/lib/remotion/content-contract")
  const missing = missingContentProps(req.compositionId, props)
  if (missing.length > 0) {
    const reason = describeMissingContent(req.compositionId, missing)
    console.warn(`[partners-meeting] ${req.compositionId} for brokerage ${p.brokerageId} skipped — ${reason}`)
    return { status: "refused", reason }
  }
  // Voice on every video (owner rule): the assistant NARRATES the show in its
  // own voice — the same script the reel shows as cards. Best-effort; silent
  // video when no voice is configured, never a blocked render.
  const { prepareReelVoiceover } = await import("@/lib/video/reel-voiceover")
  // INTERNAL/BOARD-FACING (owner ruling, wave 51): the Partners' Meeting is
  // the AI team reporting TO the brokerage's own people, never a contact —
  // DEFAULT_LANGUAGE explicitly, never a second "en" literal (§6).
  const { DEFAULT_LANGUAGE } = await import("@/lib/video/multilingual-reel")
  // ONE VOICE, NOT TWO (wave 90, lane 90E — found by the lane's real render of
  // this composition on the avatar path). When the broker's D-ID clip rides the
  // PIP it already SPEAKS the same recap (composePartnersMeetingScript is the
  // one source of both), through an unmuted <Video> in the composition; the
  // assistant's mp3 muxed under it by the coordinator (voiceover_url) spoke the
  // sentence twice, over itself — the same defect section-narration-
  // orchestrator closed for the presentation lane. D-ID first (owner): the
  // clip narrates; the assistant narrates only when no clip does. The clip's
  // measured length (avatarDurationSeconds) sizes the show through
  // narrationLengthFromProps, which reads it ahead of the word estimate below.
  const narratesByAvatar = typeof props.avatarVideoUrl === "string" && props.avatarVideoUrl.length > 0
  // WHO PRESENTS IT, IN THE FRAME AND AT THE RENDER DOOR (lane MD2b, P2-5 / P1-1). The clip is a computer-generated presenter:
  // the named AI ASSISTANT (never the agent — `ai_stock`, so the door never judges it on a person's face) or, with no assistant,
  // the agent's own face (`twin`). PartnersMeetingReel prints presenterDisclosureOf(presenter) in the frame. The assistant's
  // V4 face is named (`likenessId`) so the door asks it; an agent-fronted show names its agent (agent_user_id below), so the door
  // asks that agent's grant and their withdrawal finds the row — with neither, the door could not say whose face it shows.
  const agentFronted = narratesByAvatar && identity.kind === "agent" && !!p.agentUserId
  if (narratesByAvatar) {
    props.presenter = { mode: identity.kind === "agent" ? "twin" : "ai_stock" }
    if (identity.expressiveAvatarId) props.likenessId = identity.expressiveAvatarId
  }
  const vo = narratesByAvatar ? null : await prepareReelVoiceover({
    brokerageId: p.brokerageId, narration: req.inputProps.narration,
    voiceId: identity.voiceId, renderKey: `partners-${p.brokerageId.slice(0, 8)}`,
    languageCode: DEFAULT_LANGUAGE,
  })
  if (vo) props.voiceover_url = vo.url
  // THE SHOW IS AS LONG AS THE RECAP (wave 78, lib/video/duration-model.ts):
  // the measured narration length is staged so Root.tsx's calculateMetadata
  // sizes PartnersMeetingReel to it (partners_meeting purpose: 30/60/120 s)
  // instead of packing every week into the same fixed frame count.
  const { spokenSecondsProps } = await import("@/lib/video/duration-model")
  Object.assign(props, spokenSecondsProps({ measuredSeconds: vo?.durationSeconds ?? null, narration: req.inputProps.narration, compositionId: req.compositionId }))
  // THE COMPANION CARD. `seoHint` is REQUIRED by the content contract on
  // VideoCoverThumb and this producer omitted it, so the card printed the
  // just-listed composition's SAMPLE sentence as this show's summary line
  // (remotion/VideoCoverThumb.tsx renders the hint under the subtitle and as the
  // hero image's alt text). It is now cut VERBATIM from the show's own
  // narration — the same script the cards show.
  //
  // CAPPED AT THE FRAMING SENTENCE (§5). composePartnersMeetingScript's second
  // paragraph is the Finance Manager's line — "…in gross commission booked this
  // week" — and this card is the og:image the moment a broker publishes the
  // render to /v/[slug]. Commission belongs on the broker's own board and
  // nowhere else, so the hint stops before the money is spoken.
  const cardSeoHint = seoHintFromNarration(req.inputProps.narration, SEO_HINT_MAX_CHARS, 1)
  const card = companionCard(VIDEO_COVER_THUMB, {
    kind: "presentation", title: "Partners' Meeting", subtitle: p.week.weekLabel, eyebrow: "THE AI TEAM'S WEEK",
    agentName: brand.brokerageName,
    brand: { primaryColor: brand.primaryColor, accentColor: brand.accentColor, brokerageName: brand.brokerageName, showEhoMark: true, ...(brand.logoUrl ? { logoUrl: brand.logoUrl } : {}) },
    seoHint: cardSeoHint,
  })
  if (card.card) props.thumbnail_props = card.card
  else console.warn(`[partners-meeting] no companion share card for brokerage ${p.brokerageId} — ${describeMissingContent(VIDEO_COVER_THUMB, card.missing)}`)
  const { recordRenderQueued } = await import("@/lib/remotion/registry")
  const r = await recordRenderQueued({
    brokerageId: p.brokerageId, compositionId: req.compositionId,
    ...(agentFronted ? { agentUserId: p.agentUserId } : {}), ...(narratesByAvatar ? { usedDidAvatar: true } : {}),
    entityType: PARTNERS_MEETING_REEL_ENTITY, entityId: p.brokerageId,
    inputProps: props, scopeType: "brokerage", scopeId: p.brokerageId, requestedVia: "cron",
  })
  if (r.ok) return { status: "queued" }
  return { status: "failed", reason: ("error" in r && typeof r.error === "string" ? r.error : null) ?? "render row insert refused" }
}

/** Monday-afternoon sweep: completed weekly shows → leadership notified. */
export async function deliverPartnersMeetingReels(supabase: Svc, now: Date = new Date()) {
  const { deliverCompletedReels } = await import("@/lib/video/reel-brand")
  return deliverCompletedReels(supabase, {
    entityType: PARTNERS_MEETING_REEL_ENTITY,
    sinceIso: new Date(now.getTime() - 6 * 86_400_000).toISOString(),
    notificationType: "partners_meeting",
    title: "This week's show is ready — your AI team on camera",
    bodyIntro: "The Partners' Meeting as a branded video: the week's plays, the money booked, and the compliance disposition.",
    // Wave 58 — the video-loop audit: partners_meeting's domain owner
    // (lib/kernel/manager-registry.ts) is campaign_orchestrator, so the
    // delivered reel's outcome signal announces there, never to asset_manager
    // itself (a self-route publishManagerSignal refuses).
    toManager: "campaign_orchestrator",
    signalType: "partners_meeting_reel_delivered",
  })
}
