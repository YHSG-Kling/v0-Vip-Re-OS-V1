/**
 * lib/listing-presentation/presell-policy.ts — WAVE 157 (lane 157M.3, owner rulings 5 and 7; F7 / F8 / W157-52 / W157-53).
 * ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
 * THE SEND AND RELEASE RULES OF THE SEVEN-DAY PRE-LISTING PRESELL, in one place, pure where it can be.
 *
 * WHAT WAS INCONSISTENT (measured at 968ce599, lib/listing-presentation/prelisting-delivery.ts):
 *   · the release proposal surfaced ONLY when every section render had settled — a render stuck in 'rendering' kept the whole
 *     programme from ever being offered for release, so the seller's seven-day runway evaporated behind one video;
 *   · the human reviewed the Remotion section renders only, then the drip sent the D-ID chapter reels (the agent's cloned face
 *     and voice) that nobody had been shown — an unapproved likeness rode out under a release that never covered it;
 *   · there was no recorded tenant mode at all: "always a human" was hard-coded, and nothing ever told an assigned person.
 *
 * THE RULE NOW (owner ruling 5): production runs autonomously. The tenant's RECORDED mode decides the release:
 *   · `base_programme` — the template copy, the price-withheld sections and the branded (non-likeness) section cards:
 *       'human_release' (default — a person releases it once, as before) or 'autonomous' (released by the deterministic gates
 *       — consent, the price guard, fair housing at the one send door — with the policy named on the receipt);
 *   · `likeness` — any artifact carrying the agent's cloned face or voice: 'human_release' (default — each artifact is
 *       released on its own, by a person, through the existing video approval door) or 'autonomous_with_consent' (the recorded,
 *       un-withdrawn voice consent lane 157G enforces at render is the authority);
 *   · `unapproved_artifact` — what a touch does when its video is not releasable: 'send_alternate' (default — the touch goes
 *       with an authorized branded card or as text, and says so) or 'hold_touch' (the touch waits, bounded, then goes with the
 *       alternate — never past the meeting);
 *   · `postal_kit` — the optional Lob letter + postcard: OFF unless the tenant enabled it with a per-kit ceiling (ruling 7: no
 *       mailed provider call without the tenant's spend settings).
 * The policy lives in brokerage_settings.settings.prelisting_presell (registered in lib/kernel/tenant-policy.ts), written only
 * through mergeBrokerageSettings by an approver seat (app/actions/command-center.ts setPrelistingPresellPolicyAction).
 * An unreadable policy is the DEFAULT, named — the default is the conservative one (a person releases, no kit is bought).
 *
 * Not server-only: the drip cron and the chain import it. No clock of its own: every caller passes the `now` it holds.
 */
import { evaluateApprovalSla, type ApprovalSlaLevel } from "@/lib/kernel/approval-sla"

export const PRELISTING_PRESELL_POLICY_KEY = "prelisting_presell"

export type BaseProgrammeMode = "human_release" | "autonomous"
export type LikenessMode = "human_release" | "autonomous_with_consent"
export type UnapprovedArtifactMode = "send_alternate" | "hold_touch"

export interface PresellPolicy {
  baseProgramme: BaseProgrammeMode
  likeness: LikenessMode
  unapprovedArtifact: UnapprovedArtifactMode
  postalKit: { enabled: boolean; maxUsdPerKit: number | null }
}

export type PresellPolicySource = "default" | "tenant" | "default_unreadable"

export const DEFAULT_PRESELL_POLICY: PresellPolicy = Object.freeze({
  baseProgramme: "human_release",
  likeness: "human_release",
  unapprovedArtifact: "send_alternate",
  postalKit: Object.freeze({ enabled: false, maxUsdPerKit: null }),
}) as PresellPolicy

/** PURE — a stored value held to the vocabulary. Anything outside it is the default for THAT field (never a guess). */
export function resolvePresellPolicy(raw: unknown): { policy: PresellPolicy; source: "default" | "tenant" } {
  if (!raw || typeof raw !== "object") return { policy: { ...DEFAULT_PRESELL_POLICY, postalKit: { ...DEFAULT_PRESELL_POLICY.postalKit } }, source: "default" }
  const r = raw as Record<string, unknown>
  const kit = (r.postal_kit && typeof r.postal_kit === "object" ? r.postal_kit : {}) as Record<string, unknown>
  const cap = typeof kit.max_usd_per_kit === "number" && Number.isFinite(kit.max_usd_per_kit) && kit.max_usd_per_kit > 0 ? kit.max_usd_per_kit : null
  return {
    policy: {
      baseProgramme: r.base_programme === "autonomous" ? "autonomous" : "human_release",
      likeness: r.likeness === "autonomous_with_consent" ? "autonomous_with_consent" : "human_release",
      unapprovedArtifact: r.unapproved_artifact === "hold_touch" ? "hold_touch" : "send_alternate",
      // A kit is bought only when it is switched on AND carries a real ceiling — "enabled" with no number spends nothing.
      postalKit: { enabled: kit.enabled === true && cap !== null, maxUsdPerKit: cap },
    },
    source: "tenant",
  }
}

