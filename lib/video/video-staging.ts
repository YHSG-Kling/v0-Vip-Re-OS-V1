// lib/video/video-staging.ts
// ─────────────────────────────────────────────────────────────────────────────
// NON-LISTING VIDEOS ARE STAGED (wave 146, lane 146F — owner ruling 4, contract C5).
//
// OWNER (2026-10-29): "Automatic non listing videos need to be staged." Generated → playable → rights/branding checked →
// intended audience/channel chosen → approver assigned → approved → published per policy. No unapproved automatic YouTube /
// social / CTV publishing; the YouTube queue holds only approved public non-personal video. Ruling 9: the TENANT approves its
// own assets — the approver comes from the real authority hierarchy (contract C5, lib/kernel/approval-authority.ts approverFor),
// the brokerage only where policy or law imposes it.
//
// WHAT WAS THERE (audited at bf67aa63):
//   · the autonomous producers (lib/video/topic-video-runner.ts, the Director rail, the explainer, the education module) stage
//     `pending_review` rows — the HUMAN gate existed — but NO stage between "rendered" and "approved" was recorded: nobody
//     checked rights or branding before the approval, no audience / channel was chosen, and no approver was ASSIGNED — the
//     approval doors (lib/kernel/approval-queue-aggregator.ts applyMarketingAssetApproval, app/actions/marketing-ai-approvals.ts)
//     never even record WHO approved (approved_by stays null);
//   · the two AUTOMATIC public doors acted on approval_status alone: lib/video/youtube-publish.ts queueYouTubeAutoPublish (the
//     YouTube rail) and lib/geo/publish-video-landing.ts publishVideoProjectLanding (the /v/[slug] page, every 30 min) — and the
//     latter never asked lib/video/public-video.ts classifyPublicVideo at all, so an approved PERSONAL video (an agent intro or
//     a home-anniversary clip filed for ONE contact with usage_intent 'public_marketing', a client explainer) became a public
//     page. Live census 2026-10-29: 0 ai_video_projects rows — the path is exposed, nothing leaked yet.
//
// THE STAGES (VIDEO_STAGES), recorded on the asset (ai_video_projects.video_metadata.staging — no new table, no new status
// column: the video's own approval_status stays THE approval state, the staging record is its evidence):
//   generated               the row exists (a producer made it)
//   playable                finished + a hosted file (playable output is the completion rule — lib/video/playable-output.ts)
//   rights_branding_checked rights: a real person on camera needs a RECORDED on-camera release; a licensed music bed its license; a D-ID
//                           likeness is enforced at render submit (lib/did/avatar-consent-gate.ts). branding: the survivor
//                           lib/kernel/brand-compliance.ts checkBrandCompliance('video') — the verbal disclosure + the visual
//                           brand overlay advertising law requires on public marketing
//   audience_channel_chosen classifyPublicVideo's audience (public marketing, addressed to nobody) and the channels the tenant's
//                           policy permits (video_auto_publish → youtube; the /v landing page)
//   approver_assigned       C5 approverFor({ brokerageId, assetKind: 'non_listing_video', scope: { teamId, agentId } }) — the
//                           assigned person(s) are told at once
//   approved                approval_status approved BY an assigned approver (approved_by recorded — approveStagedVideo)
//   published               the rail published it (status published / the landing page / the YouTube write-back)
// stagedPublicationVerdict(row, channel) is THE check every automatic public door calls; a listing video keeps its own rail
// (listing marketing has the Coming Soon / MLS rules — lib/marketing/listing-public-address.ts) and is judged by
// classifyPublicVideo alone, unchanged.
//
// Not server-only: the proof drives it in memory with seams; the brand survivor, the C5 resolver, the bell and the approval
// cascade are lazy imports at their call.

import { classifyPublicVideo, PUBLIC_MARKETING_VIDEO_TYPES, readVideoAutoPublishPolicy } from "./public-video"
import { VIDEO_FINISHED_STATUSES } from "./video-status"
import { STUDIO_PRESENTER_GRANT_REACH } from "@/lib/remotion/composition-geometry"

type Db = { from: (table: string) => any }

/** Listing marketing kinds — staged by their own listing rails, not here. Every value is in PUBLIC_MARKETING_VIDEO_TYPES. */
export const LISTING_VIDEO_TYPES = ["coming_soon", "just_listed", "just_sold", "listing_promo", "open_house_promo"] as const
const LISTING = new Set<string>(LISTING_VIDEO_TYPES)

/** The broadcast kinds that are NOT listing marketing — the kinds ruling 4 stages. Derived, never restated. */
export const NON_LISTING_PUBLIC_VIDEO_TYPES = PUBLIC_MARKETING_VIDEO_TYPES.filter((t) => !LISTING.has(t))
const NON_LISTING = new Set<string>(NON_LISTING_PUBLIC_VIDEO_TYPES)

export const VIDEO_STAGES = ["generated", "playable", "rights_branding_checked", "audience_channel_chosen", "approver_assigned", "approved", "published"] as const
export type VideoStage = (typeof VIDEO_STAGES)[number]

/** The automatic public doors a staged video may be chosen for. */
export const STAGED_VIDEO_CHANNELS = ["youtube", "landing_page"] as const
export type StagedVideoChannel = (typeof STAGED_VIDEO_CHANNELS)[number]

/** C5 assetKind for this asset class (lib/kernel/approval-authority.ts APPROVAL_ASSET_KINDS 'video'). */
export const VIDEO_STAGING_ASSET_KIND = "video" as const

/** notifications.type of the bell the assigned approver gets. */
const VIDEO_STAGED_NOTIFICATION_TYPE = "video_staged_for_approval"

export interface VideoStagingRecord {
  version: 1
  staged_at: string
  playable: { ok: boolean; basis: string }
  rights: { ok: boolean; checks: Array<{ key: string; ok: boolean; detail: string }> }
  branding: { ok: boolean; violations: string[]; basis: string }
  audience: "public_marketing" | "personal"
  channels: StagedVideoChannel[]
  /** user_ids = whose approval counts; primary_user_ids = who was asked (C5's primary / permitted split). */
  approver: { user_ids: string[]; primary_user_ids?: string[]; basis: string; assigned_at: string } | null
  blockers: string[]
}

export interface StageableVideoRow {
  id: string
  brokerage_id?: string | null
  agent_id?: string | null
  video_type?: string | null
  audience_type?: string | null
  usage_intent?: string | null
  contact_id?: string | null
  learning_module_id?: string | null
  approval_status?: string | null
  approved_by?: string | null
  status?: string | null
  compliance_status?: string | null
  video_url?: string | null
  video_provider?: string | null
  is_published?: boolean | null
  video_metadata?: Record<string, unknown> | null
}

/** PURE. Is this a kind ruling 4 stages? */
function isNonListingPublicKind(videoType: string | null | undefined): boolean {
  return NON_LISTING.has(String(videoType ?? ""))
}

/** The staging record on the row, when one was written in this shape. */
function stagingOf(row: Pick<StageableVideoRow, "video_metadata">): VideoStagingRecord | null {
  const s = (row.video_metadata as { staging?: unknown } | null | undefined)?.staging
  return s && typeof s === "object" && (s as { version?: unknown }).version === 1 ? (s as VideoStagingRecord) : null
}

const isPlayable = (r: StageableVideoRow) => (VIDEO_FINISHED_STATUSES as readonly string[]).includes(String(r.status ?? "")) && !!r.video_url && /^https?:\/\/\S+$/.test(String(r.video_url))

/**
 * PURE. The furthest stage this video has reached and what blocks the next one. Stages are cumulative: a video is
 * `approved` only if it also passed every earlier stage.
 */
function videoStageOf(row: StageableVideoRow): { stage: VideoStage; blockers: string[] } {
  const s = stagingOf(row)
  if (!isPlayable(row)) return { stage: "generated", blockers: ["not playable yet (no finished, hosted file)"] }
  if (!s) return { stage: "playable", blockers: ["not staged — rights and branding not checked"] }
  if (!s.rights.ok || !s.branding.ok) return { stage: "playable", blockers: s.blockers.length ? s.blockers : ["rights or branding check failed"] }
  if (s.audience !== "public_marketing" || s.channels.length === 0) return { stage: "rights_branding_checked", blockers: [s.audience === "personal" ? "a personal video is never broadcast — it stays with its own delivery rail" : "no channel is permitted by the tenant's policy"] }
  if (!s.approver || s.approver.user_ids.length === 0) return { stage: "audience_channel_chosen", blockers: ["no approver assigned by the authority hierarchy"] }
  const approved = row.approval_status === "approved" || row.approval_status === "published"
  if (!approved) return { stage: "approver_assigned", blockers: ["awaiting the assigned approver"] }
  if (!row.approved_by) return { stage: "approver_assigned", blockers: ["approved without a recorded approver — approve it on the Video Staging screen"] }
  if (!s.approver.user_ids.includes(row.approved_by)) return { stage: "approver_assigned", blockers: ["approved by someone the authority hierarchy did not assign"] }
  const yt = (row.video_metadata as { youtube?: { video_id?: unknown } } | null | undefined)?.youtube
  if (row.status === "published" || row.is_published === true || (yt && typeof yt === "object" && !!yt.video_id)) return { stage: "published", blockers: [] }
  return { stage: "approved", blockers: [] }
}

/**
 * PURE. THE check every AUTOMATIC public door calls before it publishes (the YouTube rail, the /v landing page). A personal /
 * client / in-house / MLS / unapproved video never passes (classifyPublicVideo); a NON-LISTING kind passes only when it was
 * staged, its rights + branding passed, the door is one of its chosen channels, and an ASSIGNED approver approved it. A listing
 * kind keeps its own rail and is judged by classifyPublicVideo alone.
 */
export function stagedPublicationVerdict(row: StageableVideoRow, channel: StagedVideoChannel): { ok: true; staged: boolean } | { ok: false; reason: string } {
  const pub = classifyPublicVideo(row)
  if (!pub.public) return { ok: false, reason: `not a public marketing video: ${pub.reason}` }
  if (!isNonListingPublicKind(row.video_type)) return { ok: true, staged: false }
  const s = stagingOf(row)
  if (!s) return { ok: false, reason: "a non-listing video publishes only after staging (rights, branding, audience, channel, approver) — not staged" }
  if (!s.channels.includes(channel)) return { ok: false, reason: `staging did not choose the ${channel} channel (chosen: ${s.channels.join(", ") || "none"})` }
  const stage = videoStageOf(row)
  if (stage.stage !== "approved" && stage.stage !== "published") return { ok: false, reason: `staged to "${stage.stage}" — ${stage.blockers.join("; ")}` }
  return { ok: true, staged: true }
}

// ── C5 — the approver from the authority hierarchy ───────────────────────────

export interface ApproverRequest { brokerageId: string; assetKind: typeof VIDEO_STAGING_ASSET_KIND; scope: { teamId?: string; agentId?: string } }
/** userIds = everyone whose approval COUNTS (the owner + the oversight chain, or the brokerage roster when policy/law requires
 *  it); primaryUserIds = who is ASKED first (the bell). */
export interface ApproverAnswer { ok: boolean; userIds: string[]; primaryUserIds?: string[]; basis: string; reason?: string }
export type ApproverResolver = (req: ApproverRequest, svc: Db) => Promise<ApproverAnswer>

