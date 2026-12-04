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
// The gate's OWN list of states (type only — no module is loaded). This file used to spell four of them out again, and lane
// 158G's fifth, `expired`, was missing from the copy (wave 158 integration; CLAUDE.md §6).
import type { VoiceConsentState } from "@/lib/did/voice-consent"

export const PRELISTING_PRESELL_POLICY_KEY = "prelisting_presell"

// ── WAVE 159 (lane 159D, acceptance 42 — owner: "the box kit references the digital format from the qr code on the material
// within the box kit"): THE ONE ADDRESS OF THE SELLER'S DIGITAL PACKET. Measured at a695bfb14: the chapter emails linked
// /portal/listing-plan/<presentation> (section-drip sendSectionEmail, prelisting-delivery x2, each spelling the path), the
// printed leave-behind's QR pointed at the agent's PUBLIC page (meeting-kit `${origin}/p/${publicSlug}`), and the box-kit order
// handed the provider a `tracked_qr` piece with NO destination at all — three surfaces, three places. Every surface now asks this.
/** WAVE 159 (159D, acceptance 45): THE ONE TEST of the buyer path's SUBJECT TYPE (listing_presentations.presentation_type) — routing
 *  reads the row's own type and its deck stamp, never a title, a name string or a caller's say-so. */
export const BUYER_CONSULTATION_TYPE = "buyer_consultation" as const
export function isBuyerConsultationType(presentationType: unknown): boolean {
  return typeof presentationType === "string" && presentationType.trim().toLowerCase() === BUYER_CONSULTATION_TYPE
}

