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
import { createHash, createHmac, timingSafeEqual } from "node:crypto"
import { evaluateApprovalSla, type ApprovalSlaLevel } from "@/lib/kernel/approval-sla"
// A namespace import: proofs that stub the key module without a signer still load this file (the signer then reads as absent).
import * as secretCrypto from "@/lib/security/secret-crypto"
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
function sellerDigitalPacketPath(presentationId: string): string {
  return `/portal/listing-plan/${encodeURIComponent(presentationId)}`
}
/** PURE. The absolute address of that page, or null when no origin is configured (a link that resolves nowhere is never printed).
 *  WAVE 159 (159D, OC-30 / G159-10): with `kitVersion` (sellerBoxKitVersion) the address names the VERSIONED authorized kit —
 *  `?v=<version>` — so every printed piece and the e-mail button open the same page, and the door can tell an old print apart. */
export function sellerDigitalPacketUrl(origin: string | null | undefined, presentationId: string | null | undefined, kitVersion?: string | null): string | null {
  const o = typeof origin === "string" ? origin.trim().replace(/\/+$/, "") : ""
  const id = typeof presentationId === "string" ? presentationId.trim() : ""
  if (!/^https?:\/\//i.test(o) || !id) return null
  const v = typeof kitVersion === "string" && /^[a-f0-9]{16}$/.test(kitVersion) ? `?v=${kitVersion}` : ""
  return `${o}${sellerDigitalPacketPath(id)}${v}`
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

/**
 * WAVE 159 round Y (DG-02 — Y8 reported the presell send as the one playback door that never asked): THE TWIN GRANT, read AT SEND
 * for a touch whose video carries the agent's cloned voice or face, through the ONE interface every render, call and playback door
 * asks (lib/did/speech-route.ts checkTwinGrant — imported, never restated). A person's release approves the VIDEO; only the
 * represented person's own grant lets their voice or face reach this seller — by e-mail (the portal card carries a title, never the
 * video), a known contact, as presentation narration — and a withdrawal, a departure or a narrower grant stops it at send, whatever
 * was approved before. A licensed stock voice needs no clone grant. A check that cannot run refuses (fail closed).
 */
export async function readTwinGrantAtSend(
  svc: unknown,
  a: { tenantId: string; speakerUserId: string | null; voiceId: string | null; likenessId: string | null; now: Date },
): Promise<{ ok: true } | { ok: false; reason: string }> {
  // Asked only for an artifact that CARRIES a likeness. With neither its voice nor its face recorded there is nothing to judge
  // against the grant: the voice gate would read "no clone" and the face check would not run, and a withdrawn grant would pass.
  // So it fails closed (review, 2026-12-11).
  if (!(a.voiceId ?? "").trim() && !(a.likenessId ?? "").trim()) {
    return { ok: false, reason: "the video carries the agent's likeness but records no voice or face id, so it cannot be checked against their twin grant — it is not sent" }
  }
  try {
    const { checkTwinGrant } = await import("@/lib/did/speech-route")
    const d = await checkTwinGrant(svc as never, {
      tenantId: a.tenantId, speakerUserId: a.speakerUserId, voiceId: a.voiceId, likenessId: a.likenessId,
      use: "presentation_clips", channel: "email", recipientClass: "known_contacts", phase: "playback", now: a.now,
    })
    return d.allowed ? { ok: true } : { ok: false, reason: `the agent's digital twin is not cleared for this message (${d.tenantMessage})` }
  } catch (e) {
    return { ok: false, reason: `the agent's twin grant could not be checked (${(e as Error).message}) — the video with their likeness is not sent` }
  }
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

/**
 * The pieces of the box — WAVE 159 (159D, OC-30, owner 2026-12-07): the owner's SEVEN pieces by name, replacing the earlier
 * bill of materials (agent letter, home-story sheet, neighbourhood snapshot, questionnaire, prep card, mini booklet, loose QR —
 * reversed: the questionnaire is now Seller Discovery, the story sheet the Home Description Brochure, the prep card the Prep
 * Your Home to Sell Brochure, and the QR is printed ON every piece instead of riding loose). Each is rendered from THIS seller's
 * facts in the tenant's brand kit (lib/listing-presentation/box-kit-pieces.ts) — original layouts, no third-party prose.
 *
 * TOMBSTONE (wave 159 round QZ, lane QK — owner 2026-12-15: "slides are meant for a video. presentation deck is for a presentation
 * for the agent and doesn't actually go in the kit. the deck is for the presentation video explainer."): the first piece was
 * `pre_listing_presentation` — the agent's presentation printed into the seller's box, with a page to fill in together at the
 * meeting. The deck now lives in exactly two places: the agent's meeting materials (lib/listing-presentation/meeting-kit.ts
 * MEETING_KIT_PIECES "presentation_deck", private to the agent) and the source the video explainer is cut from (section-drip.ts
 * planApprovedDeckChapters; remotion/FullListingPresentation.tsx). Survivor in the box: `seller_prep_booklet` — the seller's
 * prep booklet (what they told us, the prep plan, how value and closing costs are figured with no figure of theirs, the marketing
 * process, showings, offers, what to bring, and the resources page whose QR opens the digital kit). A code already printed with
 * the old key (variant box_kit:pre_listing_presentation:<appointment>) names no piece below, so it is read like an insert's —
 * under the plan's own access rules, opening the seller's digital kit, never the deck.
 */
export const BOX_KIT_PIECES = Object.freeze(["seller_prep_booklet", "seller_discovery", "vip_pre_listing_experience_lid", "home_description_brochure", "prep_your_home_brochure", "just_listed_postcard", "just_listed_sign"] as const)
export type BoxKitPiece = (typeof BOX_KIT_PIECES)[number]
/** What each piece is called where a person reads it (the owner's names). */
export const BOX_KIT_PIECE_LABEL: Readonly<Record<BoxKitPiece, string>> = Object.freeze({
  seller_prep_booklet: "Seller Prep Booklet",
  seller_discovery: "Seller Discovery",
  vip_pre_listing_experience_lid: "VIP Pre-Listing Experience (the box lid)",
  home_description_brochure: "Home Description Brochure",
  prep_your_home_brochure: "Prep Your Home to Sell Brochure",
  just_listed_postcard: "Just Listed Postcard",
  just_listed_sign: "Just Listed Sign",
})

/**
 * WAVE 159 (159D, G159-10) — PURE. THE VERSION OF THE AUTHORIZED DIGITAL KIT a box points at: the packet version (deck + the
 * seller's answers, section-drip presentationPacketVersion), the appointment it was printed for and the seller it was addressed
 * to. A corrected answer, a replaced appointment or a different recipient is a different kit — so a QR printed for the old one
 * can be told apart from the current one at the door.
 */
export function sellerBoxKitVersion(a: { packetVersion: string | null; appointmentId: string | null; contactId: string | null }): string | null {
  if (!a.packetVersion || !a.appointmentId || !a.contactId) return null
  return createHash("sha256").update(`${a.packetVersion}|${a.appointmentId}|${a.contactId}`).digest("hex").slice(0, 16)
}

/**
 * WAVE 159 (159D, G159-10 / canary 46) — PURE. WHAT A PRINTED (OR E-MAILED) LINK MAY OPEN of the seller's digital kit.
 *   · closed — a buyer consultation, an unreleased or abandoned plan, a CANCELLED appointment, or a REVOKED recipient (the seller
 *     record deleted, or the plan now addressed to someone else): nothing opens, the plan page shows its hold copy;
 *   · open — the current, price-free plan (a box printed for an earlier version still reaches the seller's CURRENT plan — never
 *     the old one);
 *   · pricing — private pricing opens ONLY for the CURRENT kit version (same packet, same appointment, same recipient) AND an
 *     explicit private share on record (the agent approved the net sheet and recorded its delivery to THIS seller through the
 *     portal). An old QR — a replaced appointment, a corrected answer, a different recipient — never opens pricing.
 * Every refusal names its reason in plain words (shown to the agent, never the seller).
 */
export type SellerPacketAccessState = "open" | "open_stale_version" | "open_replaced_appointment" | "closed_not_released" | "closed_buyer" | "closed_abandoned" | "closed_cancelled" | "closed_recipient_revoked" | "closed_unknown_version"
export function decideSellerPacketAccess(a: {
  presentation: { presentation_type: string | null; status: string | null; delivery_approved_at: string | null; appointment_id: string | null; contact_id: string | null } | null
  appointmentStatus: string | null
  recipientDeleted: boolean
  /** The version on the link (the `v` the QR resolves to); null = the plain address with no version. */
  linkVersion: string | null
  /** The version minted for THIS presentation's current appointment, seller and packet. */
  currentVersion: string | null
  /** The versions this presentation's links were minted for (box-kit QR codes) — a version not among them was never printed. */
  mintedVersions: ReadonlyArray<{ version: string; appointmentId: string | null; contactId: string | null }>
  /** An approved net sheet delivered to THIS seller through the portal (artifact record), for the CURRENT version. */
  privateShareForCurrent: boolean
}): { state: SellerPacketAccessState; open: boolean; pricing: boolean; reason: string } {
  const p = a.presentation
  const no = (state: SellerPacketAccessState, reason: string) => ({ state, open: false, pricing: false, reason })
  if (!p) return no("closed_not_released", "no such plan")
  if (isBuyerConsultationType(p.presentation_type)) return no("closed_buyer", "a buyer consultation has no seller plan page")
  if (!p.delivery_approved_at) return no("closed_not_released", "the plan has not been released by a person yet")
  if (p.status === "abandoned") return no("closed_abandoned", "the plan was abandoned")
  if (a.appointmentStatus === "cancelled") return no("closed_cancelled", "the appointment was cancelled — the plan is withdrawn")
  if (a.recipientDeleted || !p.contact_id) return no("closed_recipient_revoked", "the seller this plan was addressed to is no longer on record")
  const minted = a.linkVersion ? a.mintedVersions.find((m) => m.version === a.linkVersion) ?? null : null
  if (a.linkVersion && !minted) return no("closed_unknown_version", "this link's version was never printed for this plan")
  if (minted && minted.contactId && minted.contactId !== p.contact_id) return no("closed_recipient_revoked", "this link was printed for a different recipient")
  if (minted && minted.appointmentId && minted.appointmentId !== p.appointment_id) return { state: "open_replaced_appointment", open: true, pricing: false, reason: "printed for an appointment that was replaced — the current plan opens, private pricing does not" }
  const current = !!a.linkVersion && a.linkVersion === a.currentVersion
  if (a.linkVersion && !current) return { state: "open_stale_version", open: true, pricing: false, reason: "printed for an earlier version of the plan — the current plan opens, private pricing does not" }
  return { state: "open", open: true, pricing: current && a.privateShareForCurrent, reason: current && a.privateShareForCurrent ? "the current version with the agent's recorded private share" : "the current plan; no private share is recorded, so pricing stays for the meeting" }
}

// ── WAVE 159 (lane 159K3 — the 159D handoff, RISKS: "a preview sign or postcard scanned by a stranger reaches the seller's plan
// door"). THE PRINTED ADDRESS IS NOT A CREDENTIAL. The box's QR (and the yard sign's, and the postcard's) carries `?v=<kit version>`,
// and decideSellerPacketAccess's `pricing` is true for the CURRENT version once the agent recorded the private share — so anybody
// holding the printed code held the same key as the seller. Pricing and the net scenarios now also need WHO is looking:
//   · the seller's own signed-in session (the portal's rule 1 — the session e-mail is the seller contact's, in the plan's tenant), or
//   · the PRIVATE SHARE LINK the agent issued to that seller: `&s=<token>`, an HMAC under a purpose-bound subkey of the platform's
//     key (lib/security/secret-crypto.ts derivedSigningKeys), naming the tenant, the plan, the seller and the kit version, with an
//     expiry. Another plan's, another seller's, another tenant's, an older version's or an expired token opens nothing more.
// No key configured → no share link can be made or verified, and pricing stays for the meeting (fail closed).

const SELLER_PLAN_SHARE_LABEL = "seller-plan-share:v1"
/** How long a private share link stays good. A new kit version (a corrected answer, a new appointment) ends it sooner. */
export const SELLER_PLAN_SHARE_TTL_DAYS = 30
export interface SellerPlanShareClaim { brokerageId: string; presentationId: string; contactId: string; kitVersion: string; expiresAt: string }

function sellerShareKeys(): Buffer[] {
  const f = (secretCrypto as unknown as { derivedSigningKeys?: (label: string) => Buffer[] }).derivedSigningKeys
  return typeof f === "function" ? f(SELLER_PLAN_SHARE_LABEL) : []
}
function sellerShareSignature(key: Buffer, payload: string): string {
  return createHmac("sha256", key).update(payload).digest().subarray(0, 18).toString("base64url")
}

/** The private share token for ONE seller's plan at ONE kit version, or null when no signing key is configured. */
export function signSellerPlanShare(a: { brokerageId: string; presentationId: string; contactId: string; kitVersion: string; now: Date }): string | null {
  const [key] = sellerShareKeys()
  if (!key || !a.brokerageId || !a.presentationId || !a.contactId || !/^[a-f0-9]{16}$/.test(a.kitVersion)) return null
  const exp = new Date(a.now.getTime() + SELLER_PLAN_SHARE_TTL_DAYS * 86_400_000).toISOString()
  const payload = Buffer.from(JSON.stringify({ v: 1, b: a.brokerageId, p: a.presentationId, c: a.contactId, k: a.kitVersion, e: exp })).toString("base64url")
  return `${payload}.${sellerShareSignature(key, payload)}`
}

/** Verify a share token (constant time, every configured key). null = forged, malformed, expired or unverifiable. */
export function verifySellerPlanShare(token: string | null | undefined, now: Date): SellerPlanShareClaim | null {
  const raw = String(token ?? "").trim()
  const dot = raw.lastIndexOf(".")
  if (dot <= 0 || raw.length > 1024) return null
  const payload = raw.slice(0, dot)
  const given = Buffer.from(raw.slice(dot + 1), "base64url")
  const ok = sellerShareKeys().some((key) => {
    const want = Buffer.from(sellerShareSignature(key, payload), "base64url")
    return want.length === given.length && timingSafeEqual(want, given)
  })
  if (!ok) return null
  try {
    const p = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Record<string, unknown>
    if (p.v !== 1 || [p.b, p.p, p.c, p.k, p.e].some((x) => typeof x !== "string" || !x)) return null
    if (!(Date.parse(String(p.e)) > now.getTime())) return null
    return { brokerageId: String(p.b), presentationId: String(p.p), contactId: String(p.c), kitVersion: String(p.k), expiresAt: String(p.e) }
  } catch {
    return null
  }
}

/** PURE. The seller's private address: the versioned plan address plus the share token. null when either part is missing. */
export function sellerPlanShareUrl(origin: string | null | undefined, presentationId: string, kitVersion: string, token: string | null): string | null {
  const base = sellerDigitalPacketUrl(origin, presentationId, kitVersion)
  if (!base || !token || !base.includes("?v=")) return null
  return `${base}&s=${encodeURIComponent(token)}`
}

export type SellerPlanViewer = "seller_session" | "seller_share_link" | "anonymous" | "refused_share_link"
/**
 * PURE. MAY THIS VIEWER SEE PRICING on the plan page? Only when the packet decision opens pricing (current version + the agent's
 * recorded private share) AND the viewer is the seller — their own session, or a share token naming THIS tenant, plan, seller and
 * the current kit version. A scan of a printed code is `anonymous`: the plan opens, pricing never does.
 */
export function decideSellerPlanPricing(a: {
  access: { open: boolean; pricing: boolean }
  plan: { brokerageId: string; presentationId: string; contactId: string | null; currentVersion: string | null }
  shareClaim: SellerPlanShareClaim | null
  /** A share token was on the address (verified or not). */
  shareTokenPresent: boolean
  /** The signed-in session is the seller contact of this plan (e-mail match, same tenant). */
  sessionIsSeller: boolean
}): { viewer: SellerPlanViewer; showPricing: boolean; reason: string } {
  const c = a.shareClaim
  const tokenFits = !!c && !!a.plan.contactId && !!a.plan.currentVersion && c.brokerageId === a.plan.brokerageId && c.presentationId === a.plan.presentationId && c.contactId === a.plan.contactId && c.kitVersion === a.plan.currentVersion
  const viewer: SellerPlanViewer = a.sessionIsSeller ? "seller_session" : tokenFits ? "seller_share_link" : a.shareTokenPresent ? "refused_share_link" : "anonymous"
  if (!a.access.open) return { viewer, showPricing: false, reason: "the plan is closed" }
  if (viewer === "anonymous") return { viewer, showPricing: false, reason: "a printed or forwarded address opens the plan, never the private numbers" }
  if (viewer === "refused_share_link") return { viewer, showPricing: false, reason: "the share link is not this seller's current link (another plan, seller, tenant or version, expired, or forged)" }
  if (!a.access.pricing) return { viewer, showPricing: false, reason: "the agent has not shared the approved estimate for this version yet" }
  return { viewer, showPricing: true, reason: viewer === "seller_session" ? "the seller's own signed-in session" : "the seller's private share link" }
}

// ── WAVE 159 (lane 159K3 — the 159D handoff: "the Just Listed postcard and sign QR are not re-minted when the home goes live").
// Once the home is live, a scan of the postcard's or the sign's code opens the PUBLIC listing page, not the seller's private plan.
// No second kind of code is minted: the scan door (app/api/qr/scan) asks this of the SAME code row and routes it — so every copy
// already printed follows the listing the moment it is public, and goes back to nothing private if the listing is pulled.
export const BOX_KIT_PUBLIC_ONCE_LIVE: readonly BoxKitPiece[] = Object.freeze(["just_listed_postcard", "just_listed_sign"]) as readonly BoxKitPiece[]
/** PURE. The piece a box-kit code was printed on (its mint_context.variant `box_kit:<piece>:<appointment>`), or null. */
function boxKitPieceOfVariant(variant: unknown): BoxKitPiece | null {
  const parts = String(variant ?? "").split(":")
  return parts[0] === "box_kit" && (BOX_KIT_PIECES as readonly string[]).includes(parts[1]) ? (parts[1] as BoxKitPiece) : null
}
/** PURE. Where a box-kit code goes once its home is (or is not) public: the listing's public path for a postcard / sign code whose
 *  listing is publicly visible; null (unchanged — the plan, under its own access rules) for every other piece or state. */
function boxKitLiveDestination(a: { variant: unknown; listing: { id: string; status: string | null; deleted_at?: string | null } | null; publicStatuses: readonly string[] }): string | null {
  const piece = boxKitPieceOfVariant(a.variant)
  if (!piece || !BOX_KIT_PUBLIC_ONCE_LIVE.includes(piece)) return null
  const l = a.listing
  if (!l || l.deleted_at || !l.status || !a.publicStatuses.includes(l.status)) return null
  return `/listings/${encodeURIComponent(l.id)}`
}

/**
 * THE SCAN DOOR'S READ for a box-kit code: the plan it was printed for (mint_context.asset_id, under the CODE's tenant), and that
 * plan's listing — the listing booked on the plan's appointment (listings.appointment_event_id, lib/application/listing-lifecycle.ts
 * recordListingAppointmentOnListing), else the seller's ONE listing. Any refused read, or two candidate listings, is null: the code
 * keeps opening the plan, whose door never shows a stranger anything private.
 */
export async function readBoxKitLiveDestination(svc: { from: (t: string) => any }, a: { brokerageId: string | null; mintContext: Record<string, unknown> | null | undefined; publicStatuses: readonly string[] }): Promise<string | null> {
  const mc = a.mintContext ?? null
  const piece = boxKitPieceOfVariant(mc?.variant)
  if (!piece || !BOX_KIT_PUBLIC_ONCE_LIVE.includes(piece) || !a.brokerageId) return null
  const presentationId = typeof mc?.asset_id === "string" && mc?.source_table === "listing_presentations" ? mc.asset_id : null
  if (!presentationId) return null
  const { data: pres, error } = await svc.from("listing_presentations").select("id, appointment_id, contact_id").eq("id", presentationId).eq("brokerage_id", a.brokerageId).maybeSingle()
  if (error || !pres) return null
  const pick = async (col: string, val: string | null) => {
    if (!val) return { rows: [] as Array<{ id: string; status: string | null; deleted_at: string | null }>, ok: true }
    const { data, error: e } = await svc.from("listings").select("id, status, deleted_at").eq("brokerage_id", a.brokerageId).eq(col, val).is("deleted_at", null).limit(3)
    return { rows: (data ?? []) as Array<{ id: string; status: string | null; deleted_at: string | null }>, ok: !e }
  }
  const byAppt = await pick("appointment_event_id", pres.appointment_id ?? null)
  if (!byAppt.ok) return null
  let rows = byAppt.rows
  if (rows.length === 0) {
    const bySeller = await pick("seller_contact_id", pres.contact_id ?? null)
    if (!bySeller.ok) return null
    rows = bySeller.rows
  }
  const live = rows.filter((l) => boxKitLiveDestination({ variant: mc?.variant, listing: l, publicStatuses: a.publicStatuses }) !== null)
  return live.length === 1 ? boxKitLiveDestination({ variant: mc?.variant, listing: live[0], publicStatuses: a.publicStatuses }) : null
}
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
  ship?: (order: { brokerageId: string; contactId: string; idempotencyKey: string; pieces: readonly string[]; maxUsd: number; /** WAVE 159 (159D): where the printed tracked QR resolves — the seller's digital packet (sellerDigitalPacketUrl), the same page the chapter emails open. */ qrDestination?: string | null; /** WAVE 159 (159D, OC-30): the seven rendered, person-approved PDFs to print (generated_documents ids, box-kit-pieces.ts) — the provider prints these bytes, never its own template. */ documents?: ReadonlyArray<{ piece: string; documentId: string }> | null }) => Promise<{ ok: true; orderId: string; carrierReceipt: string | null; tracking: string | null; chargedUsd?: number | null } | { ok: false; reason: string; outcomeUnknown?: boolean }>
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
  box_kit_print_not_approved: "the printed pieces are not all approved by a person yet, so paid printing cannot start",
  buyer_consultation_no_box_kit: "this is a buyer consultation — a seller's box kit is never sent to a buyer",
}

/** PURE — ship a box, or send the digital kit? Every unmet condition is named. `now` is the caller's clock. */
export function decideBoxKit(a: { policy: PresellPolicy; verifiedAddress: boolean; appointmentAt: string; now: Date; costUsd: number | null; provider: Pick<BoxKitProvider, "contracted" | "key">; /** WAVE 159 (159D): the QR's destination as the caller resolved it. A caller that names the key with null (no packet page to point at) gets no box; omitted = a caller that predates the packet rule. */ qrDestination?: string | null; /** WAVE 159 (159D, OC-30 / G159-10): THE PRINT GRANT — paid print and fulfilment start only when a person approved the exact printed pieces (each piece approved on its artifact record). A caller that names the key and is not approved gets no box; omitted = a caller that predates the rule. */ printGrant?: { approved: boolean; pending: string[] } | null }): BoxKitDecision {
  const box = a.policy.boxKit ?? { enabled: false, maxUsdPerKit: null, providerContractRef: null }
  const days = BOX_KIT_LEAD.productionDays + BOX_KIT_LEAD.transitMax + BOX_KIT_LEAD.marginDays
  const latest = new Date(a.now.getTime() + days * 86_400_000)
  const reasons: string[] = []
  if ("qrDestination" in a && !a.qrDestination) reasons.push("box_kit_qr_destination_unknown")
  if ("printGrant" in a && !a.printGrant?.approved) reasons.push("box_kit_print_not_approved")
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
export async function planPrelistingBoxKit(a: { brokerageId: string; contactId: string; appointmentId: string | null; policy: PresellPolicy; verifiedAddress: boolean; appointmentAt: string; now: Date; costUsd?: number | null; provider?: BoxKitProvider; qrDestination?: string | null; printGrant?: { approved: boolean; pending: string[] } | null; documents?: ReadonlyArray<{ piece: string; documentId: string }> | null; /** WAVE 159 (round Y — G159-N01, written by lane Y1A, folded in by Y1B): the appointment's type ("buyer_consultation" for a buyer consultation). */ appointmentType?: string | null }): Promise<BoxKitPlan> {
  // G159-N01 — A BUYER CONSULTATION NEVER GETS A SELLER'S BOX, through ANY door (wave 159, round Y; lane Y1A's change in this
  // file, folded in by Y1B). Refused before a decision, a ledger claim or a provider call — the buyer has their own pack.
  if (isBuyerConsultationType(a.appointmentType)) {
    return {
      mode: "digital", reasons: ["buyer_consultation_no_box_kit"], latestArrival: a.now.toISOString(), agentNotice: null,
      shipment: { orderId: null, carrierReceipt: null, tracking: null, outcomeUnknown: false, error: null },
      claim: boxKitDeliveryClaim({ orderId: null, carrierReceipt: null, deliveryScanAt: null }),
    }
  }
  const provider = a.provider ?? DORMANT_BOX_KIT_PROVIDER
  const d = decideBoxKit({ policy: a.policy, verifiedAddress: a.verifiedAddress, appointmentAt: a.appointmentAt, now: a.now, costUsd: a.costUsd ?? provider.quoteUsd ?? null, provider, ...("qrDestination" in a ? { qrDestination: a.qrDestination ?? null } : {}), ...("printGrant" in a ? { printGrant: a.printGrant ?? null } : {}) })
  const none = { orderId: null, carrierReceipt: null, tracking: null, outcomeUnknown: false, error: null }
  const notShipped = boxKitDeliveryClaim({ orderId: null, carrierReceipt: null, deliveryScanAt: null })
  if (d.mode !== "ship" || !provider.ship) return { ...d, ...(d.mode === "ship" ? { mode: "digital" as const, reasons: ["box_kit_provider_not_contracted"], agentNotice: `No box was sent because ${BOX_WHY.box_kit_provider_not_contracted}. The seller gets the digital kit instead.` } : {}), shipment: none, claim: notShipped }
  const r = await provider.ship({ brokerageId: a.brokerageId, contactId: a.contactId, idempotencyKey: `prelisting_box_kit:${a.brokerageId}:${a.appointmentId ?? a.contactId}`, pieces: BOX_KIT_PIECES, maxUsd: a.policy.boxKit!.maxUsdPerKit!, qrDestination: a.qrDestination ?? null, ...(a.documents ? { documents: a.documents } : {}) })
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

// ── Round QZ pass 6 (lane TB): WHICH LISTING A PRESENTATION IS ABOUT, AND WHO ITS SELLER IS ────────────────────────────────────────
// A presentation built in the studio carries an address and no seller (listing_presentations has no listing_id). Its header said
// "No seller is linked … Book the listing appointment" for 120 Marsh Hawk Lane — a home already ACTIVE, with its seller (Helen
// Castillo) on the listing. The next step was wrong for a listed home. The listing the address names is found here, in the tenant,
// by its street line (never a guess: two candidates the city cannot split are no match), and its seller and its published photo
// are what the screen offers. One reader for the page and the linking door (app/actions/presentations-list.ts).

export interface PresentationListingRow {
  id: string
  address: string | null
  city: string | null
  status?: string | null
  seller_contact_id?: string | null
  /** agents.id of the listing agent (NOT users.id — CLAUDE.md §3: cross via agents.user_id) */
  agent_id?: string | null
  primary_photo_url?: string | null
  photos?: unknown
}

const STREET_SUFFIX: Readonly<Record<string, string>> = {
  street: "st", avenue: "ave", lane: "ln", drive: "dr", road: "rd", court: "ct", place: "pl", boulevard: "blvd", circle: "cir",
  terrace: "ter", parkway: "pkwy", highway: "hwy", trail: "trl", square: "sq",
}
/** PURE. A street line in one spelling: lower case, punctuation dropped, spaces collapsed, the common suffixes abbreviated. */
function presentationStreetKey(line: string | null | undefined): string | null {
  const words = String(line ?? "").toLowerCase().replace(/[.,#]/g, " ").split(/\s+/).filter(Boolean).map((w) => STREET_SUFFIX[w] ?? w)
  return words.length >= 2 && /^\d/.test(words[0]) ? words.join(" ") : null
}

/** PURE. The ONE listing a presentation's address names: its first comma segment is the street line, and when the address names a
 *  city (its second segment) the listing must sit in THAT city — a lone street match in another city is a different home, never this
 *  one (Vercel review on 7a0297fef: "123 Main St, Springfield" linked the brokerage's only "123 Main St", in Shelbyville, and its
 *  seller). A listing with no city on record cannot confirm a named city, so it is no match. With no city named, the street line
 *  must name exactly one listing. Anything but exactly one is null. */
/** @proofSeam scripts/wave159-tb-guard.ts drives it on fixture listings; production caller: this module's presentation lookup. */
export function matchPresentationListing<T extends PresentationListingRow>(rows: readonly T[], propertyAddress: string | null | undefined): T | null {
  const [street, city] = String(propertyAddress ?? "").split(",").map((s) => s.trim())
  const key = presentationStreetKey(street)
  if (!key) return null
  const same = rows.filter((r) => presentationStreetKey(r.address) === key)
  if (!city) return same.length === 1 ? same[0] : null
  const inCity = same.filter((r) => (r.city ?? "").trim().toLowerCase() === city.toLowerCase())
  return inCity.length === 1 ? inCity[0] : null
}

/** PURE. The photo the listing already publishes (its primary, else its first), https or a same-origin path only. */
export function listingCoverPhoto(row: Pick<PresentationListingRow, "primary_photo_url" | "photos"> | null | undefined): string | null {
  const ok = (v: unknown): v is string => typeof v === "string" && (/^https:\/\//.test(v) || /^\/(?!\/)/.test(v)) && !v.startsWith("/placeholder")
  if (ok(row?.primary_photo_url)) return row!.primary_photo_url!
  const first = Array.isArray(row?.photos) ? (row!.photos as unknown[]).map((p) => (typeof p === "string" ? p : (p as { url?: unknown } | null)?.url)).find(ok) : null
  return first ?? null
}

export type PresentationSellerNext = { kind: "link_seller"; label: string } | { kind: "href"; label: string; href: string }

/** PURE. What the header says, and the ONE next step, when a seller presentation has no seller on it. A listing with its seller on
 *  record → link that seller (never "book the appointment" for a home already listed); a listing with no seller → add them on the
 *  listing; no listing → the listing appointment, which makes the presentation FOR its seller. */
export function presentationSellerLinkState(i: {
  listing: { id: string } | null
  seller: { id: string; name: string | null } | null
}): { note: string; next: PresentationSellerNext } {
  if (i.listing && i.seller) {
    const who = i.seller.name?.trim() || "the listing's seller"
    return { note: `This presentation isn't linked to ${who}, the seller on this listing, so no private link can be sent yet.`, next: { kind: "link_seller", label: `Link ${i.seller.name?.trim() || "the seller"}` } }
  }
  if (i.listing) return { note: "No seller is on record for this listing, so no private link can be sent.", next: { kind: "href", label: "Add the seller on the listing", href: `/dashboard/listings/${i.listing.id}` } }
  return { note: "No seller is linked to this presentation, so no private link can be sent. A seller's private link comes with the presentation made for their listing appointment.", next: { kind: "href", label: "Book the listing appointment", href: "/dashboard/calendar" } }
}

/** The listing a presentation is about, and its seller's name — read on the caller's client, pinned to the presentation's tenant.
 *  A refused read is said (`ok: false`), never "no listing". The seller's NAME may be unreadable on a session client (contact
 *  reach): then `seller.name` is null and the screen names the seller's role instead. */
export async function loadPresentationListing(
  db: { from: (t: string) => any },
  pres: { brokerage_id: string | null; property_address: string | null },
): Promise<{ ok: true; listing: PresentationListingRow | null; seller: { id: string; name: string | null } | null } | { ok: false; reason: string }> {
  const brokerageId = pres.brokerage_id
  const number = /^\s*(\d+)\b/.exec(String(pres.property_address ?? ""))?.[1]
  if (!brokerageId || !number) return { ok: true, listing: null, seller: null }
  const { data, error } = await db.from("listings")
    .select("id, address, city, status, seller_contact_id, agent_id, primary_photo_url, photos")
    .eq("brokerage_id", brokerageId).is("deleted_at", null).ilike("address", `${number} %`).limit(25)
  if (error) return { ok: false, reason: `the listing could not be read (${error.message})` }
  const listing = matchPresentationListing((data ?? []) as PresentationListingRow[], pres.property_address)
  const sellerId = listing?.seller_contact_id ?? null
  if (!listing || !sellerId) return { ok: true, listing, seller: null }
  const { data: c, error: cErr } = await db.from("contacts").select("id, first_name, last_name").eq("id", sellerId).eq("brokerage_id", brokerageId).maybeSingle()
  if (cErr) return { ok: false, reason: `the seller could not be read (${cErr.message})` }
  const name = c ? [c.first_name, c.last_name].map((v: unknown) => (typeof v === "string" ? v.trim() : "")).filter(Boolean).join(" ") || null : null
  return { ok: true, listing, seller: { id: sellerId, name } }
}