/**
 * THE C5 RESOLVER — lane 146E's lib/kernel/approval-authority.ts approverFor({ brokerageId, assetKind, scope: { teamId, agentId } })
 * on the existing seat roster / team lead / tenant publication policy: the tenant's own asset is approved by its owner (the
 * agent), with their team lead and the brokerage roster as oversight; the brokerage is the REQUIRED approver only where the
 * tenant's policy or a recorded legal requirement says so (ruling 9). Read in the video's tenant on the caller's client. Its
 * refusal (or a throw) assigns NOBODY — fail closed: no approver, no automatic publication. Only the contract's NAME and INPUT
 * are relied on; the answer is read defensively.
 */
const defaultApproverFor: ApproverResolver = async (req, svc) => {
  const { approverFor, permittedApproversInReach } = await import("@/lib/kernel/approval-authority")
  const decision = await approverFor({ brokerageId: req.brokerageId, assetKind: req.assetKind, scope: req.scope, client: svc })
  const d = decision as unknown as {
    ok: boolean; permittedUserIds?: string[]; primaryUserIds?: string[]; basis?: string; reason?: string
  }
  // WAVE 159 (lane 159A4): the roster seats are narrowed to those whose office / team reaches the video's agent — the rule
  // requirePublishApprover applies to one approver — so another office's broker is neither assigned nor admitted.
  const inReach = decision.ok ? await permittedApproversInReach(svc, req.brokerageId, decision, req.scope) : []
  const permitted = inReach.filter((x) => typeof x === "string" && x)
  if (!d.ok || permitted.length === 0) return { ok: false, userIds: [], basis: `approverFor:${d.basis ?? "refused"}`, reason: d.reason ?? "the authority hierarchy named nobody" }
  const primary = (Array.isArray(d.primaryUserIds) ? d.primaryUserIds : []).filter((x) => permitted.includes(x))
  return { ok: true, userIds: permitted, primaryUserIds: primary.length ? primary : permitted, basis: `approverFor:${d.basis ?? "c5"}` }
}

// ── ON-CAMERA RELEASES (wave 159, lane ZV) ────────────────────────────────────
//
// A real person who is not the agent — a client giving a testimonial, a local answering an interview question — appears on
// camera only with a RECORDED release: who they are, what they agreed to (organic posts, paid ads, or both), the exact release
// text they agreed to (its version and SHA-256), how and when they signed, and — for a minor — the guardian who signed for
// them. It is checked before ANY render (lib/video/video-render-hold.ts) and before any post (staging, above) or ad
// (lib/ads/launch-assembler.ts). No release → held. A revoked release, a release to an older text, or a release that does not
// cover the use → held. The agent's OWN likeness is a different grant (lib/did/consent.ts, lib/did/voice-consent.ts) and is
// not read here. The record is `on_camera_releases` (owner packet
// supabase/migrations/m1470-a-real-person-on-camera-is-filmed-only-with-a-recorded-release.sql). Until it is applied, every
// check reads "not switched on yet" and HOLDS — fail closed (CLAUDE.md §4).

/** The release text in force. A new version means every earlier release must be re-signed before new use. */
export const ON_CAMERA_RELEASE_TEXT_VERSION = "2026-12-v1"

/** The words the person agrees to (plain English, shown in full before they sign). Counsel reviews this text — OWNER-HELD. */
export const ON_CAMERA_RELEASE_TEXT = [
  "I agree that the brokerage named on this release, and its agents, may record my image, voice and words for a real-estate video.",
  "I agree to the uses I have ticked: posts on the brokerage's and its agents' own pages and channels (organic), and/or paid advertisements, including advertisements run from an agent's or a partner's account with the brokerage's permission (paid).",
  "My words will not be re-written, re-voiced or attributed to anyone else, and I will not be shown saying anything I did not say.",
  "I am not being paid for this unless that is written on this release.",
  "I may withdraw this release at any time for future use by telling the brokerage; videos already published may take a reasonable time to come down.",
  "If I am signing for a minor, I am their parent or legal guardian and I agree on their behalf.",
].join("\n")

export type OnCameraUse = "render" | "organic" | "paid"
export interface OnCameraSubjectRef {
  releaseId: string | null
  name: string | null
  /** WAVE 159 round Z (lane ZRA, B5): the person the video names, when it names one by contact (contacts.id). */
  contactId?: string | null
  /** WAVE 159 round Z (lane ZRA, B5): who named this release on the video (attachOnCameraReleaseToVideo). A record of who did it,
   *  carried into the ad package's subject list — NOT evidence that a release covers the video: the session can write it, so the
   *  check decides coverage from the release's own server-written pin alone (round QZ, SQ-R2 review C-1). */
  attachedBy?: string | null
}

/** Video kinds that show a real person who is not the agent — a release is required even when nobody listed them. */
const THIRD_PARTY_ON_CAMERA_TYPES = new Set(["testimonial"])

/** PURE. Who is on camera in this video, and whether a release is required (a third-party kind, or any listed subject). */
export function onCameraSubjectsOf(row: { video_type?: string | null; video_metadata?: Record<string, unknown> | null }): { required: boolean; subjects: OnCameraSubjectRef[] } {
  const raw = (row.video_metadata as { on_camera_subjects?: unknown } | null | undefined)?.on_camera_subjects
  const subjects: OnCameraSubjectRef[] = Array.isArray(raw)
    ? raw.map((x) => {
        const o = (x ?? {}) as { release_id?: unknown; name?: unknown; contact_id?: unknown; attached_by?: unknown }
        const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null)
        return { releaseId: text(o.release_id), name: typeof o.name === "string" ? o.name : null, contactId: text(o.contact_id), attachedBy: text(o.attached_by) }
      })
    : []
  return { required: subjects.length > 0 || THIRD_PARTY_ON_CAMERA_TYPES.has(String(row.video_type ?? "")), subjects }
}

export interface OnCameraReleaseVerdict {
  ok: boolean
  state: "verified" | "not_required" | "missing" | "not_switched_on" | "unreadable"
  checked: number
  reasons: string[]
}

/** Wave 159 round QZ (lane QV): the revision stamp the read-modify-writes of video_metadata in this file check, so a write
 *  that lost a race re-reads instead of writing back a list it never saw. Absent = revision 0 (matched by `is null`). */
const META_REV_KEY = "meta_rev"
const META_REV_PATH = `video_metadata->>${META_REV_KEY}`
const META_WRITE_ATTEMPTS = 3
function metaRevOf(meta: Record<string, unknown> | null | undefined): number {
  const n = Number(meta?.[META_REV_KEY])
  return Number.isInteger(n) && n > 0 ? n : 0
}

/** The read refused because the table / column does not exist yet — the owner packet is not applied. */
function notSwitchedOn(err: { code?: string; message?: string } | null | undefined): boolean {
  const code = String(err?.code ?? "")
  return code === "42P01" || code === "PGRST205" || code === "42703" || code === "PGRST204" || /does not exist|could not find the table/i.test(String(err?.message ?? ""))
}

/**
 * THE CHECK. Every subject has a release IN THIS TENANT that is unrevoked, signed to the text in force, signed by a guardian
 * when the subject is a minor, and covers `use` (render = any use agreed; organic; paid). Never throws; fails closed.
 *
 * WAVE 159 round Z (lane ZRA, B5) — A RELEASE COVERS ITS OWN PERSON ON ITS OWN VIDEO. Any unrevoked release of the tenant used to
 * satisfy any video: person A's release for video X cleared video Y showing person B. Now a release pinned to a video
 * (video_project_id) covers only that video — `videoId` is the video being judged, and a caller that cannot name it is refused
 * for a pinned release (fail closed); a release pinned to a person (subject_contact_id) does not cover a different person the
 * video names; the name on the video must be the name that signed. A release pinned to NO video covers nothing (round QZ, SQ-R2,
 * P2-3 and its review C-1: decided first, never echoed) — the one writer pins every release to the video it was signed for, so a
 * release pinned to none lost its video (ON DELETE SET NULL, m1470) and is signed again for the video that shows the person.
 */