/** The path of the seller's private, release-gated plan page (app/portal/listing-plan/[id]) for one presentation. */
export function sellerDigitalPacketPath(presentationId: string): string {
  return `/portal/listing-plan/${encodeURIComponent(presentationId)}`
}
/** PURE. The absolute address of that page, or null when no origin is configured (a link that resolves nowhere is never printed). */
export function sellerDigitalPacketUrl(origin: string | null | undefined, presentationId: string | null | undefined): string | null {
  const o = typeof origin === "string" ? origin.trim().replace(/\/+$/, "") : ""
  const id = typeof presentationId === "string" ? presentationId.trim() : ""
  if (!/^https?:\/\//i.test(o) || !id) return null
  return `${o}${sellerDigitalPacketPath(id)}`
}

export type BaseProgrammeMode = "human_release" | "autonomous"
export type LikenessMode = "human_release" | "autonomous_with_consent"
export type UnapprovedArtifactMode = "send_alternate" | "hold_touch"

export interface PresellPolicy {
  baseProgramme: BaseProgrammeMode
  likeness: LikenessMode
  unapprovedArtifact: UnapprovedArtifactMode
  postalKit: { enabled: boolean; maxUsdPerKit: number | null }
  /** WAVE 158 (158H): the optional pre-listing BOX kit — off unless enabled with a ceiling AND a contracted provider reference. */
  boxKit?: BoxKitPolicy
}
export interface BoxKitPolicy { enabled: boolean; maxUsdPerKit: number | null; providerContractRef: string | null }

export type PresellPolicySource = "default" | "tenant" | "default_unreadable"

export const DEFAULT_PRESELL_POLICY: PresellPolicy = Object.freeze({
  baseProgramme: "human_release",
  likeness: "human_release",
  unapprovedArtifact: "send_alternate",
  postalKit: Object.freeze({ enabled: false, maxUsdPerKit: null }),
  boxKit: Object.freeze({ enabled: false, maxUsdPerKit: null, providerContractRef: null }),
}) as PresellPolicy

/** PURE — a stored value held to the vocabulary. Anything outside it is the default for THAT field (never a guess). */
export function resolvePresellPolicy(raw: unknown): { policy: PresellPolicy; source: "default" | "tenant" } {
  if (!raw || typeof raw !== "object") return { policy: { ...DEFAULT_PRESELL_POLICY, postalKit: { ...DEFAULT_PRESELL_POLICY.postalKit }, boxKit: { enabled: false, maxUsdPerKit: null, providerContractRef: null } }, source: "default" }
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
      boxKit: resolveBoxKitPolicy(r.box_kit),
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
  consentAtSend?: VoiceConsentState | null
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
export async function readLikenessConsentAtSend(svc: unknown, voiceId: string | null): Promise<VoiceConsentState> {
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

// ── WAVE 158 (lane 158H) — the OPTIONAL PRE-LISTING BOX KIT (T23) and the STORED MAILED PIECE (W157 §9 #5, appendix F C21) ──
// The box extends the postal kit above (one shipment, more pieces) behind the SAME kind of tenant setting: off by default, on
// only with a per-kit budget; it ships only with a signed provider contract on file. Trigger: the appointment booked (the
// chain's send_pre_listing_kit step). It ships ONLY with a verified mailing address, an approved budget that covers it, a
// contracted provider and — before anyone is told it shipped — a carrier receipt. Too short a runway, or any condition unmet →
// the DIGITAL kit and one honest notice to the agent. Nothing ever says a box ARRIVED without a carrier delivery scan. No
// provider is contracted in this wave: the provider leg is the dormant contract below, which makes ZERO calls (owner-held).

/** PURE — the stored box-kit setting held to its vocabulary (brokerage_settings.settings.prelisting_presell.box_kit).
 * @proofSeam scripts/wave158-h-guard.ts calls resolveBoxKitPolicy directly on fixture inputs; production caller in this file: resolvePresellPolicy. */
export function resolveBoxKitPolicy(raw: unknown): BoxKitPolicy {
  const b = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>
  const cap = typeof b.max_usd_per_kit === "number" && Number.isFinite(b.max_usd_per_kit) && b.max_usd_per_kit > 0 ? b.max_usd_per_kit : null
  const ref = typeof b.provider_contract_ref === "string" && b.provider_contract_ref.trim() ? b.provider_contract_ref.trim() : null
  return { enabled: b.enabled === true && cap !== null, maxUsdPerKit: cap, providerContractRef: ref }
}

/** The pieces of the box (an original bill of materials — no third-party template prose, no third-party claims). */
export const BOX_KIT_PIECES = Object.freeze(["agent_letter", "home_story_sheet", "neighborhood_snapshot", "upgrade_questionnaire", "prep_card", "mini_booklet", "tracked_qr"] as const)
/** Production (≈3 calendar days) + parcel transit (2–5) + a day of margin; the latest arrival must land 2 days before the meeting. */
export const BOX_KIT_LEAD = Object.freeze({ productionDays: 3, transitMin: 2, transitMax: 5, marginDays: 1, arriveBeforeMeetingDays: 2 })

/** THE PROVIDER CONTRACT (dormant). A real provider implements it only after the owner signs a contract; until then nothing calls out. */
export interface BoxKitProvider {
  key: string | null
  contracted: boolean
  /** The contracted per-kit price; null = no quote (the box cannot be budgeted, so it does not ship). */
  quoteUsd?: number | null
  /** Order the box. Returns the provider's order id and, once handed to a carrier, its receipt / tracking number (and what it
   *  charged, when it says — otherwise the contracted quote is the expense). The recorded door is box-kit-order.ts. */
  ship?: (order: { brokerageId: string; contactId: string; idempotencyKey: string; pieces: readonly string[]; maxUsd: number; /** WAVE 159 (159D): where the printed tracked QR resolves — the seller's digital packet (sellerDigitalPacketUrl), the same page the chapter emails open. */ qrDestination?: string | null }) => Promise<{ ok: true; orderId: string; carrierReceipt: string | null; tracking: string | null; chargedUsd?: number | null } | { ok: false; reason: string; outcomeUnknown?: boolean }>
}
export const DORMANT_BOX_KIT_PROVIDER: BoxKitProvider = Object.freeze({ key: null, contracted: false })

export interface BoxKitDecision { mode: "ship" | "digital"; reasons: string[]; latestArrival: string; agentNotice: string | null }

const BOX_WHY: Record<string, string> = {
  box_kit_not_enabled: "the box kit is not switched on for your workspace",
  box_kit_no_budget: "no per-kit budget is set",
  box_kit_budget_below_cost: "the per-kit budget is below the kit's cost",
  box_kit_cost_unquoted: "no provider has quoted a price for the box",
  box_kit_provider_not_contracted: "no print-and-ship provider is under contract",
  no_verified_mailing_address: "the seller has no verified mailing address",
  runway_too_short_for_postal_delivery: "the meeting is too soon for a box to arrive in time",
  box_kit_qr_destination_unknown: "the seller's digital packet page is not known yet, so the box's QR code would have nowhere to point",
}

/** PURE — ship a box, or send the digital kit? Every unmet condition is named. `now` is the caller's clock. */
export function decideBoxKit(a: { policy: PresellPolicy; verifiedAddress: boolean; appointmentAt: string; now: Date; costUsd: number | null; provider: Pick<BoxKitProvider, "contracted" | "key">; /** WAVE 159 (159D): the QR's destination as the caller resolved it. A caller that names the key with null (no packet page to point at) gets no box; omitted = a caller that predates the packet rule. */ qrDestination?: string | null }): BoxKitDecision {
  const box = a.policy.boxKit ?? { enabled: false, maxUsdPerKit: null, providerContractRef: null }
  const days = BOX_KIT_LEAD.productionDays + BOX_KIT_LEAD.transitMax + BOX_KIT_LEAD.marginDays
  const latest = new Date(a.now.getTime() + days * 86_400_000)
  const reasons: string[] = []
  if ("qrDestination" in a && !a.qrDestination) reasons.push("box_kit_qr_destination_unknown")
  if (!box.enabled) reasons.push("box_kit_not_enabled")
  if (box.maxUsdPerKit === null) reasons.push("box_kit_no_budget")
  else if (a.costUsd === null || !Number.isFinite(a.costUsd)) reasons.push("box_kit_cost_unquoted")
  else if (a.costUsd > box.maxUsdPerKit) reasons.push("box_kit_budget_below_cost")
  if (!box.providerContractRef || !a.provider.contracted) reasons.push("box_kit_provider_not_contracted")
  if (!a.verifiedAddress) reasons.push("no_verified_mailing_address")
  const at = Date.parse(a.appointmentAt)
  if (!Number.isFinite(at) || latest.getTime() > at - BOX_KIT_LEAD.arriveBeforeMeetingDays * 86_400_000) reasons.push("runway_too_short_for_postal_delivery")
  if (!reasons.length) return { mode: "ship", reasons: [], latestArrival: latest.toISOString(), agentNotice: null }
  // A notice only when the tenant ASKED for boxes — a workspace that never enabled them is not told about a box every booking.
  const notice = box.enabled ? `No box was sent for this appointment because ${reasons.map((r) => BOX_WHY[r] ?? r).join(", and ")}. The seller gets the digital kit instead; hand over the printed leave-behind at the meeting.` : null
  return { mode: "digital", reasons, latestArrival: latest.toISOString(), agentNotice: notice }
}

/** PURE — what may be SAID about a box: shipped only with a carrier receipt, delivered only with a carrier delivery scan. */
export function boxKitDeliveryClaim(s: { orderId: string | null; carrierReceipt: string | null; deliveryScanAt: string | null }): { state: "not_shipped" | "ordered_not_shipped" | "shipped" | "delivered"; text: string } {
  if (!s.orderId) return { state: "not_shipped", text: "No box was ordered." }
  if (!s.carrierReceipt) return { state: "ordered_not_shipped", text: "The box is ordered but no carrier receipt is on file yet — it is not shipped." }
  if (!s.deliveryScanAt) return { state: "shipped", text: `Shipped (carrier receipt ${s.carrierReceipt}); delivery not confirmed.` }
  return { state: "delivered", text: `Delivered per the carrier's scan at ${s.deliveryScanAt}.` }
}

export type BoxKitPlan = BoxKitDecision & { shipment: { orderId: string | null; carrierReceipt: string | null; tracking: string | null; outcomeUnknown: boolean; error: string | null }; claim: ReturnType<typeof boxKitDeliveryClaim> }

/**
 * The chain's door (send_pre_listing_kit): decide, and only on "ship" call the contracted provider ONCE under an idempotency
 * key. An unknown outcome is NOT retried here (reconcile with the provider first). Returns what may be claimed.
 */
export async function planPrelistingBoxKit(a: { brokerageId: string; contactId: string; appointmentId: string | null; policy: PresellPolicy; verifiedAddress: boolean; appointmentAt: string; now: Date; costUsd?: number | null; provider?: BoxKitProvider; qrDestination?: string | null }): Promise<BoxKitPlan> {
  const provider = a.provider ?? DORMANT_BOX_KIT_PROVIDER
  const d = decideBoxKit({ policy: a.policy, verifiedAddress: a.verifiedAddress, appointmentAt: a.appointmentAt, now: a.now, costUsd: a.costUsd ?? provider.quoteUsd ?? null, provider, ...("qrDestination" in a ? { qrDestination: a.qrDestination ?? null } : {}) })
  const none = { orderId: null, carrierReceipt: null, tracking: null, outcomeUnknown: false, error: null }
  const notShipped = boxKitDeliveryClaim({ orderId: null, carrierReceipt: null, deliveryScanAt: null })
  if (d.mode !== "ship" || !provider.ship) return { ...d, ...(d.mode === "ship" ? { mode: "digital" as const, reasons: ["box_kit_provider_not_contracted"], agentNotice: `No box was sent because ${BOX_WHY.box_kit_provider_not_contracted}. The seller gets the digital kit instead.` } : {}), shipment: none, claim: notShipped }
  const r = await provider.ship({ brokerageId: a.brokerageId, contactId: a.contactId, idempotencyKey: `prelisting_box_kit:${a.brokerageId}:${a.appointmentId ?? a.contactId}`, pieces: BOX_KIT_PIECES, maxUsd: a.policy.boxKit!.maxUsdPerKit!, qrDestination: a.qrDestination ?? null })
  if (!r.ok) return { ...d, mode: "digital", reasons: [r.outcomeUnknown ? "provider_outcome_unknown_reconcile_before_retry" : "provider_refused"], agentNotice: `The box could not be confirmed as ordered (${r.reason}). The seller gets the digital kit; nothing is re-ordered until the provider's record is checked.`, shipment: { ...none, outcomeUnknown: !!r.outcomeUnknown, error: r.reason }, claim: notShipped }
  return { ...d, shipment: { orderId: r.orderId, carrierReceipt: r.carrierReceipt, tracking: r.tracking, outcomeUnknown: false, error: null }, claim: boxKitDeliveryClaim({ orderId: r.orderId, carrierReceipt: r.carrierReceipt, deliveryScanAt: null }) }
}

/**
 * PURE — THE STORED MAILED PIECE (W157 §9 #5 / C21): what the provider was handed (a rendered letter's exact HTML, the rendered
 * postcard sides' URLs, or the static template id it fell back to), its sha256 and size (the caller hashes the exact bytes), the
 * version, who released it and the delivery record the provider returned. An accepted order is never a delivery.
 */
export function prelistingMailArtifact(a: { piece: string; mailed: { kind: "rendered_html" | "rendered_image_urls" | "provider_template"; content: string; sha256: string; byteSize: number } | null; version: number; releasedBy: string; releaseBasis: string; providerKey: string | null; orderId: string | null; success: boolean; estimatedArrival: { earliest: string; latest: string } | null }): { mailed_artifact: Record<string, unknown> | null; delivery: Record<string, unknown> } {
  return {
    mailed_artifact: a.mailed ? { piece: a.piece, kind: a.mailed.kind, sha256: a.mailed.sha256, byte_size: a.mailed.byteSize, version: a.version, released_by: a.releasedBy, release_basis: a.releaseBasis, stored_in: a.mailed.kind === "rendered_html" ? "direct_mail_campaigns.copy_text" : "direct_mail_campaigns.template_provenance.mailed_artifact.ref", ref: a.mailed.kind === "rendered_html" ? null : a.mailed.content } : null,
    delivery: { provider: a.providerKey, order_id: a.orderId, status: a.success ? "accepted_by_provider" : "refused", delivered: false, estimated_arrival: a.estimatedArrival, note: "an accepted order is not a delivery; delivery is only a carrier scan" },
  }
}