/** The tenant's recorded policy, tenant-pinned. A refused read is the conservative default, NAMED (fail closed). */
export async function loadPresellPolicy(svc: { from: (t: string) => any }, brokerageId: string): Promise<{ policy: PresellPolicy; source: PresellPolicySource }> {
  const { data, error } = await svc.from("brokerage_settings").select("settings").eq("brokerage_id", brokerageId).maybeSingle()
  if (error) {
    console.error(`[presell-policy] policy unreadable for ${brokerageId} — the conservative default applies (a person releases, no kit is bought):`, error.message)
    return { policy: resolvePresellPolicy(null).policy, source: "default_unreadable" }
  }
  const settings = ((data as { settings?: Record<string, unknown> } | null)?.settings ?? {}) as Record<string, unknown>
  return resolvePresellPolicy(settings[PRELISTING_PRESELL_POLICY_KEY])
}

// ── Likeness ────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The facts a video row carries about whose face / voice it uses (ai_video_projects or remotion_composition_renders). */
export interface ArtifactLikenessFacts {
  source: "ai_video_project" | "remotion_render"
  /** ai_video_projects.video_provider ('did' = an avatar render). */
  videoProvider?: string | null
  providerAvatarId?: string | null
  providerVoiceId?: string | null
  /** remotion_composition_renders.used_did_avatar / used_voiceover / input_props.voiceoverUrl. */
  usedDidAvatar?: boolean | null
  usedVoiceover?: boolean | null
  voiceoverUrl?: string | null
}

/** PURE — does this artifact speak or appear as the agent? A D-ID project always does; a Remotion card only with a cloned voiceover or an avatar track. */
export function artifactCarriesLikeness(f: ArtifactLikenessFacts): boolean {
  if (f.source === "ai_video_project") return f.videoProvider === "did" || !!f.providerAvatarId || !!f.providerVoiceId
  return f.usedDidAvatar === true || f.usedVoiceover === true || !!f.voiceoverUrl
}

export interface ArtifactReleaseInput {
  likeness: boolean
  /** ai_video_projects.approval_status (the existing approval door's verdict); null for a Remotion render. */
  approvalStatus?: string | null
  /** A Remotion likeness render a person was SHOWN in the released base-programme review (action_input.video_renders). */
  reviewedInRelease?: boolean
  /** WAVE 158 (158E): false when the approval / review was of an EARLIER revision (the video was re-rendered after it was approved,
   *  or the reviewed output URL is not the one that would be sent). An approval binds the exact rendered revision a person saw. */
  revisionCurrent?: boolean
  /** WAVE 158 (158E): the agent's voice consent read AT SEND (lib/did/voice-consent.ts readVoiceConsent). The tenant's autonomous
   *  likeness mode releases only while it is `live`; null/undefined means nobody checked, which is not consent (fail closed). */
  consentAtSend?: "live" | "revoked" | "missing" | "unreadable" | null
  /** WAVE 158 (158E): the script postcheck came back needs_review. Nobody has seen a tenant-policy likeness, so a flagged one waits for a person. */
  reviewPending?: boolean
  policy: PresellPolicy
}

/** PURE — may THIS artifact reach the seller? A non-likeness card rides the base programme; a likeness needs its own authority. */
export function decideArtifactRelease(i: ArtifactReleaseInput): { approved: boolean; by: "not_likeness" | "human" | "tenant_policy" | null; reason: string } {
  if (!i.likeness) return { approved: true, by: "not_likeness", reason: "a branded card with no cloned face or voice rides the released base programme" }
  if (i.approvalStatus === "rejected") return { approved: false, by: null, reason: "a person rejected this likeness video — it is never sent" }
  const stale = i.revisionCurrent === false
  if ((i.approvalStatus === "approved" || i.approvalStatus === "published") && !stale) return { approved: true, by: "human", reason: "a person approved this exact rendered revision of the likeness video" }
  if (i.reviewedInRelease && !stale) return { approved: true, by: "human", reason: "a person reviewed this exact likeness render when releasing the programme" }
  if (i.policy.likeness === "autonomous_with_consent") {
    if (i.consentAtSend !== "live") return { approved: false, by: null, reason: `the tenant's autonomous mode releases likeness only under the agent's live voice consent, and at send it is ${i.consentAtSend ?? "unchecked"}` }
    if (i.reviewPending) return { approved: false, by: null, reason: "the likeness video's script check asked for review and nobody has seen it — a person releases it" }
    return { approved: true, by: "tenant_policy", reason: "the tenant's recorded mode releases likeness under the agent's voice consent, read live at send" }
  }
  if (stale) return { approved: false, by: null, reason: "the likeness video was re-rendered after a person approved it — the approval was of an earlier revision, so a person releases this one" }
  return { approved: false, by: null, reason: "the tenant's recorded mode needs a person to release a video with the agent's cloned face or voice, and none has yet" }
}