export async function verifyOnCameraReleases(svc: Db, input: { brokerageId: string; subjects: OnCameraSubjectRef[]; use: OnCameraUse; videoId?: string | null }): Promise<OnCameraReleaseVerdict> {
  const subjects = input.subjects ?? []
  if (subjects.length === 0) return { ok: false, state: "missing", checked: 0, reasons: ["nobody on camera has a release on record — record the person's on-camera release first"] }
  const unnamed = subjects.filter((x) => !x.releaseId)
  if (unnamed.length) return { ok: false, state: "missing", checked: 0, reasons: [`${unnamed.length} ${unnamed.length === 1 ? "person on camera has" : "people on camera have"} no release on record (${unnamed.map((x) => x.name ?? "unnamed").join(", ")})`] }
  // A release covers only the video it was signed for, so a check that names no video can match none (fail closed).
  const videoId = String(input.videoId ?? "").trim() || null
  if (!videoId) return { ok: false, state: "missing", checked: 0, reasons: ["no video is named for this release check, so no release can be matched to it — held"] }
  try {
    const ids = [...new Set(subjects.map((x) => x.releaseId as string))]
    const { data, error } = await svc.from("on_camera_releases")
      .select("id, subject_name, subject_contact_id, video_project_id, is_minor, guardian_name, guardian_relationship, guardian_signed_name, signed_name, signature_method, release_text_version, release_text_sha256, uses_organic, uses_paid, signed_at, recorded_by, revoked_at, revoked_by, revoked_reason")
      .eq("brokerage_id", input.brokerageId).in("id", ids)
    if (error) {
      return notSwitchedOn(error)
        ? { ok: false, state: "not_switched_on", checked: 0, reasons: ["on-camera releases are not switched on yet (owner packet m1470 is not applied) — nothing with a real person on camera is rendered or posted until it is"] }
        : { ok: false, state: "unreadable", checked: 0, reasons: [`the on-camera releases could not be read (${error.message ?? "unknown"}) — held`] }
    }
    const byId = new Map(((data ?? []) as Array<Record<string, any>>).map((r) => [String(r.id), r]))
    const reasons: string[] = []
    const norm = (x: unknown) => String(x ?? "").trim().toLowerCase().replace(/\s+/g, " ")
    // The evidence a release carries is READ here, not only written (wave 159 round QZ, integration, test:opposite-missing 1a): the
    // fingerprint of the exact words signed, how it was signed and the adult's own signature hold a release that lacks them, and a
    // withdrawal says why and whether its recorder made it.
    const textInForceSha = await sha256Hex(ON_CAMERA_RELEASE_TEXT)
    for (const sub of subjects) {
      const r = byId.get(sub.releaseId as string)
      // WAVE 159 round QZ (lane SQ-R2 — review finding P2-3, and the SQ-R2 review's C-1): WHOSE release may cover THIS video,
      // decided FIRST. The release ids come from ai_video_projects.video_metadata.on_camera_subjects, which a signed-in seat of the
      // tenant can write — and with them `attached_by` and `contact_id`. So a session could name ANOTHER agent's release on its own
      // video and have it count, and every reason below would read that release's details back to it (the signer's name, why it
      // was withdrawn). A release counts here only when it is pinned to THIS video (video_project_id, written by the server when it
      // was recorded — recordOnCameraRelease refuses a release for no video). P2-3 first let a release pinned to no video count
      // when this video's agent had recorded it; the review showed that test rests on ai_video_projects.agent_id, which a session
      // of the tenant can rewrite, so it was not evidence either. A release pinned to no video now covers nothing: its video was
      // deleted (ON DELETE SET NULL) or it predates the pin, and the person signs again for the video that shows them. Until a
      // release passes, its reason names the person only by the name the video lists, never by the release's own fields.
      const label = String(sub.name ?? "").trim() || "a person on camera"
      if (!r) { reasons.push(`${label}: no release with that reference in this brokerage`); continue }
      if (!r.video_project_id || r.video_project_id !== videoId) {
        reasons.push(!r.video_project_id
          ? `${label}: that release is tied to no video (the video it was signed for was deleted) — record their release for this video`
          : `${label}: that release was signed for a different video — record their release for this one`)
        continue
      }
      const who = sub.name ?? r.subject_name ?? "a person on camera"
      if (r.revoked_at) {
        const why = String(r.revoked_reason ?? "").trim()
        const by = !r.revoked_by ? "" : r.revoked_by === r.recorded_by ? " by the person who recorded it" : " by another member of the brokerage"
        reasons.push(`${who}: the release was withdrawn${by}${why ? ` (${why})` : ""}`); continue
      }
      if (r.release_text_version !== ON_CAMERA_RELEASE_TEXT_VERSION) { reasons.push(`${who}: signed an earlier release text — they re-sign the current one before new use`); continue }
      if (!r.signed_at) { reasons.push(`${who}: the release was never signed`); continue }
      if (r.is_minor === true && !(String(r.guardian_name ?? "").trim() && String(r.guardian_signed_name ?? "").trim())) { reasons.push(`${who}: a minor's release is signed by their parent or guardian — no guardian signature is on record`); continue }
      // Who the guardian is to the minor is the evidence that the person who signed may sign for them; a release without it does
      // not show that, so it is held until it is recorded (recordOnCameraRelease now requires it for a minor).
      if (r.is_minor === true && !String(r.guardian_relationship ?? "").trim()) { reasons.push(`${who}: a minor's release names the guardian's relationship to them (parent, legal guardian) — none is on record; record the release again with it`); continue }
      if (!ON_CAMERA_SIGNATURE_METHODS.includes(String(r.signature_method ?? "") as RecordOnCameraReleaseInput["signatureMethod"])) { reasons.push(`${who}: how the release was signed is not on record — record the release again`); continue }
      if (r.is_minor !== true && norm(r.signed_name) !== norm(r.subject_name)) { reasons.push(`${who}: the adult's own signature is not on the release (or does not match their name) — record the release again`); continue }
      // The version names the text; the fingerprint proves the WORDS. A release whose fingerprint is not the text in force was
      // signed to different words under the same version (or carries none) — they re-sign before new use.
      if (String(r.release_text_sha256 ?? "").toLowerCase() !== textInForceSha) { reasons.push(`${who}: the words they signed are not the release text in force (its fingerprint differs or is missing) — they re-sign the current one before new use`); continue }
      // B5 — whose release, for which video. A release is only as good as the person and the video it was signed for: one pinned
      // to another video or to none (refused above, before any of its fields was read back), or signed by another contact or
      // another name, covers no one here. (The round-Z rule "pinned to nothing and attached by nobody" is subsumed by the
      // refusal above: a release pinned to no video covers nothing, attached or not.)
      if (r.subject_contact_id && sub.contactId && r.subject_contact_id !== sub.contactId) { reasons.push(`${who}: that release was signed by a different person than the one this video names`); continue }
      if (sub.name && r.subject_name && norm(sub.name) !== norm(r.subject_name)) { reasons.push(`${who}: the release on record was signed by someone else (${r.subject_name})`); continue }
      const covers = input.use === "paid" ? r.uses_paid === true : input.use === "organic" ? r.uses_organic === true : (r.uses_paid === true || r.uses_organic === true)
      if (!covers) reasons.push(`${who}: the release does not cover ${input.use === "paid" ? "paid advertising" : input.use === "organic" ? "organic posts" : "any use"}`)
    }
    return reasons.length ? { ok: false, state: "missing", checked: subjects.length, reasons } : { ok: true, state: "verified", checked: subjects.length, reasons: [] }
  } catch (e) {
    return { ok: false, state: "unreadable", checked: 0, reasons: [`the release check could not run (${e instanceof Error ? e.message : String(e)}) — held`] }
  }
}

type VideoAgentRead = { ok: true; userId: string | null } | { ok: false; error: string }

/** The users.id of the agent a video belongs to (ai_video_projects.agent_id is an agents.id; crossed through agents.user_id —
 *  the two ids are disjoint, CLAUDE.md §3). Both reads tenant-pinned, each error read: a refused read refuses, never "no agent".
 *  A video that is absent, or belongs to no agent, reads as userId null — never as anyone's.
 *  Read by the D-ID render door (app/api/did/generate-video/route.ts, "WHOSE VIDEO"): a seat renders its own face and voice
 *  only onto its own video (round QZ, SQ-R2 review C-1). */
export async function readVideoAgentUserId(svc: Db, brokerageId: string, videoId: string): Promise<VideoAgentRead> {
  const { data: v, error: vErr } = await svc.from("ai_video_projects").select("id, agent_id").eq("brokerage_id", brokerageId).eq("id", videoId).maybeSingle()
  if (vErr) return { ok: false, error: `the video could not be read (${vErr.message ?? "unknown"})` }
  const agentId = (v as { agent_id?: string | null } | null)?.agent_id ?? null
  if (!agentId) return { ok: true, userId: null }
  const { data: a, error: aErr } = await svc.from("agents").select("id, user_id").eq("brokerage_id", brokerageId).eq("id", agentId).maybeSingle()
  if (aErr) return { ok: false, error: `the video's agent could not be read (${aErr.message ?? "unknown"})` }
  return { ok: true, userId: (a as { user_id?: string | null } | null)?.user_id ?? null }
}

/** How a release may be signed — the writer's input type and the check's reading of signature_method, one list. */
const ON_CAMERA_SIGNATURE_METHODS: ReadonlyArray<RecordOnCameraReleaseInput["signatureMethod"]> = ["typed_name", "drawn", "e_sign_provider"]

/** SHA-256 hex of the release text — Web Crypto, so this module stays importable in any runtime. */
async function sha256Hex(text: string): Promise<string> {
  const buf = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("")
}

export interface RecordOnCameraReleaseInput {
  /** From the SESSION — never a body field. */
  brokerageId: string
  recordedByUserId: string
  subjectName: string
  subjectContactId?: string | null
  isMinor: boolean
  guardianName?: string | null
  guardianRelationship?: string | null
  guardianSignedName?: string | null
  /** The name the subject (adult) typed or drew to sign. */
  signedName?: string | null
  usesOrganic: boolean
  usesPaid: boolean
  signatureMethod: "typed_name" | "drawn" | "e_sign_provider"
  /** The version the signer was SHOWN — must be the text in force. */
  releaseTextVersion: string
  /** The video the person signed for — REQUIRED (round QZ, SQ-R2 review C-1): a release covers only the video it is pinned to
   *  (verifyOnCameraReleases), so a release for no video would be a row that covers nothing. Optional in the type only so that a
   *  caller that leaves it out is REFUSED in words rather than failing to compile around it. */
  videoProjectId?: string | null
}

/**
 * Record a signed on-camera release, signed on the spot. Refuses (never writes) when no video is named, the signer was shown an
 * older text, no use is ticked, the adult's signature does not match their name, or a minor has no guardian signature or no
 * stated relationship. A counted write.
 */
export async function recordOnCameraRelease(svc: Db, input: RecordOnCameraReleaseInput, deps: { now?: Date } = {}): Promise<{ ok: true; releaseId: string } | { ok: false; error: string }> {
  const name = String(input.subjectName ?? "").trim()
  if (!input.brokerageId || !input.recordedByUserId) return { ok: false, error: "not signed in" }
  if (!String(input.videoProjectId ?? "").trim()) return { ok: false, error: "which video is this release for? A release covers only the video the person signed it for" }
  if (!name) return { ok: false, error: "the person's name is required" }
  if (input.releaseTextVersion !== ON_CAMERA_RELEASE_TEXT_VERSION) return { ok: false, error: "this release text is out of date — reload and show the person the current text" }
  if (!input.usesOrganic && !input.usesPaid) return { ok: false, error: "tick at least one use (posts, ads, or both)" }
  if (!ON_CAMERA_SIGNATURE_METHODS.includes(input.signatureMethod)) return { ok: false, error: "say how the release was signed (typed name, drawn, or an e-signature provider)" }
  const norm = (x: string | null | undefined) => String(x ?? "").trim().toLowerCase().replace(/\s+/g, " ")
  if (input.isMinor) {
    if (!String(input.guardianName ?? "").trim() || !String(input.guardianSignedName ?? "").trim()) return { ok: false, error: "a minor's release is signed by their parent or guardian" }
    if (norm(input.guardianSignedName) !== norm(input.guardianName)) return { ok: false, error: "the guardian's signature must match the guardian's name" }
    if (!String(input.guardianRelationship ?? "").trim()) return { ok: false, error: "say how the guardian is related to the minor (parent, legal guardian)" }
  } else if (norm(input.signedName) !== norm(name)) {
    return { ok: false, error: "the signature must match the person's name" }
  }
  try {
    const now = (deps.now ?? new Date()).toISOString()
    const row = {
      brokerage_id: input.brokerageId, recorded_by: input.recordedByUserId, video_project_id: String(input.videoProjectId).trim(),
      subject_name: name, subject_contact_id: input.subjectContactId ?? null, is_minor: input.isMinor,
      guardian_name: input.isMinor ? String(input.guardianName).trim() : null,
      guardian_relationship: input.isMinor ? String(input.guardianRelationship).trim() : null,
      guardian_signed_name: input.isMinor ? String(input.guardianSignedName).trim() : null,
      signed_name: input.isMinor ? null : String(input.signedName).trim(),
      signature_method: input.signatureMethod, release_text_version: ON_CAMERA_RELEASE_TEXT_VERSION,
      release_text_sha256: await sha256Hex(ON_CAMERA_RELEASE_TEXT), uses_organic: input.usesOrganic, uses_paid: input.usesPaid, signed_at: now,
    }
    const { data, error } = await svc.from("on_camera_releases").insert(row).select("id")
    if (error) return { ok: false, error: notSwitchedOn(error) ? "on-camera releases are not switched on yet (owner packet m1470 is not applied)" : `the release was refused: ${error.message ?? "unknown"}` }
    if (!Array.isArray(data) || data.length !== 1) return { ok: false, error: "the release write matched no row" }
    return { ok: true, releaseId: String((data[0] as { id: string }).id) }
  } catch (e) {
    return { ok: false, error: `the release could not be recorded: ${e instanceof Error ? e.message : String(e)}` }
  }
}

/**
 * WAVE 159 round Z (lane ZRA, A4) — WHOSE release this is, read before anyone may withdraw it: the video it was signed for and
 * the seat that recorded it. Tenant-pinned, the error read; a table not switched on yet says so. The withdraw door judges reach
 * from this (app/dashboard/marketing/video-staging/actions.ts withdrawOnCameraReleaseAction). Never throws.
 */
export async function readOnCameraReleaseOwnership(svc: Db, input: { brokerageId: string; releaseId: string }): Promise<{ ok: true; videoProjectId: string | null; recordedBy: string | null } | { ok: false; error: string }> {
  if (!input.brokerageId) return { ok: false, error: "not signed in" }
  if (!String(input.releaseId ?? "").trim()) return { ok: false, error: "which release is being withdrawn?" }
  try {
    const { data, error } = await svc.from("on_camera_releases").select("id, video_project_id, recorded_by").eq("brokerage_id", input.brokerageId).eq("id", input.releaseId).maybeSingle()
    if (error) return { ok: false, error: notSwitchedOn(error) ? "on-camera releases are not switched on yet (owner packet m1470 is not applied)" : `the release could not be read: ${error.message ?? "unknown"}` }
    if (!data) return { ok: false, error: "no release with that reference in this brokerage" }
    const r = data as { video_project_id?: string | null; recorded_by?: string | null }
    return { ok: true, videoProjectId: r.video_project_id ?? null, recordedBy: r.recorded_by ?? null }
  } catch (e) {
    return { ok: false, error: `the release could not be read: ${e instanceof Error ? e.message : String(e)}` }
  }
}

/**
 * The person withdraws their release (the release text promises they may). Stamps the withdrawal ONCE — tenant-pinned, only
 * on a release not already withdrawn — and counts the row: zero rows is a refusal said in words, never a silent success
 * (CLAUDE.md §3). Every later render, post and ad of that person is held by verifyOnCameraReleases.
 */
export async function revokeOnCameraRelease(svc: Db, input: { brokerageId: string; releaseId: string; revokedByUserId: string; reason?: string | null }, deps: { now?: Date } = {}): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!input.brokerageId || !input.revokedByUserId) return { ok: false, error: "not signed in" }
  if (!String(input.releaseId ?? "").trim()) return { ok: false, error: "which release is being withdrawn?" }
  try {
    const { data, error } = await svc.from("on_camera_releases")
      .update({ revoked_at: (deps.now ?? new Date()).toISOString(), revoked_by: input.revokedByUserId, revoked_reason: String(input.reason ?? "").trim() || null })
      .eq("brokerage_id", input.brokerageId).eq("id", input.releaseId).is("revoked_at", null)
      .select("id")
    if (error) return { ok: false, error: notSwitchedOn(error) ? "on-camera releases are not switched on yet (owner packet m1470 is not applied)" : `the withdrawal was refused: ${error.message ?? "unknown"}` }
    if (!Array.isArray(data) || data.length !== 1) return { ok: false, error: "no release with that reference is open in this brokerage (already withdrawn, or not this brokerage's)" }
    return { ok: true }
  } catch (e) {
    return { ok: false, error: `the withdrawal could not be recorded: ${e instanceof Error ? e.message : String(e)}` }
  }
}

/**
 * Name a recorded release on the video it covers: appends { release_id, name } to ai_video_projects.video_metadata
 * .on_camera_subjects — the list onCameraSubjectsOf reads at the render door, the staging door and the ad package. Both rows
 * are tenant-pinned: the release must be this brokerage's and still open, the video this brokerage's. The update is counted —
 * a write that matched no row is a refusal said in words, never a silent success (CLAUDE.md §3). Idempotent: a release
 * already named on the video is not added twice. Never throws.
 * WAVE 159 round Z (lane ZRA, B5): a release signed for ANOTHER video is refused here, and every attach records who made it
 * (`attached_by`, `attached_at`) and the person the release names (`contact_id`) — the explicit attach verifyOnCameraReleases
 * asks of a release pinned to no video and no person.
 */
export async function attachOnCameraReleaseToVideo(svc: Db, input: { brokerageId: string; videoId: string; releaseId: string; attachedByUserId?: string | null }, deps: { now?: Date } = {}): Promise<{ ok: true; subjects: number } | { ok: false; error: string }> {
  if (!input.brokerageId) return { ok: false, error: "not signed in" }
  if (!String(input.videoId ?? "").trim() || !String(input.releaseId ?? "").trim()) return { ok: false, error: "which video, and which release?" }
  try {
    const { data: rel, error: relErr } = await svc.from("on_camera_releases").select("id, subject_name, subject_contact_id, video_project_id, revoked_at")
      .eq("brokerage_id", input.brokerageId).eq("id", input.releaseId).maybeSingle()
    if (relErr) return { ok: false, error: notSwitchedOn(relErr) ? "on-camera releases are not switched on yet (owner packet m1470 is not applied)" : `the release could not be read: ${relErr.message ?? "unknown"}` }
    if (!rel) return { ok: false, error: "no release with that reference in this brokerage" }
    if ((rel as { revoked_at?: string | null }).revoked_at) return { ok: false, error: "that release was withdrawn — it cannot cover a video" }
    const pinnedTo = (rel as { video_project_id?: string | null }).video_project_id ?? null
    // A release pinned to no video covers nothing (verifyOnCameraReleases, round QZ SQ-R2 review C-1) — naming it on a video
    // would list a subject the render door can only hold, so it is refused here in the same words.
    if (!pinnedTo) return { ok: false, error: "that release is tied to no video (the video it was signed for was deleted) — record the person's release for this video" }
    if (pinnedTo !== input.videoId) return { ok: false, error: "that release was signed for a different video — record the person's release for this one" }
    const attachedBy = String(input.attachedByUserId ?? "").trim()
    if (!attachedBy) return { ok: false, error: "who is attaching this release? An attach records the person who made it" }
    // WAVE 159 round QZ (lane QV) — THE ATTACH RACE (a ZV shortfall). This was a read-modify-write of the whole
    // video_metadata: two attaches (or an attach and a staging write) that read the same row both wrote, and the later one
    // erased the release the earlier one named — the person's release was recorded, the video no longer named it, and the
    // render door then held a video whose release is on file. The write now matches only while `video_metadata.meta_rev` is
    // still the one read (videoMetadataRevFilter); a write that lost re-reads and re-applies itself on the fresh row.
    for (let attempt = 0; attempt < META_WRITE_ATTEMPTS; attempt++) {
      const { data: vid, error: vidErr } = await svc.from("ai_video_projects").select("id, video_metadata")
        .eq("brokerage_id", input.brokerageId).eq("id", input.videoId).maybeSingle()
      if (vidErr) return { ok: false, error: `the video could not be read: ${vidErr.message ?? "unknown"}` }
      if (!vid) return { ok: false, error: "no such video in this brokerage" }
      const rawMeta = (vid as { video_metadata?: unknown }).video_metadata
      const meta: Record<string, unknown> = rawMeta && typeof rawMeta === "object" && !Array.isArray(rawMeta) ? { ...(rawMeta as Record<string, unknown>) } : {}
      const listed = Array.isArray(meta.on_camera_subjects) ? (meta.on_camera_subjects as unknown[]).filter((x) => !!x && typeof x === "object") as Array<Record<string, unknown>> : []
      if (listed.some((x) => x.release_id === input.releaseId)) return { ok: true, subjects: listed.length }
      const next = [...listed, {
        release_id: input.releaseId, name: (rel as { subject_name?: string | null }).subject_name ?? null,
        contact_id: (rel as { subject_contact_id?: string | null }).subject_contact_id ?? null,
        attached_by: attachedBy, attached_at: (deps.now ?? new Date()).toISOString(),
      }]
      const rev = metaRevOf(meta)
      const { data: upd, error: updErr } = await svc.from("ai_video_projects").update({ video_metadata: { ...meta, on_camera_subjects: next, [META_REV_KEY]: rev + 1 } })
        .eq("brokerage_id", input.brokerageId).eq("id", input.videoId)
        .filter(META_REV_PATH, rev === 0 ? "is" : "eq", rev === 0 ? null : String(rev)).select("id")
      if (updErr) return { ok: false, error: `the video was not updated: ${updErr.message ?? "unknown"}` }
      if (Array.isArray(upd) && upd.length === 1) return { ok: true, subjects: next.length }
    }
    return { ok: false, error: "the video kept changing while the release was being named on it — nothing was overwritten; try again" }
  } catch (e) {
    return { ok: false, error: `the release could not be named on the video: ${e instanceof Error ? e.message : String(e)}` }
  }
}

// ── STAGE ────────────────────────────────────────────────────────────────────

/** When the Asset Manager checks that the assigned approver acted on a staged video (C14 supervision window, not a publish timer). */
const VIDEO_APPROVAL_SLA_HOURS = 24

export interface StageVideoDeps {
  now?: Date
  approverFor?: ApproverResolver
  /** The brand survivor (lib/kernel/brand-compliance.ts checkBrandCompliance) — seam for the proof. */
  brand?: (a: { brokerageId: string; videoId: string }) => Promise<{ passed: boolean; violations: string[] }>
  /** The approver's bell — seam; default a notifications row per assigned approver. */
  notify?: (a: { brokerageId: string; userIds: string[]; videoId: string; title: string }, svc: Db) => Promise<{ sent: number; errors: string[] }>
}

export type StageVideoResult =
  /** blockers = what the checks FOUND (rights, branding, no approver …); waitingOn = what the next stage waits for (the approver). */
  | { ok: true; staged: true; stage: VideoStage; blockers: string[]; waitingOn: string[]; channels: StagedVideoChannel[]; approverUserIds: string[]; notified: number }
  | { ok: true; staged: false; reason: string }
  | { ok: false; error: string }

const STAGE_COLUMNS = "id, brokerage_id, agent_id, title, video_type, audience_type, usage_intent, contact_id, learning_module_id, approval_status, approved_by, status, compliance_status, video_url, video_provider, is_published, video_metadata"

/**
 * Stage ONE video: run the checks, choose the audience + channels, assign the approver(s), record it on the asset (a counted,
 * tenant-pinned write) and tell the approver(s). Idempotent (re-staging rewrites the same record from the row's current
 * facts; an approved video's approval is never touched). Never throws.
 */