/**
 * WAVE 158 (158E) — the agent's voice consent, read AT SEND, through the ONE gate (lib/did/voice-consent.ts readVoiceConsent —
 * imported, never restated). No voice id on the artifact → `missing`; a throw → `unreadable`. decideArtifactRelease releases a
 * tenant-policy likeness only on `live`.
 */
export async function readLikenessConsentAtSend(svc: unknown, voiceId: string | null): Promise<"live" | "revoked" | "missing" | "unreadable"> {
  if (!voiceId) return "missing"
  try {
    const { readVoiceConsent } = await import("@/lib/did/voice-consent")
    return (await readVoiceConsent(svc as never, voiceId)).state
  } catch { return "unreadable" }
}

// ── The touch's video decision ──────────────────────────────────────────────────────────────────────────────────────────

export type TouchArtifactState = "ready" | "held_for_approval" | "rejected" | "failed" | "stuck" | "wrong_attribution" | "not_configured" | "none"
export type TouchAlternate = "branded_card" | "text_only"

export interface TouchVideoInput {
  /** What the chosen (primary) artifact is: its resolver state, whether it may be released, and why not. */
  primary: { state: "ready" | "in_progress" | "none"; releasable: boolean; reason: string; artifactState?: TouchArtifactState }
  /** An authorized non-likeness branded card that is READY (the section's own Remotion render), if any. */
  brandedCardReady: boolean
  policy: PresellPolicy
  now: Date
  /** When the touch came due (presentation_sections.scheduled_for). */
  dueAt: string | null
  appointmentAt: string | null
  /** How long a due touch may wait for a render / an approval before it goes with its alternate (the drip's REEL_WAIT_HOURS). */
  waitHours: number
}

export interface TouchVideoDecision {
  action: "send_reel" | "send_alternate" | "hold"
  alternate: TouchAlternate | null
  artifactState: TouchArtifactState
  /** Until when a hold lasts (never past 12h before the meeting). */
  holdUntil: string | null
  reason: string
}

/** PURE — the latest a touch may wait: due + waitHours, never later than 12h before the appointment. */
function touchWaitDeadline(dueAt: string | null, appointmentAt: string | null, waitHours: number): number | null {
  const due = dueAt ? Date.parse(dueAt) : NaN
  if (!Number.isFinite(due)) return null
  let until = due + waitHours * 3_600_000
  const appt = appointmentAt ? Date.parse(appointmentAt) : NaN
  if (Number.isFinite(appt)) until = Math.min(until, appt - 12 * 3_600_000)
  return until
}

/**
 * PURE — what rides THIS touch. A ready, releasable reel goes; a render genuinely in flight waits a bounded time; anything
 * else (failed, stuck past the wait, never configured, wrong agent / tenant, or a likeness nobody released) is SUPPRESSED and
 * the touch goes with an authorized alternate — the branded card when one is ready, else text — unless the tenant chose to
 * hold the touch while an approval is pending, which is still bounded by the same deadline. Never a fake playable link.
 */
export function decideTouchVideo(i: TouchVideoInput): TouchVideoDecision {
  const deadline = touchWaitDeadline(i.dueAt, i.appointmentAt, i.waitHours)
  const canWait = deadline !== null && deadline > i.now.getTime()
  const alt: TouchAlternate = i.brandedCardReady ? "branded_card" : "text_only"
  const p = i.primary
  if (p.state === "ready" && p.releasable) return { action: "send_reel", alternate: null, artifactState: "ready", holdUntil: null, reason: p.reason }
  if (p.state === "in_progress") {
    // A READY video beats a pending one (the resolver's own precedence): the branded card goes now, said as the alternate.
    if (i.brandedCardReady) return { action: "send_alternate", alternate: "branded_card", artifactState: "stuck", holdUntil: null, reason: "the chapter video is still rendering — the ready branded card went instead of waiting" }
    if (canWait) return { action: "hold", alternate: null, artifactState: "stuck", holdUntil: new Date(deadline!).toISOString(), reason: "the video is still rendering — the touch waits a bounded time for it" }
    return { action: "send_alternate", alternate: alt, artifactState: "stuck", holdUntil: null, reason: `the video was still rendering ${i.waitHours}h after the touch came due — suppressed; the touch went ${alt === "branded_card" ? "with the branded card" : "as text"}` }
  }
  if (p.state === "ready" && !p.releasable) {
    const state = p.artifactState ?? "held_for_approval"
    if (state === "held_for_approval" && i.policy.unapprovedArtifact === "hold_touch" && canWait) {
      return { action: "hold", alternate: null, artifactState: state, holdUntil: new Date(deadline!).toISOString(), reason: `${p.reason} — the tenant holds the touch for the approval until ${new Date(deadline!).toISOString()}` }
    }
    return { action: "send_alternate", alternate: alt, artifactState: state, holdUntil: null, reason: `${p.reason} — the video was suppressed; the touch went ${alt === "branded_card" ? "with the branded card" : "as text"}` }
  }
  return { action: "send_alternate", alternate: alt, artifactState: p.artifactState ?? "none", holdUntil: null, reason: `${p.reason} — no video claim is made; the touch went ${alt === "branded_card" ? "with the branded card" : "as text"}` }
}

// ── Approval escalation (driven by time left, not age) ────────────────────────────────────────────────────────────────

/** PURE — the deadline an approval races: the touch it is for, or the meeting, whichever comes first. */
export function approvalDeadline(touchDueAt: string | null, appointmentAt: string | null): string | null {
  const t = [touchDueAt, appointmentAt].map((x) => (x ? Date.parse(x) : NaN)).filter(Number.isFinite) as number[]
  return t.length ? new Date(Math.min(...t)).toISOString() : null
}

export type ApprovalEscalation = { level: ApprovalSlaLevel; priority: "medium" | "high"; urgent: boolean; hoursLeft: number | null; expired: boolean }

/**
 * PURE — how loud an open approval is. Escalates on the TIME REMAINING to its deadline (48h → due, 24h → breached) and on its
 * own age (the existing approval SLA); a deadline already passed is EXPIRED — the touch it was for has gone with its alternate
 * or the meeting has happened, and the approval is closed on the record (never sent late).
 */
export function escalateApproval(proposedAt: string | null, deadlineIso: string | null, now: Date): ApprovalEscalation {
  const sla = evaluateApprovalSla(proposedAt, now, { deadlineIso })
  const hoursLeft = deadlineIso ? Math.round(((Date.parse(deadlineIso) - now.getTime()) / 3_600_000) * 10) / 10 : null
  const expired = hoursLeft !== null && hoursLeft <= 0
  // tasks.priority carries only the values its live writers use (medium / high); URGENT rides on the task's title and tag.
  return { level: sla.level, priority: sla.level === "ok" ? "medium" : "high", urgent: sla.level === "breached", hoursLeft, expired }
}

// ── The optional postal kit (ruling 7) ──────────────────────────────────────────────────────────────────────────────────

/** Lob first-class transit in calendar days, per piece (the chain's own published band: postcards 4–7, letters 5–8). */
export const POSTAL_TRANSIT_DAYS: Readonly<Record<"letter" | "postcard", { min: number; max: number }>> = Object.freeze({ letter: { min: 5, max: 8 }, postcard: { min: 4, max: 7 } })

/** PURE — the truthful arrival window for a kit mailed now, and whether its LATEST arrival still lands a full day before the meeting. */
export function estimateKitArrival(pieces: Array<"letter" | "postcard">, mailAt: Date, appointmentAt: string): { earliest: string; latest: string; arrivesBeforeMeeting: boolean } {
  const days = pieces.length ? pieces.map((p) => POSTAL_TRANSIT_DAYS[p]) : [POSTAL_TRANSIT_DAYS.letter]
  const min = Math.min(...days.map((d) => d.min)), max = Math.max(...days.map((d) => d.max))
  const earliest = new Date(mailAt.getTime() + min * 86_400_000)
  const latest = new Date(mailAt.getTime() + max * 86_400_000)
  return { earliest: earliest.toISOString(), latest: latest.toISOString(), arrivesBeforeMeeting: latest.getTime() <= Date.parse(appointmentAt) - 86_400_000 }
}

/** PURE — may the tenant's spend settings buy this kit? Off, no ceiling, or a ceiling below the pieces' cost → no provider call. */
export function decideKitSpend(policy: PresellPolicy, costUsd: number): { ok: boolean; reason: string } {
  if (!policy.postalKit.enabled) return { ok: false, reason: "tenant_postal_kit_not_enabled" }
  if (policy.postalKit.maxUsdPerKit === null) return { ok: false, reason: "tenant_postal_kit_no_ceiling" }
  if (costUsd > policy.postalKit.maxUsdPerKit) return { ok: false, reason: "tenant_postal_kit_ceiling_below_cost" }
  return { ok: true, reason: "within the tenant's per-kit ceiling" }
}