export async function stageVideoForPublication(svc: Db, input: { brokerageId: string; videoId: string }, deps: StageVideoDeps = {}): Promise<StageVideoResult> {
  try {
    const now = deps.now ?? new Date()
    const { data, error } = await svc.from("ai_video_projects").select(STAGE_COLUMNS).eq("id", input.videoId).eq("brokerage_id", input.brokerageId).maybeSingle()
    if (error) return { ok: false, error: `ai_video_projects read refused: ${error.message ?? "unknown"}` }
    const row = data as (StageableVideoRow & { title?: string | null }) | null
    if (!row) return { ok: false, error: "video not found in this brokerage" }
    if (LISTING.has(String(row.video_type ?? ""))) return { ok: true, staged: false, reason: "a listing video — staged by its listing rail" }

    // AUDIENCE — classifyPublicVideo's verdict on everything but the approval it is waiting for.
    const audienceVerdict = classifyPublicVideo({ ...row, approval_status: "approved", status: isPlayable(row) ? (row.status ?? "completed") : "completed", compliance_status: row.compliance_status, video_url: row.video_url ?? "https://pending" })
    const personal = !audienceVerdict.public && ["personal_or_client_kind", "addressed_to_a_contact", "education_module_video", "in_house_audience", "mls_only_cut"].includes(audienceVerdict.reason)
    // A personal / client / in-house / training / MLS video is never broadcast and is not staged for publication — it stays
    // with its own delivery rail (client-video-delivery, the portal welcome video, the education OS). Nothing is written.
    if (personal) return { ok: true, staged: false, reason: `not a broadcast video (${(audienceVerdict as { reason: string }).reason}) — it keeps its own delivery rail` }
    const blockers: string[] = []
    if (!audienceVerdict.public && !personal) blockers.push(`public check: ${audienceVerdict.reason}`)

    // PLAYABLE
    const playable = isPlayable(row)
    if (!playable) blockers.push("not playable yet (no finished, hosted file)")

    // RIGHTS
    const meta = (row.video_metadata ?? {}) as Record<string, any>
    const checks: VideoStagingRecord["rights"]["checks"] = []
    // TOMBSTONE (wave 159, lane ZV): `video_metadata.testimonial_consent.verified` was read here and written by NOTHING — a
    // staff-typed flag with no record behind it (a writerless read, CLAUDE.md §1). The survivor is the RECORDED, versioned
    // on-camera release (verifyOnCameraReleases below, owner packet m1470), and it now covers every real person on camera, not
    // only a testimonial. Staging is for the organic public channels, so the release must cover organic use.
    const onCamera = onCameraSubjectsOf(row)
    if (onCamera.required) {
      const verdict = await verifyOnCameraReleases(svc, { brokerageId: input.brokerageId, subjects: onCamera.subjects, use: "organic", videoId: input.videoId })
      checks.push({ key: "on_camera_release", ok: verdict.ok, detail: verdict.ok ? `on-camera release verified for ${verdict.checked} ${verdict.checked === 1 ? "person" : "people"} (organic use)` : `a real person on camera needs their verified consent — a recorded on-camera release — before it is public: ${verdict.reasons.join("; ")}` })
    }
    if (row.video_provider === "did") checks.push({ key: "likeness_consent", ok: true, detail: "enforced at render submit — a video-sourced avatar is refused without a verified on-camera consent (lib/did/avatar-consent-gate.ts)" })
    const musicId = typeof meta.music_asset_id === "string" ? meta.music_asset_id : null
    if (musicId) {
      const m = await svc.from("video_assets").select("id, license_url, license_attribution").eq("id", musicId).maybeSingle()
      if (m.error) checks.push({ key: "music_licence", ok: false, detail: `music asset unreadable: ${m.error.message ?? "unknown"}` })
      else {
        const lic = m.data as { license_url?: string | null; license_attribution?: string | null } | null
        checks.push({ key: "music_licence", ok: !!(lic?.license_url || lic?.license_attribution), detail: lic?.license_url || lic?.license_attribution ? "license recorded on the music asset" : "the music bed carries no license record" })
      }
    }
    const rightsOk = checks.every((c) => c.ok)
    for (const c of checks) if (!c.ok) blockers.push(`rights: ${c.detail}`)

    // BRANDING — the survivor's video check (advertising law: verbal disclosure + visual overlay on public marketing).
    let branding: VideoStagingRecord["branding"] = { ok: true, violations: [], basis: "not public marketing — no broadcast branding required" }
    if (!personal) {
      const brand = deps.brand ?? (async (a) => {
        const { checkBrandCompliance } = await import("@/lib/kernel/brand-compliance")
        return checkBrandCompliance({ contentType: "video", contentId: a.videoId, brokerageId: a.brokerageId })
      })
      const b = await brand({ brokerageId: input.brokerageId, videoId: row.id }).catch((e: unknown) => ({ passed: false, violations: [`brand check could not run: ${e instanceof Error ? e.message : String(e)}`] }))
      branding = { ok: b.passed, violations: b.violations, basis: "lib/kernel/brand-compliance.ts checkBrandCompliance('video')" }
      for (const v of b.violations) blockers.push(`branding: ${v}`)
    }

    // CHANNELS — the tenant's policy; a personal video gets none.
    const channels: StagedVideoChannel[] = []
    if (!personal) {
      const policy = await readVideoAutoPublishPolicy(svc, input.brokerageId)
      if (!policy.readable) blockers.push(`tenant policy unreadable — no channel chosen: ${policy.reason}`)
      else {
        channels.push("landing_page")
        if (policy.youtube) channels.push("youtube")
      }
    }

    // APPROVER — C5 (team/agent scope from the video's own agent row, in this tenant).
    let approver: VideoStagingRecord["approver"] = null
    if (!personal) {
      // The video is its agent's OWN asset (ai_video_projects carries no team column — C5 derives the owner's team itself);
      // with no agent it is a brokerage asset.
      const answer = await (deps.approverFor ?? defaultApproverFor)({ brokerageId: input.brokerageId, assetKind: VIDEO_STAGING_ASSET_KIND, scope: row.agent_id ? { agentId: row.agent_id } : {} }, svc)
        .catch((e: unknown): ApproverAnswer => ({ ok: false, userIds: [], basis: "approverFor", reason: e instanceof Error ? e.message : String(e) }))
      if (answer.ok && answer.userIds.length) {
        const permitted = [...new Set(answer.userIds)]
        const primary = (answer.primaryUserIds ?? []).filter((u: string) => permitted.includes(u))
        approver = { user_ids: permitted, primary_user_ids: primary.length ? primary : permitted, basis: answer.basis, assigned_at: now.toISOString() }
      }
      else blockers.push(`no approver assigned: ${answer.reason ?? "the authority hierarchy named nobody"}`)
    }

    const record: VideoStagingRecord = {
      version: 1, staged_at: now.toISOString(), playable: { ok: playable, basis: playable ? "finished status + hosted file (the playable-output completion rule)" : "not finished or not hosted" },
      rights: { ok: rightsOk, checks }, branding, audience: personal ? "personal" : "public_marketing", channels, approver, blockers,
    }
    // Wave 159 round QZ (lane QV): the staging write carries the same revision check as the release attach, so a staging run
    // that read the row before a release was attached cannot write back the list without it.
    const rev = metaRevOf(meta)
    const patch: Record<string, unknown> = { video_metadata: { ...meta, staging: record, [META_REV_KEY]: rev + 1 }, updated_at: now.toISOString() }
    // A rendered draft enters the ONE approval queue (pending_review) — never approved here.
    if (!personal && playable && (row.approval_status === "draft" || !row.approval_status)) patch.approval_status = "pending_review"
    const w = await svc.from("ai_video_projects").update(patch).eq("id", row.id).eq("brokerage_id", input.brokerageId)
      .filter(META_REV_PATH, rev === 0 ? "is" : "eq", rev === 0 ? null : String(rev)).select("id")
    if (w.error) return { ok: false, error: `the staging record was refused: ${w.error.message ?? "unknown"}` }
    if (!Array.isArray(w.data) || w.data.length !== 1) return { ok: false, error: "the video changed while it was being staged (a release may have been attached) — nothing was overwritten; stage it again" }

    // TELL THE ASSIGNED APPROVER(S) at once — only when there is something for them to approve.
    let notified = 0
    if (approver && playable && record.blockers.length === 0 && row.approval_status !== "approved" && row.approval_status !== "published") {
      const notify = deps.notify ?? defaultNotify
      const n = await notify({ brokerageId: input.brokerageId, userIds: approver.primary_user_ids ?? approver.user_ids, videoId: row.id, title: row.title ?? `${String(row.video_type ?? "video").replace(/_/g, " ")} video` }, svc)
      notified = n.sent
      for (const e of n.errors) console.error(`[video-staging] approver bell refused for video ${row.id}: ${e}`)
      // C14 (wave 147, lane 147Z — lane 147G Outside-lane 3): the approval is a PERSON's job the Asset Manager sees through —
      // one human_handoff completion per staged video (idempotent on the video), closed by the approver's decision
      // (ai_video_projects.approval_status, read back by lib/kernel/completion-tracking.ts) and belled once if nobody acts by
      // the approval SLA. Never blocks staging; a refusal is said in the log.
      try {
        const { openCompletion } = await import("@/lib/kernel/completion-tracking")
        const c = await openCompletion(svc as never, {
          brokerageId: input.brokerageId, kind: "human_handoff", ownerManager: "asset_manager", subject: { type: "ai_video_project", id: row.id },
          sourceRef: `video_staging:${row.id}`, what: `Approve or reject the staged video "${(row.title ?? String(row.video_type ?? "video")).slice(0, 80)}"`,
          stage: "awaiting_human", expectedEvidence: ["human_action"], dueAt: new Date(now.getTime() + VIDEO_APPROVAL_SLA_HOURS * 3_600_000),
          context: { video_id: row.id, agent_user_id: (approver.primary_user_ids ?? approver.user_ids)[0] ?? null },
        })
        if (!c.ok) console.warn(`[video-staging] approval completion not opened for video ${row.id}: ${c.reason}`)
      } catch (e) {
        console.warn(`[video-staging] approval completion threw for video ${row.id}: ${e instanceof Error ? e.message : String(e)}`)
      }
    }
    const after = videoStageOf({ ...row, approval_status: (patch.approval_status as string | undefined) ?? row.approval_status, video_metadata: patch.video_metadata as Record<string, unknown> })
    return { ok: true, staged: true, stage: after.stage, blockers: record.blockers, waitingOn: after.blockers, channels, approverUserIds: approver?.user_ids ?? [], notified }
  } catch (e) {
    return { ok: false, error: `stageVideoForPublication threw: ${e instanceof Error ? e.message : String(e)}` }
  }
}

async function defaultNotify(a: { brokerageId: string; userIds: string[]; videoId: string; title: string }, svc: Db): Promise<{ sent: number; errors: string[] }> {
  const out = { sent: 0, errors: [] as string[] }
  for (const userId of a.userIds) {
    const { data: existing, error: readErr } = await svc.from("notifications").select("id").eq("user_id", userId).eq("brokerage_id", a.brokerageId).eq("type", VIDEO_STAGED_NOTIFICATION_TYPE).eq("entity_id", a.videoId).limit(1)
    if (readErr) { out.errors.push(readErr.message ?? "notifications read refused"); continue }
    if ((existing ?? []).length > 0) continue
    const { error } = await svc.from("notifications").insert({
      user_id: userId, brokerage_id: a.brokerageId, type: VIDEO_STAGED_NOTIFICATION_TYPE,
      title: "A video is staged for your approval",
      body: `"${a.title}" passed its rights and branding checks and is waiting for your approval before it can be published.`,
      entity_type: "video", entity_id: a.videoId, is_read: false, priority: "high", channel: "in_app", created_at: new Date().toISOString(),
    })
    if (error) out.errors.push(error.message ?? "notification insert refused")
    else out.sent++
  }
  return out
}

// ── APPROVE ──────────────────────────────────────────────────────────────────

export interface ApproveStagedVideoDeps {
  now?: Date
  /** The ONE approval cascade (lib/kernel/approval-queue-aggregator.ts applyMarketingAssetApproval('video')) — seam. */
  release?: (videoId: string) => Promise<{ ok: true } | { ok: false; error: string }>
  /** C5 again AT APPROVAL — a membership revoked since staging (a team lead who left) no longer counts. */
  approverFor?: ApproverResolver
}

/**
 * The ASSIGNED approver approves a staged video: their user id must be one staging assigned, the video must have passed
 * rights + branding and be playable. Records approved_by / approved_at (a counted, state-fenced write), then runs the ONE
 * approval cascade (the YouTube queue and every other approval consequence). The caller is a session door that verified the
 * tenant and passes the SESSION user. Never throws.
 */
export async function approveStagedVideo(svc: Db, input: { brokerageId: string; videoId: string; approverUserId: string }, deps: ApproveStagedVideoDeps = {}): Promise<{ ok: true; stage: VideoStage } | { ok: false; error: string }> {
  try {
    const now = deps.now ?? new Date()
    const { data, error } = await svc.from("ai_video_projects").select(STAGE_COLUMNS).eq("id", input.videoId).eq("brokerage_id", input.brokerageId).maybeSingle()
    if (error) return { ok: false, error: `ai_video_projects read refused: ${error.message ?? "unknown"}` }
    const row = data as StageableVideoRow | null
    if (!row) return { ok: false, error: "video not found in this brokerage" }
    const s = stagingOf(row)
    if (!s) return { ok: false, error: "not staged — stage it first (rights, branding, audience, channel, approver)" }
    const stage = videoStageOf(row)
    if (stage.stage !== "approver_assigned") return { ok: false, error: stage.stage === "approved" || stage.stage === "published" ? "already approved" : `cannot approve at "${stage.stage}": ${stage.blockers.join("; ")}` }
    if (!s.approver || !s.approver.user_ids.includes(input.approverUserId)) return { ok: false, error: "you are not an approver the authority hierarchy assigned to this video" }
    // Re-asked NOW (C5): the assignment was a snapshot; authority is read at the moment of the approval.
    const fresh = await (deps.approverFor ?? defaultApproverFor)({ brokerageId: input.brokerageId, assetKind: VIDEO_STAGING_ASSET_KIND, scope: row.agent_id ? { agentId: row.agent_id } : {} }, svc)
      .catch((e: unknown) => ({ ok: false, userIds: [] as string[], basis: "approverFor", reason: e instanceof Error ? e.message : String(e) }))
    if (!fresh.ok || !fresh.userIds.includes(input.approverUserId)) return { ok: false, error: `you are no longer an approver of this video: ${fresh.reason ?? "the authority hierarchy changed since it was staged"}` }
    const w = await svc.from("ai_video_projects")
      .update({ approval_status: "approved", approved_by: input.approverUserId, approved_at: now.toISOString(), updated_at: now.toISOString() })
      .eq("id", row.id).eq("brokerage_id", input.brokerageId).in("approval_status", ["pending_review", "draft", "approved"]).select("id")
    if (w.error) return { ok: false, error: `approval refused: ${w.error.message ?? "unknown"}` }
    if (!Array.isArray(w.data) || w.data.length !== 1) return { ok: false, error: "the approval matched no row (the video changed state)" }
    const release = deps.release ?? (async (id: string) => {
      const { applyMarketingAssetApproval } = await import("@/lib/kernel/approval-queue-aggregator")
      return applyMarketingAssetApproval("video", id)
    })
    const r = await release(row.id).catch((e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) }))
    if (!r.ok) return { ok: false, error: `approved, but the approval cascade refused: ${r.error}` }
    return { ok: true, stage: "approved" }
  } catch (e) {
    return { ok: false, error: `approveStagedVideo threw: ${e instanceof Error ? e.message : String(e)}` }
  }
}

/** The staging board: this tenant's non-listing videos that are staged or awaiting staging, newest first. */
export async function listStagedVideos(svc: Db, input: { brokerageId: string; limit?: number }): Promise<{ videos: Array<{ id: string; title: string | null; videoType: string | null; stage: VideoStage; blockers: string[]; channels: string[]; approverUserIds: string[]; approvalStatus: string | null; onCamera: { required: boolean; subjects: OnCameraSubjectRef[] }; composition: string | null }>; error: string | null }> {
  const { data, error } = await svc.from("ai_video_projects").select(`${STAGE_COLUMNS}, created_at, provider_metadata`)
    .eq("brokerage_id", input.brokerageId).in("video_type", [...NON_LISTING_PUBLIC_VIDEO_TYPES]).is("contact_id", null)
    .order("created_at", { ascending: false }).limit(Math.max(1, Math.min(input.limit ?? 50, 200)))
  if (error) return { videos: [], error: `ai_video_projects read refused: ${error.message ?? "unknown"}` }
  return {
    videos: ((data ?? []) as Array<StageableVideoRow & { title?: string | null; provider_metadata?: { composition_id?: unknown } | null }>).map((r) => {
      const st = videoStageOf(r)
      const s = stagingOf(r), madeFrom = r.provider_metadata?.composition_id
      // Who is on camera and which releases are named, and the layout it was made from (lane ZV) — the screen offers the release and the paid-ad package.
      return { id: r.id, title: r.title ?? null, videoType: r.video_type ?? null, stage: st.stage, blockers: st.blockers, channels: s?.channels ?? [], approverUserIds: s?.approver?.user_ids ?? [], approvalStatus: r.approval_status ?? null, onCamera: onCameraSubjectsOf(r), composition: typeof madeFrom === "string" ? madeFrom : null }
    }),
    error: null,
  }
}

// ── THE VIDEO STUDIO (wave 159 round QZ, lane QV — gate QZ26) ─────────────────────────────────────────────────────────────────
//
// OWNER (verbatim): "the level of advancement that you did with the design studio needs to be done for the whole app including
// the video and marketing studio." · "most videos will be done using ai with stock faces and voices or twin avatar." ·
// the street-interview format "is not necessary and is just something that we can offer as another option."
//
// The I/O half of the Video Studio (the PURE half is lib/video/media-variant-contract.ts planVideoStudio; the screen is
// app/dashboard/marketing/video-staging). No second studio, renderer or queue: the master is the video the Video Director
// staged (provider_metadata.composition_id + input_props — lib/video/video-director.ts commissionVideo), the person's cut is
// saved ON that row (provider_metadata.studio, under a revision, the same compare-and-set the Design Studio save uses —
// lib/design-studio/design-store.ts), and the four frames are queued on the ONE render queue (remotion_composition_renders via
// lib/remotion/registry.ts recordRenderQueued, entity_type `video_project_placement` — a distinct type, so the render route's
// post-render pass never overwrites the master's video_url with a frame) and read back through the ONE rendition reader
// (lib/video/playable-video.ts readVideoRendition: the stored file probed, the player link sealed, the thumbnail file found).
//
// WHO PRESENTS (AI-first): the agent's digital TWIN when their face and voice are on file AND their recorded grant covers
// marketing reels on social posts to the public (lib/did/speech-route.ts checkTwinGrant — THE grant check, asked at use time);
// otherwise an AI STOCK presenter — a licensed public presenter face and a licensed stock voice
// (lib/video/assistant-options.ts), disclosed as an AI presenter on every frame's page and in its render props, never spoken
// AS the agent — and only on broadcast marketing: a video addressed to a contact, or a personal kind, is the agent or their
// twin (lib/video/video-identity.ts contact-facing rule stands). A STREET INTERVIEW is optional and never the
// default: no street-interview service is connected; the footage is the agent's, and every person on camera needs a recorded
// release (verifyOnCameraReleases above, fail closed while owner packet m1470 is unapplied).

const STUDIO_COLUMNS = "id, brokerage_id, agent_id, contact_id, learning_module_id, title, video_type, audience_type, usage_intent, script_content, approval_status, status, is_published, provider_metadata, video_metadata"
/** The render queue's entity type for a studio frame — never `video_project` (that one rewrites the master on completion). */
export const STUDIO_PLACEMENT_ENTITY_TYPE = "video_project_placement" as const
/** The grant reach a studio video asks for: a marketing reel, posted socially, to the public, from a script a person reviewed.
 *  Wave 159 Dec 23 round B (lane MD2): DEFINED in lib/remotion/composition-geometry.ts STUDIO_PRESENTER_GRANT_REACH, so the render
 *  door (lib/video/reel-voiceover.ts stagedLikenessRefusal) re-asks the presenter under this same reach at render time. */
const STUDIO_GRANT_REACH = STUDIO_PRESENTER_GRANT_REACH

type StudioPresenterT = import("./media-variant-contract").StudioPresenter
type StudioModeT = import("./media-variant-contract").StudioPresenterMode
type StudioGrantRequest = { tenantId: string | null; speakerUserId?: string | null; voiceId?: string | null; likenessId?: string | null; use: "marketing_reels"; channel: "social_post"; recipientClass: "public"; scriptClass: "reviewed_by_person"; phase: "render"; now?: Date }
type StudioGrantDecision =
  | { allowed: true; voice: { kind: "none" | "stock" | "clone"; voiceId: string | null }; likeness: { likenessId: string | null; evidence: string }; presentation: { mayPresentAsAgent: boolean; disclosure: string } }
  | { allowed: false; tenantMessage: string }

export interface VideoStudioDeps {
  now?: Date
  /** The agent's twin face + voice on file (lib/video/presenter-media.ts resolveAgentPresenterMedia — server-only, hence a seam). */
  presenterMedia?: (a: { agentUserId: string; brokerageId: string }, svc: Db) => Promise<{ actorId: string | null; voiceId: string | null }>
  /** THE grant check (lib/did/speech-route.ts checkTwinGrant). */
  grant?: (svc: Db, req: StudioGrantRequest) => Promise<StudioGrantDecision>
  /** The ONE render-queue writer (lib/remotion/registry.ts recordRenderQueued). */
  queue?: (row: { brokerageId: string; compositionId: string; agentUserId: string | null; entityId: string; inputProps: Record<string, unknown> }) => Promise<{ ok: boolean; renderId?: string; error?: string }>
  /** The fair-housing screen (lib/video/script-compliance.ts detectFairHousingRedFlags) a person's words pass before they are saved. */
  screen?: (text: string) => string[]
  /** readVideoRendition's own seams (the stored-file probe, the link sealer, the site origin) — passed through, never replaced. */
  fetchImpl?: (url: string, init?: { headers?: Record<string, string> }) => Promise<Response>
  sealer?: import("@/lib/storage/signed-doc-url").ShareGrantSealer
  origin?: string
}

export type StudioRenderState = "not_requested" | "queued" | "rendering" | "ready" | "unplayable" | "failed"
export interface StudioRenderView {
  placement: string
  state: StudioRenderState
  renderId: string | null
  /** The studio revision this frame was rendered from — a frame from an older cut is labeled so. */
  revision: number | null
  current: boolean
  playUrl: string | null
  thumbnailUrl: string | null
  /** What the stored file measured (the probe), never what was asked for. */
  measured: { width: number | null; height: number | null; seconds: number | null } | null
  reason: string | null
}

export type OpenVideoStudioResult =
  | {
      ok: true
      video: { id: string; title: string; videoType: string | null; approvalStatus: string | null; locked: boolean }
      cut: import("./media-variant-contract").VideoStudioCut | null
      revision: number
      presenter: StudioPresenterT
      presenterOptions: StudioPresenterT[]
      plan: import("./media-variant-contract").VideoStudioPlan
      renders: StudioRenderView[]
      notes: string[]
    }
  | { ok: false; error: string }

function isStockFace(id: string, avatars: ReadonlyArray<{ avatarId: string }>): boolean {
  return /^public_/.test(id) || avatars.some((a) => a.avatarId === id)
}

async function defaultStudioGrant(svc: Db, req: StudioGrantRequest): Promise<StudioGrantDecision> {
  const { checkTwinGrant } = await import("@/lib/did/speech-route")
  const d = await checkTwinGrant(svc as never, req)
  return d.allowed
    ? { allowed: true, voice: d.voice, likeness: d.likeness, presentation: { mayPresentAsAgent: d.presentation.mayPresentAsAgent, disclosure: d.presentation.disclosure } }
    : { allowed: false, tenantMessage: d.tenantMessage }
}

/** Every presenter this video may have, each with why it is or is not ready, and the one the cut (or the AI-first default) picks. */
async function resolveStudioPresenters(svc: Db, a: { brokerageId: string; row: Record<string, any>; cut: import("./media-variant-contract").VideoStudioCut | null }, deps: VideoStudioDeps): Promise<{ options: StudioPresenterT[]; chosen: StudioPresenterT }> {
  const mvc = await import("./media-variant-contract")
  const { ASSISTANT_EXPRESSIVE_AVATARS, ASSISTANT_VOICE_OPTIONS } = await import("./assistant-options")
  const grant = deps.grant ?? defaultStudioGrant
  const now = deps.now
  const base = (mode: StudioModeT, over: Partial<StudioPresenterT>): StudioPresenterT => ({ mode, ready: false, label: mvc.STUDIO_PRESENTER_LABEL[mode], disclosure: "", reason: "", faceId: null, voiceId: null, ...over })

  // THE TWIN — the agent's own face and voice, under their recorded grant (agents.id → agents.user_id; the ids are disjoint).
  let twin: StudioPresenterT
  let agentUserId: string | null = null
  const ag = a.row.agent_id ? await svc.from("agents").select("user_id").eq("id", a.row.agent_id).eq("brokerage_id", a.brokerageId).maybeSingle() : { data: null, error: null }
  if (ag.error) twin = base("twin", { reason: "the video's agent could not be read — try again" })
  else {
    agentUserId = (ag.data as { user_id?: string | null } | null)?.user_id ?? null
    if (!agentUserId) twin = base("twin", { reason: "this video has no agent on file to present it" })
    else {
      const media = deps.presenterMedia
        ? await deps.presenterMedia({ agentUserId, brokerageId: a.brokerageId }, svc).catch(() => ({ actorId: null, voiceId: null }))
        : await (await import("./presenter-media")).resolveAgentPresenterMedia({ agentUserId, brokerageId: a.brokerageId }, svc as never)
      // A refused read is not "no twin on file" (lane MD2d, P2-5): the twin stays off, and says it could not be checked.
      const unreadable = "unreadable" in media && typeof media.unreadable === "string" && media.unreadable ? media.unreadable : null
      if (unreadable) twin = base("twin", { reason: `your twin could not be checked right now (${unreadable.slice(0, 120)}), so it stays off until it can be`, faceId: null, voiceId: null })
      else if (!media.actorId || !media.voiceId) twin = base("twin", { reason: "no digital twin is on file — record your face and voice in Settings → Twin Studio", faceId: media.actorId, voiceId: media.voiceId })
      else {
        const g = await grant(svc, { tenantId: a.brokerageId, speakerUserId: agentUserId, voiceId: media.voiceId, likenessId: media.actorId, ...STUDIO_GRANT_REACH, phase: "render", now })
        if (!g.allowed) twin = base("twin", { reason: g.tenantMessage, faceId: media.actorId, voiceId: media.voiceId })
        else if (g.voice.kind !== "clone" || !g.presentation.mayPresentAsAgent) twin = base("twin", { reason: "your twin's grant does not let it appear as you in public marketing — add that in Settings → Twin Studio", faceId: media.actorId, voiceId: media.voiceId })
        else twin = base("twin", { ready: true, disclosure: g.presentation.disclosure, reason: `your recorded grant covers marketing reels shown to the public (${g.likeness.evidence})`, faceId: media.actorId, voiceId: media.voiceId })
      }
    }
  }

  // THE AI STOCK PRESENTER — broadcast marketing only; a licensed public face and a licensed stock voice; never the agent.
  const broadcast = (PUBLIC_MARKETING_VIDEO_TYPES as readonly string[]).includes(String(a.row.video_type ?? "")) && !a.row.contact_id && !a.row.learning_module_id
  const pickFace = a.cut?.presenter.mode === "ai_stock" && a.cut.presenter.faceId ? a.cut.presenter.faceId : ASSISTANT_EXPRESSIVE_AVATARS[0]?.avatarId ?? null
  const pickVoice = a.cut?.presenter.mode === "ai_stock" && a.cut.presenter.voiceId ? a.cut.presenter.voiceId : ASSISTANT_VOICE_OPTIONS[0]?.voiceId ?? null
  const faceName = ASSISTANT_EXPRESSIVE_AVATARS.find((x) => x.avatarId === pickFace)?.label ?? "a stock presenter"
  const voiceName = ASSISTANT_VOICE_OPTIONS.find((x) => x.voiceId === pickVoice)?.label ?? null
  let stock: StudioPresenterT
  if (!broadcast) stock = base("ai_stock", { reason: "a personal video, or one addressed to a contact, is presented by the agent or their twin — never a stock face", faceId: pickFace, voiceId: pickVoice })
  else if (!pickFace || !isStockFace(pickFace, ASSISTANT_EXPRESSIVE_AVATARS)) stock = base("ai_stock", { reason: "that face is not in the licensed stock presenter catalog", faceId: pickFace, voiceId: pickVoice })
  else if (!pickVoice || !voiceName) stock = base("ai_stock", { reason: "that voice is not in the licensed stock voice catalog", faceId: pickFace, voiceId: pickVoice })
  else {
    // No speaker is named: a stock presenter never speaks AS the agent (checkTwinGrant presents it as an AI, stockPresentation).
    const g = await grant(svc, { tenantId: a.brokerageId, speakerUserId: null, voiceId: pickVoice, likenessId: pickFace, ...STUDIO_GRANT_REACH, phase: "render", now })
    if (!g.allowed) stock = base("ai_stock", { reason: g.tenantMessage, faceId: pickFace, voiceId: pickVoice })
    else if (g.voice.kind === "clone" || g.presentation.mayPresentAsAgent) stock = base("ai_stock", { reason: "that voice is someone's clone, not a stock voice", faceId: pickFace, voiceId: pickVoice })
    else stock = base("ai_stock", { ready: true, label: `${mvc.STUDIO_PRESENTER_LABEL.ai_stock} (${faceName}, voice ${voiceName})`, disclosure: mvc.STUDIO_AI_PRESENTER_DISCLOSURE, reason: "a licensed stock presenter, disclosed as AI", faceId: pickFace, voiceId: pickVoice })
  }

  // THE STREET INTERVIEW — optional, never the default; the people on camera hold recorded releases.
  const sub = onCameraSubjectsOf(a.row)
  let street: StudioPresenterT
  if (sub.subjects.length === 0) street = base("street_talk", { reason: "optional — no street-interview service is connected; film the interviews yourself and record each person's release on this video first" })
  else {
    const v = await verifyOnCameraReleases(svc, { brokerageId: a.brokerageId, subjects: sub.subjects, use: "organic", videoId: String(a.row.id) })
    street = v.ok
      ? base("street_talk", { ready: true, disclosure: mvc.STUDIO_STREET_TALK_DISCLOSURE, reason: `${v.checked} ${v.checked === 1 ? "person" : "people"} on camera, each with a release covering organic posts` })
      : base("street_talk", { reason: v.reasons.join("; ") })
  }

  const options = [stock, twin, street]
  // The presenter asked for: a saved cut first; else the one STAMPED at commission (video_metadata.presenter — lib/video/
  // video-director.ts, lane VT: a described video planned with an AI stock presenter must open in the Studio with that presenter,
  // not the twin); else the twin when it is ready, the stock presenter otherwise. An unknown stamped mode is ignored.
  const stamped = (a.row?.video_metadata as { presenter?: { mode?: unknown } } | null | undefined)?.presenter?.mode
  const asked = a.cut?.presenter.mode ?? (options.some((o) => o.mode === stamped) ? (stamped as string) : null)
  const chosen = asked ? options.find((o) => o.mode === asked)! : twin.ready ? twin : stock
  return { options, chosen }
}

/** Read the four studio frames of a video from the ONE render queue, newest per frame, each judged by the ONE rendition reader. */
async function readStudioRenders(svc: Db, a: { brokerageId: string; videoId: string; revision: number }, deps: VideoStudioDeps): Promise<{ renders: StudioRenderView[]; error: string | null }> {
  const { AD_PLACEMENT_IDS } = await import("@/lib/remotion/composition-geometry")
  const empty = (placement: string): StudioRenderView => ({ placement, state: "not_requested", renderId: null, revision: null, current: false, playUrl: null, thumbnailUrl: null, measured: null, reason: null })
  const { data, error } = await svc.from("remotion_composition_renders").select("id, render_status, input_props, created_at")
    .eq("brokerage_id", a.brokerageId).eq("entity_type", STUDIO_PLACEMENT_ENTITY_TYPE).eq("entity_id", a.videoId)
    .order("created_at", { ascending: false }).limit(40)
  if (error) return { renders: AD_PLACEMENT_IDS.map(empty), error: `the rendered frames could not be read (${error.message ?? "unknown"})` }
  const rows = (data ?? []) as Array<{ id: string; render_status: string | null; input_props: Record<string, unknown> | null }>
  const { readVideoRendition } = await import("./playable-video")
  const out: StudioRenderView[] = []
  for (const placement of AD_PLACEMENT_IDS) {
    const r = rows.find((x) => x.input_props?.placement === placement)
    if (!r) { out.push(empty(placement)); continue }
    const revision = Number(r.input_props?.studio_revision)
    const view: StudioRenderView = { ...empty(placement), renderId: r.id, revision: Number.isInteger(revision) ? revision : null, current: revision === a.revision }
    if (r.render_status === "queued" || r.render_status === "rendering") { out.push({ ...view, state: r.render_status }); continue }
    if (r.render_status !== "succeeded") { out.push({ ...view, state: "failed", reason: `the render ${r.render_status ?? "did not finish"}` }); continue }
    const rd = await readVideoRendition({ renderId: r.id }, { client: svc as never, fetchImpl: deps.fetchImpl, origin: deps.origin, now: deps.now, sealer: deps.sealer })
    out.push(rd.playable
      ? { ...view, state: "ready", playUrl: rd.playerUrl, thumbnailUrl: rd.thumbnailUrl, measured: { width: rd.width, height: rd.height, seconds: rd.durationSeconds }, reason: rd.playerUrl ? null : "the file plays, but no player link could be sealed" }
      : { ...view, state: "unplayable", reason: rd.reason })
  }
  return { renders: out, error: null }
}

/** Open ONE video in the studio: its master, the saved cut, who may present it, the plan and the four frames. Never throws. */
export async function openVideoStudio(svc: Db, input: { brokerageId: string; videoId: string }, deps: VideoStudioDeps = {}): Promise<OpenVideoStudioResult> {
  try {
    if (!input.brokerageId) return { ok: false, error: "not signed in" }
    const { data, error } = await svc.from("ai_video_projects").select(STUDIO_COLUMNS).eq("id", input.videoId).eq("brokerage_id", input.brokerageId).maybeSingle()
    if (error) return { ok: false, error: `the video could not be read (${error.message ?? "unknown"})` }
    if (!data) return { ok: false, error: "no such video in this brokerage" }
    const row = data as Record<string, any>
    const mvc = await import("./media-variant-contract")
    const pm = (row.provider_metadata ?? {}) as Record<string, unknown>
    const props = pm.input_props && typeof pm.input_props === "object" ? (pm.input_props as Record<string, unknown>) : null
    const cut = mvc.studioCutOf(pm)
    const { data: brk, error: bErr } = await svc.from("brokerages").select("name").eq("id", input.brokerageId).maybeSingle()
    if (bErr) return { ok: false, error: "the brokerage name could not be read, and every frame must carry it — try again" }
    const brand = { brokerageName: (brk as { name?: string | null } | null)?.name ?? null, licenseLine: ((props?.brand ?? {}) as { licenseLine?: string | null }).licenseLine ?? null, showEhoMark: true }
    const { options, chosen } = await resolveStudioPresenters(svc, { brokerageId: input.brokerageId, row, cut }, deps)
    const plan = mvc.planVideoStudio({ compositionId: typeof pm.composition_id === "string" ? pm.composition_id : null, inputProps: props, script: row.script_content ?? null, title: row.title ?? null, brand, cut, presenter: chosen })
    const revision = cut?.revision ?? 0
    const r = await readStudioRenders(svc, { brokerageId: input.brokerageId, videoId: row.id, revision }, deps)
    const notes = [...(r.error ? [r.error] : [])]
    const locked = row.approval_status === "approved" || row.approval_status === "published" || row.is_published === true
    if (locked) notes.push("this video is approved — its cut is locked; new frames render from the approved cut")
    return {
      ok: true,
      video: { id: row.id, title: String(row.title ?? "").trim() || "Untitled video", videoType: row.video_type ?? null, approvalStatus: row.approval_status ?? null, locked },
      cut, revision, presenter: chosen, presenterOptions: options, plan, renders: r.renders, notes,
    }
  } catch (e) {
    return { ok: false, error: `the studio could not open this video (${e instanceof Error ? e.message : String(e)})` }
  }
}

/**
 * Save the person's cut ON the master, under a revision. The write matches only while the stored revision is still the one
 * the person started from — of two racing saves exactly one lands; the other writes nothing and is told so. The hook and every
 * corrected caption pass the fair-housing screen first (a flag refuses; the words are never saved). An approved video's cut is
 * locked. Counted (CLAUDE.md §3). Never throws.
 */
export async function saveVideoStudioCut(svc: Db, input: { brokerageId: string; videoId: string; userId: string; expectedRevision: number; cut: unknown }, deps: VideoStudioDeps = {}): Promise<{ ok: true; revision: number } | { ok: false; error: string; conflict?: boolean }> {
  try {
    if (!input.brokerageId || !input.userId) return { ok: false, error: "not signed in" }
    const mvc = await import("./media-variant-contract")
    const v = mvc.validateStudioCut(input.cut)
    if (!v.ok) return { ok: false, error: v.error }
    const words = [v.cut.hook ?? "", ...Object.values(v.cut.captionEdits ?? {})].filter(Boolean).join("\n")
    if (words) {
      const flags = deps.screen ? deps.screen(words) : (await import("./script-compliance")).detectFairHousingRedFlags(words, "seller")
      if (flags.length) return { ok: false, error: `Not saved — the words failed the fair-housing check: ${flags.join("; ")}` }
    }
    // THE WHOLE RECORD IS COMPARED, NOT ONLY THE CUT (wave 159 round QZ, fix lane FP1 — independent review B). provider_metadata is
    // one jsonb the render pipeline writes too (job ids, render status). The revision filter caught a second SAVE, but a render
    // write that landed between this read and this write was replaced by the object read before it. The write now also holds
    // ai_video_projects.updated_at to the version it read (stamped with lib/settings/brokerage-settings-merge.ts nextVersion):
    // matched nothing → re-read; the cut's revision moved → the same conflict as before (nothing overwritten); only another key
    // moved → merge the cut onto the CURRENT record and try again, a bounded number of times.
    const { nextVersion } = await import("@/lib/settings/brokerage-settings-merge")
    const expected = Number(input.expectedRevision)
    for (let attempt = 0; attempt < 3; attempt++) {
      const { data, error } = await svc.from("ai_video_projects").select("id, approval_status, is_published, provider_metadata, updated_at").eq("id", input.videoId).eq("brokerage_id", input.brokerageId).maybeSingle()
      if (error) return { ok: false, error: `the video could not be read (${error.message ?? "unknown"})` }
      if (!data) return { ok: false, error: "no such video in this brokerage" }
      const row = data as Record<string, any>
      if (row.approval_status === "approved" || row.approval_status === "published" || row.is_published === true) return { ok: false, error: "this video is approved — its cut is locked. Ask the approver to reopen it before changing it." }
      const pm = (row.provider_metadata && typeof row.provider_metadata === "object" ? row.provider_metadata : {}) as Record<string, unknown>
      if (typeof pm.composition_id !== "string") return { ok: false, error: "this video was not made from a studio layout, so it has no cut to save" }
      const stored = mvc.studioCutOf(pm)?.revision ?? 0
      if (!Number.isInteger(expected) || expected !== stored) return { ok: false, conflict: true, error: `This cut changed elsewhere (now revision ${stored}, you started from ${Number.isFinite(expected) ? expected : "an unknown revision"}). Nothing was overwritten — reload it.` }
      const revision = stored + 1
      const now = deps.now ?? new Date()
      const studio = { ...v.cut, revision, savedAt: now.toISOString(), savedBy: input.userId }
      const version = typeof row.updated_at === "string" ? row.updated_at : null
      let q = svc.from("ai_video_projects").update({ provider_metadata: { ...pm, studio }, updated_at: nextVersion(version, new Date()) })
        .eq("id", input.videoId).eq("brokerage_id", input.brokerageId)
        .filter("provider_metadata->studio->>revision", stored === 0 ? "is" : "eq", stored === 0 ? null : String(stored))
      q = version === null ? q.is("updated_at", null) : q.eq("updated_at", version)
      const { data: upd, error: updErr } = await q.select("id")
      if (updErr) return { ok: false, error: `the cut was not saved (${updErr.message ?? "unknown"})` }
      if (Array.isArray(upd) && upd.length === 1) return { ok: true, revision }
    }
    return { ok: false, conflict: true, error: "This video kept changing while the cut was being saved. Nothing was overwritten — reload it." }
  } catch (e) {
    return { ok: false, error: `the cut could not be saved (${e instanceof Error ? e.message : String(e)})` }
  }
}

/**
 * Queue the four frames (9:16, 4:5, 1:1, 16:9) of the SAVED cut on the ONE render queue. Refused, in words, when the plan
 * refuses, the presenter is not ready (re-checked now — a grant is asked at use time, never "it was allowed when saved"), or a
 * person on camera has no release covering organic posts. Idempotent per frame and revision. Nothing is posted and no ad runs:
 * a frame is a file the person reviews. Never throws.
 */
export async function requestStudioFormatRenders(svc: Db, input: { brokerageId: string; videoId: string; userId: string }, deps: VideoStudioDeps = {}): Promise<{ ok: true; queued: string[]; already: string[]; revision: number } | { ok: false; error: string; reasons: string[] }> {
  try {
    const open = await openVideoStudio(svc, { brokerageId: input.brokerageId, videoId: input.videoId }, deps)
    if (!open.ok) return { ok: false, error: open.error, reasons: [open.error] }
    if (!open.cut) return { ok: false, error: "save the cut first — the frames render from a saved cut", reasons: ["no saved cut"] }
    if (!open.plan.ok) return { ok: false, error: "the frames cannot be rendered yet", reasons: open.plan.refused }
    const { data: vrow, error: vErr } = await svc.from("ai_video_projects").select("id, agent_id, video_type, video_metadata").eq("id", input.videoId).eq("brokerage_id", input.brokerageId).maybeSingle()
    if (vErr || !vrow) return { ok: false, error: "the video could not be read again — try again", reasons: [vErr?.message ?? "no row"] }
    const sub = onCameraSubjectsOf(vrow as Record<string, any>)
    if (sub.required || sub.subjects.length > 0) {
      const v = await verifyOnCameraReleases(svc, { brokerageId: input.brokerageId, subjects: sub.subjects, use: "organic", videoId: input.videoId })
      if (!v.ok) return { ok: false, error: "a person on camera has no release that covers this", reasons: v.reasons }
    }
    const agentId = (vrow as { agent_id?: string | null }).agent_id ?? null
    const who = agentId ? await svc.from("agents").select("user_id").eq("id", agentId).eq("brokerage_id", input.brokerageId).maybeSingle() : { data: null, error: null }
    if (who.error) return { ok: false, error: "the video's agent could not be read — try again", reasons: [who.error.message ?? "unknown"] }
    const agentUserId = (who.data as { user_id?: string | null } | null)?.user_id ?? null
    const queue = deps.queue ?? (async (row) => {
      const { recordRenderQueued } = await import("@/lib/remotion/registry")
      return recordRenderQueued({ brokerageId: row.brokerageId, compositionId: row.compositionId, agentUserId: row.agentUserId, entityType: STUDIO_PLACEMENT_ENTITY_TYPE, entityId: row.entityId, inputProps: row.inputProps, scopeType: "agent", scopeId: row.agentUserId, requestedVia: "manual", usedDidAvatar: open.presenter.mode !== "street_talk", usedVoiceover: true })
    })
    const queued: string[] = [], already: string[] = []
    for (const f of open.plan.formats) {
      const have = open.renders.find((r) => r.placement === f.placement)
      if (have && have.current && have.state !== "failed" && have.state !== "unplayable" && have.state !== "not_requested") { already.push(f.placement); continue }
      const props = {
        ...f.inputProps, studio_revision: open.revision,
        presenter: { mode: open.presenter.mode, faceId: open.presenter.faceId, voiceId: open.presenter.voiceId, disclosure: open.presenter.disclosure },
      }
      const q = await queue({ brokerageId: input.brokerageId, compositionId: open.plan.compositionId!, agentUserId, entityId: input.videoId, inputProps: props })
      if (!q.ok || !q.renderId) return { ok: false, error: `the ${f.ratio} frame could not be queued`, reasons: [q.error ?? "no render id returned", ...(queued.length ? [`queued before the refusal: ${queued.join(", ")}`] : [])] }
      queued.push(f.placement)
    }
    return { ok: true, queued, already, revision: open.revision }
  } catch (e) {
    return { ok: false, error: "the frames could not be queued", reasons: [e instanceof Error ? e.message : String(e)] }
  }
}
