// lib/marketing/content-catalog.ts
// ─────────────────────────────────────────────────────────────────────────────
// THE CONTENT AND CHANNEL COMMAND CENTER — ONE READ / INDEX over the canonical content records (wave 154, lane 154G2;
// directive G7, owner ruling R8). It is NOT a storage engine: it never writes, never copies media bytes and never
// mints a parallel record. Every row it returns names the REAL table and id it came from, and every action it offers
// names the EXISTING canonical writer (CATALOG_ACTION_WRITERS) that the session-gated door in
// lib/marketing/campaign-registry.ts (runContentCommandAction) calls. Survivors it reads and does not replace:
//   · lib/marketing/campaign-registry.ts  getCampaignRegistry (7 tables; this index is its superset — the registry's
//     `ContentSourceTable` union stays the set registerCampaignSource can link into marketing_assets)
//   · lib/kernel/egress-scope.ts          resolveEgressScopeForViewer + scopeFilter (who sees what: own / team / office / brokerage)
//   · lib/kernel/video-coordination.ts    the Asset Manager → Campaign Orchestrator hand-off a playable render needs
//   · lib/kernel/media-intelligence.ts    rightsVerdict (the one rights judge for marketing_assets)
//   · lib/auth/deal-work-ownership.ts     loadDealWorkAccess (a secured deal document appears only as a checked LINK)
//   · content_topic_uses / marketing_assets.source_table — the topic → artifact provenance that already exists
// FIELD RULE: a field with no source is null and the UI renders "unknown" — never a default, never 0.
// Pure helpers + DB-injected readers: the caller supplies the client (service client AFTER the session gate).

import type { SupabaseClient } from "@supabase/supabase-js"
import type { CampaignPurpose } from "@/lib/providers/dispatch"
import { resolveEgressScopeForViewer, describeScope, type EgressScope } from "@/lib/kernel/egress-scope"
import { BROKERAGE_FINANCE_ADMIN_USER_TYPES, AGENT_ACTION_APPROVER_USER_TYPES } from "@/lib/auth/resolve-user-role"
import {
  loadMarketingApproverFacts, decideMarketingApproval, marketingApprovalReopened, MARKETING_AUTHORITY_KEYS, MARKETING_APPROVAL_AUTHORITIES,
  decideContentPieceApproval, complianceDecisionPointer, decideVideoScriptApproval, approvalsPageListsPiece,
  type MarketingApproverFacts, type MarketingArtifactScope, type MarketingAuthority, type ContentPieceKind, type ContentPieceDecision, type VideoScriptDecision,
} from "@/lib/kernel/approval-authority"
import { documentOpenHref } from "@/lib/storage/signed-doc-url"
import { MANAGERS, PLATFORM_MANAGERS } from "@/lib/kernel/manager-registry"
import { CHANNEL_LABEL } from "@/app/components/layout/plain-label"
import { toCanonicalRole } from "@/lib/security/types"
import { AD_CREATIVE_PENDING_APPROVAL_STATUSES, isPendingState } from "@/lib/kernel/approval-pending"

type Db = SupabaseClient<any, any, any>
type Row = Record<string, any>

// ─── STATUS — honest and distinct; a ready draft is never "sent" ─────────────

export type CatalogStatus =
  | "unconfigured" | "blocked_by_rights" | "draft" | "awaiting_approval" | "ready" | "queued"
  | "accepted" | "delivered" | "posted" | "failed" | "rejected" | "cancelled" | "outcome_unknown"

const STATUS_LABEL: Record<CatalogStatus, string> = {
  unconfigured: "Not set up", blocked_by_rights: "Blocked by rights", draft: "Draft", awaiting_approval: "Awaiting approval",
  ready: "Ready (not sent)", queued: "Queued / in progress", accepted: "Accepted by provider (no delivery receipt)",
  delivered: "Delivered", posted: "Posted", failed: "Failed", rejected: "Rejected", cancelled: "Cancelled / retired",
  outcome_unknown: "Outcome unknown",
}

// ─── WAVE 159 (lane 159K2): THE DELIVERY LIFECYCLE a person reads — derived from the status above AND the receipts the
// record carries, never from a wish. draft → awaiting approval → approved → scheduled → in progress → sent → delivered, with
// failed / recovered / held / stopped / unknown beside the path. Two rules the guard (scripts/wave159-k2-guard.ts) holds:
//   · QUEUED IS NEVER DELIVERED — only `delivered` / `posted` (each of which the source mapping grants only on a receipt or a
//     provider count) reaches the delivered stage; `accepted` (handed over, no delivery receipt) is "sent", nothing more;
//   · RECOVERED needs a real failed attempt in the receipts AND a later success — a retry nobody recorded is not a recovery.
export const CATALOG_LIFECYCLE_STAGES = [
  "draft", "awaiting_approval", "ready", "scheduled", "in_progress", "sent", "delivered", "recovered", "failed", "held", "stopped", "unknown",
] as const
export type CatalogLifecycleStage = (typeof CATALOG_LIFECYCLE_STAGES)[number]
export const CATALOG_LIFECYCLE_LABEL: Record<CatalogLifecycleStage, string> = {
  draft: "Draft", awaiting_approval: "Awaiting approval", ready: "Approved, not scheduled", scheduled: "Scheduled", in_progress: "In progress",
  sent: "Sent, no delivery receipt yet", delivered: "Delivered", recovered: "Recovered after a failure", failed: "Failed",
  held: "Held, rights not cleared", stopped: "Stopped", unknown: "Outcome unknown",
}
export interface CatalogLifecycle { stage: CatalogLifecycleStage; label: string; evidence: string }

/** A receipt kind that records a FAILED attempt (the social publish log writes `publish_log:failed`). */
const FAILURE_RECEIPT = /(^|[:_ ])(fail(ed|ure)?|error|bounced?|refused|rejected)$/i
const RECEIPT_WORD: Record<string, string> = {
  platform_post: "the platform's post confirmation", provider_job: "a render job", print_order: "a print order", wordpress: "a WordPress post",
  sent: "a send record", dispatched: "a dispatch record", produced: "a production record", generated: "a generation record", published: "a publish record",
  message: "a sent message", "publish_log:published": "a publish attempt that went through", "publish_log:failed": "a publish attempt that failed",
  presented: "the record that it was presented at the appointment", delivered: "a delivery record", viewed: "a record that it was opened",
  review_left: "the review the person left", "alert_run:failed": "an alert run that failed",
}
const fmtDay = (iso: string | null): string | null => {
  if (!iso) return null
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })
}
/** PURE: one receipt in words a person reads (the provider's reference stays on the record, never in the sentence). */
function describeReceipt(r: { kind: string; ref: string | null; at: string | null }): string {
  const word = RECEIPT_WORD[r.kind] ?? humanizeKey(r.kind)
  const day = fmtDay(r.at)
  return `${word}${r.ref ? " (reference on file)" : ""}${day ? `, ${day}` : ""}`
}

/**
 * WAVE 159 (159K2 follow-up 2) — AN E-MAIL CAMPAIGN SAYS WHO SAID WHAT. Its sender records only the hand-over (the mail provider
 * ACCEPTED it); `delivered` is counted from the provider's OWN delivery events (lib/outcomes/provider-event-fanout.ts
 * rollUpEmailCampaignDelivery — the sender no longer writes it), and opens / clicks are the engagement rollup's measured rates
 * (lib/marketing/engagement-rollup.ts, over the messages sent). PURE.
 */
const pctWord = (v: number | undefined): string | null => (typeof v === "number" && Number.isFinite(v) ? `${Math.round(v * 10) / 10}%` : null)
function mailCampaignWords(stage: "handed_over" | "delivered", e: Record<string, number> | null | undefined, sentOn: string | null): { label: string; evidence: string } {
  const addressed = typeof e?.recipients === "number" && e.recipients > 0 ? e.recipients : null
  if (stage === "handed_over") {
    return { label: "Handed to the mail provider — delivery not confirmed yet",
      evidence: `Handed to the mail provider${sentOn ? ` on ${sentOn}` : ""}${addressed ? `, addressed to ${addressed} ${addressed === 1 ? "person" : "people"}` : ""}. Delivery is not confirmed yet: no delivery event from the mail provider has arrived.` }
  }
  const d = e?.delivered ?? 0
  const opened = pctWord(e?.open_rate), clicked = pctWord(e?.click_rate)
  return { label: "Delivered (provider confirmed)",
    evidence: `The mail provider's own delivery events confirm ${d}${addressed ? ` of ${addressed}` : ""} ${d === 1 && !addressed ? "message" : "messages"} delivered.${opened ? ` Opened by ${opened} of those sent${clicked ? `; clicked by ${clicked}` : ""}.` : " Opens are not recorded yet."}` }
}

/** PURE. The lifecycle stage of one catalog row, from its status, its receipts and its schedule against `nowIso`. */
function catalogLifecycle(row: { status: CatalogStatus; receipts: Array<{ kind: string; ref: string | null; at: string | null }>; scheduledAt: string | null; artifact?: string; engagement?: Record<string, number> | null; channels?: readonly string[] }, nowIso: string): CatalogLifecycle {
  const receipts = row.receipts ?? []
  const failures = receipts.filter((r) => FAILURE_RECEIPT.test(r.kind))
  const successes = receipts.filter((r) => !FAILURE_RECEIPT.test(r.kind))
  const said = (xs: typeof receipts) => xs.map(describeReceipt).join("; ")
  const L = (stage: CatalogLifecycleStage, evidence: string, label?: string): CatalogLifecycle => ({ stage, label: label ?? CATALOG_LIFECYCLE_LABEL[stage], evidence })
  const future = !!row.scheduledAt && !Number.isNaN(Date.parse(row.scheduledAt)) && Date.parse(row.scheduledAt) > Date.parse(nowIso)
  const due = fmtDay(row.scheduledAt)
  // A recovery needs a failed attempt AND a success dated after the LAST failure. An undated success cannot prove it came later,
  // and an undated failure leaves the order unknowable — either way no recovery is claimed.
  const dated = (x: { at: string | null }) => !!x.at && !Number.isNaN(Date.parse(x.at))
  const lastFailure = failures.length && failures.every(dated) ? Math.max(...failures.map((f) => Date.parse(f.at!))) : null
  const recoveredBy = lastFailure === null ? [] : successes.filter((x) => dated(x) && Date.parse(x.at!) > lastFailure)
  const mail = row.artifact === "email_campaign" && !failures.length
  const sentOn = fmtDay(successes.find((x) => x.kind === "sent")?.at ?? null)
  switch (row.status) {
    case "delivered":
    case "posted":
      if (failures.length && recoveredBy.length) return L("recovered", `First it failed: ${said(failures)}. Then it went through: ${said(recoveredBy)}.`)
      if (mail && row.status === "delivered") { const w = mailCampaignWords("delivered", row.engagement, sentOn); return L("delivered", w.evidence, w.label) }
      return L("delivered", `${successes.length ? `Proof: ${said(successes)}.` : "The provider's own count reports it delivered; no receipt reference is attached."}${failures.length ? ` A failed attempt is also on record (${said(failures)}).` : ""}`, row.status === "posted" ? "Published" : "Delivered")
    case "accepted":
      // a retry that was handed over is SENT, not recovered: recovered is a delivered-class stage and needs the delivery proof
      if (failures.length && recoveredBy.length) return L("sent", `First it failed: ${said(failures)}. Then it was sent again: ${said(recoveredBy)}. Delivery is not confirmed until a receipt arrives.`, "Sent again after a failure, no delivery receipt yet")
      if (mail) { const w = mailCampaignWords("handed_over", row.engagement, sentOn); return L("sent", w.evidence, w.label) }
      return L("sent", successes.length ? `Handed over: ${said(successes)}. Delivery is not confirmed until a receipt arrives.` : "Handed to the provider. Delivery is not confirmed until a receipt arrives.")
    case "queued":
      return future ? L("scheduled", `Scheduled for ${due}.`)
        : L("in_progress", due ? `Was due ${due} and has not been confirmed sent — rendering, sending or printing.` : "Rendering, sending or printing — nothing has been handed over yet.")
    case "ready":
      return future ? L("scheduled", `Approved and scheduled for ${due}.`) : L("ready", "Approved and ready. Nothing has been scheduled or sent.")
    case "draft": return L("draft", "Still being written or made.")
    case "unconfigured": return L("draft", "Needs setup before it can go anywhere (a presenter, an account or a destination).", "Draft, setup needed")
    case "awaiting_approval": return L("awaiting_approval", "Waiting for the person allowed to approve it.")
    case "blocked_by_rights": return L("held", "The rights check did not clear this piece, so it cannot be sent whatever its approval says.")
    case "failed": return L("failed", failures.length ? `It failed: ${said(failures)}.` : "The record reports a failure.")
    case "rejected": return L("stopped", "It was rejected and will not be sent.", "Rejected")
    case "cancelled": return L("stopped", "It was cancelled or retired.", "Cancelled")
    case "outcome_unknown":
      // Round QZ pass 2 (lane FQ2): a piece that rides NO delivery channel and carries no record of going anywhere (only a
      // production record, or none) was never sent — there is no send outcome to be unknown. The appointment slide deck read
      // "Outcome unknown" over its own "Channels: none yet" (reviewer S1). What IS unknown is its own status: the record does not
      // carry one the reader maps. It sits with the pieces that have not gone out, and says so; it is never called approved.
      if (Array.isArray(row.channels) && row.channels.length === 0 && !failures.length && successes.every((x) => MADE_ONLY_RECEIPT.has(x.kind)))
        return L("draft", `Its record does not say where it stands${successes.length ? ` (${said(successes)})` : ""}. It rides no delivery channel and nothing records it going anywhere, so it has not been sent and there is no send outcome to wait for.`, "Draft, status not recorded")
      return L("unknown", "No receipt proves what happened. It is being checked, not assumed delivered.")
  }
}
/** A receipt that records the piece being MADE, never it going anywhere (catalogLifecycle's not-sent reading). */
const MADE_ONLY_RECEIPT: ReadonlySet<string> = new Set(["produced", "generated", "provider_job"])
/** @proofSeam scripts/wave159-fq2-guard.ts drives catalogLifecycle on fixture rows; its production caller is readContentCatalog below. */
export const contentCatalogProofSeam = { catalogLifecycle }

/** PURE: a stored key (snake_case, a dotted action) as plain words — the fallback when no label exists. Never shows ids. */
function humanizeKey(key: string | null | undefined): string {
  const t = String(key ?? "").replace(/[._:]+/g, " ").replace(/\s+/g, " ").trim()
  if (!t || /^[0-9a-f]{8}-[0-9a-f]{4}/i.test(t)) return "unknown"
  return t.charAt(0).toUpperCase() + t.slice(1)
}
/** WAVE 159 (159K2, canary 5): the compliance officer's recorded writes (lib/auth/agent-work-oversight.ts) in words. */
const LEDGER_ACTION_WORDS: Readonly<Record<string, string>> = {
  "compliance.campaign.approve": "Compliance approval", "compliance.campaign.send": "Compliance send",
  // the social post's own approval door (app/actions/social-media-automation.ts approveSocialPost / rejectSocialPost)
  "social.post.approve": "Approved for publishing", "social.post.reject": "Rejected",
}
/** The English name of a manager key (MANAGERS / PLATFORM_MANAGERS — the one registry); null for no key. */
function managerLabelOf(key: string | null | undefined): string | null {
  if (!key) return null
  const m = (MANAGERS as Record<string, { label: string }>)[key] ?? (PLATFORM_MANAGERS as Record<string, { label: string }>)[key]
  return m?.label ?? humanizeKey(key)
}

export type CatalogFamily = "idea" | "text" | "email" | "social" | "web" | "print" | "video" | "audio" | "book" | "report" | "campaign" | "journey" | "qr" | "document"

// ─── ONE ARTIFACT VOCABULARY, ONE CHANNEL VOCABULARY (wave 155, lane 155D — owner R9: "video is an artifact not a
// channel"). An ARTIFACT is the thing made; a CHANNEL is how it reaches a person. One artifact may ride several channels
// (channelVariants keep the platform, e.g. instagram on the social channel). The guard holds every source's mapped output
// inside these lists and proves no row ever carries "video" (or any other artifact word) as a channel. An artifact with
// no producer is listed by the census as NOT PRODUCED and is never advertised.
export const CATALOG_ARTIFACTS = [
  "personal_avatar_video", "educational_video", "listing_video", "brand_video", "remotion_video", "video_clip", "newsletter_video", "persona_variant",
  "image", "property_card", "flyer", "brochure", "carousel", "guide", "checklist", "book", "blog", "podcast", "audio_clip", "newsletter", "email_campaign",
  "social_post", "qr_print_graphic", "direct_mail_piece", "landing_page", "home_value_page", "event_invitation", "market_report", "cma_report",
  "seller_report", "script", "topic", "idea", "text_draft", "reply_draft", "personal_message", "ad_creative", "listing_copy", "template",
  "campaign_bundle", "dispatch_receipt", "variant", "journey_touchpoint", "lead_magnet", "secured_document", "calculator",
  // WAVE 159 (159K2, G159-13 / OC-28): the slide deck an appointment is prepared with, the chapters sent ahead of it, the review ask
  // and the property-alert email — four artifacts the owner names that existed in the app but not in this one index.
  "slide_deck", "presentation_chapter", "review_ask", "property_alert_digest",
] as const
export type CatalogArtifact = (typeof CATALOG_ARTIFACTS)[number]

export const CATALOG_CHANNELS = ["email", "sms", "voice_call", "portal", "website", "social", "print_mail", "push", "in_app_task", "podcast_feed", "paid_ads"] as const
export type CatalogChannel = (typeof CATALOG_CHANNELS)[number]

/** WAVE 159 (159K2): the words a person reads for each artifact and channel — the vocabularies above stay the keys. */
export const CATALOG_ARTIFACT_LABEL: Record<CatalogArtifact, string> = {
  personal_avatar_video: "Personal avatar video", educational_video: "Educational video", listing_video: "Listing video", brand_video: "Brand video",
  remotion_video: "Designed video", video_clip: "Video clip", newsletter_video: "Newsletter video", persona_variant: "Audience video variant",
  image: "Image", property_card: "Property card", flyer: "Flyer", brochure: "Brochure", carousel: "Carousel", guide: "Guide", checklist: "Checklist",
  book: "Book", blog: "Blog article", podcast: "Podcast episode", audio_clip: "Audio clip", newsletter: "Newsletter", email_campaign: "Email campaign",
  social_post: "Social post", qr_print_graphic: "QR code for print", direct_mail_piece: "Mail piece", landing_page: "Landing page",
  home_value_page: "Home value page", event_invitation: "Event invitation", market_report: "Market report", cma_report: "CMA report",
  seller_report: "Seller report", script: "Script", topic: "Topic", idea: "Idea", text_draft: "Text draft", reply_draft: "Reply draft",
  personal_message: "Personal message", ad_creative: "Ad creative", listing_copy: "Listing description", template: "Template",
  campaign_bundle: "Campaign bundle", dispatch_receipt: "Send record", variant: "Repurposed variant", journey_touchpoint: "Client journey touch",
  lead_magnet: "Lead magnet", secured_document: "Secured document", calculator: "Calculator",
  slide_deck: "Slide deck", presentation_chapter: "Presentation chapter", review_ask: "Review request message", property_alert_digest: "Property alert email",
}
// TOMBSTONE (wave 159, 159K2 — CLAUDE.md §6 one vocabulary): this file's own channel word map (literal, 11 entries) spelled two
// channels apart from the shell's ("Printed mail" vs "Direct mail", "Social media" vs "Social post"). MERGED onto the survivor
// app/components/layout/plain-label.ts:17 CHANNEL_LABEL (it now carries every catalog channel key, "Direct mail" and
// "Social media"); this map is DERIVED from it, so the catalog and the shell cannot spell a channel two ways again.
export const CATALOG_CHANNEL_LABEL: Readonly<Record<CatalogChannel, string>> = Object.freeze(
  Object.fromEntries(CATALOG_CHANNELS.map((c) => [c, CHANNEL_LABEL[c] ?? humanizeKey(c)])) as Record<CatalogChannel, string>,
)
/** WAVE 159 (159K2): each campaign purpose (lib/providers/campaign-purpose.ts CAMPAIGN_PURPOSES) as a person reads it. */
const CAMPAIGN_PURPOSE_LABEL: Record<CampaignPurpose, string> = {
  lifetime_touchpoint: "Past-client touch after closing", review_request: "Review request", property_alert: "Property alert",
}
const SOCIAL_VARIANT_LABEL: Record<string, string> = {
  facebook: "Facebook", instagram: "Instagram", instagram_reels: "Instagram Reels", instagram_carousel: "Instagram carousel", linkedin: "LinkedIn",
  linkedin_post: "LinkedIn", tiktok: "TikTok", youtube: "YouTube", twitter: "X", x: "X", threads: "Threads", pinterest: "Pinterest",
  google_business: "Google Business Profile", google_business_post: "Google Business Profile", nextdoor: "Nextdoor",
}
/** PURE: the channels of a row in words, platforms named in brackets ("Social media (Facebook)"). */
function describeChannels(channels: CatalogChannel[], variants: string[]): string[] {
  return channels.map((c) => {
    const v = c === "social" ? [...new Set(variants.map((x) => SOCIAL_VARIANT_LABEL[x] ?? humanizeKey(x)))] : []
    return v.length ? `${CATALOG_CHANNEL_LABEL[c]} (${v.join(", ")})` : CATALOG_CHANNEL_LABEL[c]
  })
}

/** WAVE 159 (159K2, G159-13): the arbiter's choice as a person reads it — what is made, how it travels, when, who is accountable,
 *  what caused it, and what REAL trigger comes next. Every word is read from the decision's own ledger record (the next-action
 *  contract, next_action/v1, written by lib/ai-isa/followup-arbiter.ts nextActionLedgerDetail; or a no-lawful-channel halt). */
export interface CatalogArbiterChoice {
  verb: string
  made: string | null
  channels: string[]
  timing: string
  managerLabel: string | null
  because: string | null
  /** the follow-on in words — only a trigger the record names, or the record's own "nothing follows" reason */
  next: string
  /** false when the record names no follow-on and no reason: the UI shows that plainly instead of a promise */
  nextOnRecord: boolean
  /** a channel the decision could NOT use, with why (consent, opt-out, fatigue, quiet hours…) — across every channel judged */
  heldChannels: string[]
  decidedBy: string
  decidedAt: string | null
  /** "piece": the arbiter's row whose subject IS this piece (followup-arbiter.ts records one when the chosen action rides an
   *  existing artifact); "person": no such row, so this is the latest decision about the piece's person — the UI says which. */
  about: "piece" | "person"
}
const ARBITER_VERB: Record<string, string> = {
  send: "Send", create: "Make", draft: "Draft", regenerate: "Re-make", research: "Research first", notify_agent: "Tell the agent", schedule: "Schedule",
  wait: "Wait", decline: "Decline", request_approval: "Ask for approval", escalate: "Hand to a person", no_action: "Do nothing",
}
const ARBITER_FORMAT: Record<string, string> = {
  written_message: "Written message", avatar_video: "Personal avatar video", video_reel: "Video reel", live_call: "Live call", voicemail_audio: "Voicemail",
  printed_letter: "Printed letter", postcard: "Postcard", handwritten_card: "Handwritten card", social_post: "Social post", ad_creative: "Ad creative", task: "Task for a person",
}
const FOLLOW_ON_WORD: Record<string, string> = {
  recipient_replied: "the person replies", video_render_ready: "the video finishes rendering and is playable", timer_due: "the scheduled time arrives",
  delivery_failed: "a delivery fails (it is then recovered or handed to a person)", send_outcome_unknown: "the send's outcome is confirmed",
}
const TIMING_BASIS: Record<string, string> = { stated_preference: "at the time the person asked for", interaction_history: "when they usually answer", evidence_now: "now, inside the allowed sending hours" }
/** one arbiter channel key → the ONE channel vocabulary's words (a task for a person is not a delivery channel) */
const arbiterChannelWords = (keys: unknown): string[] => {
  const list = Array.isArray(keys) ? keys.map(String) : []
  const words = describeChannels(toDeliveryChannels(list).channels, [])
  return list.includes("human_task") ? [...words, "A task for a person"] : words
}
const plainWhy = (v: unknown): string => String(v ?? "").replace(/[_]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 160)
/** PURE. A decision ledger row → the arbiter's choice in words. */
function describeArbiterChoice(d: Row, about: "piece" | "person" = "person"): CatalogArbiterChoice {
  const det = (d.detail ?? {}) as Row
  const na = (det.next_action ?? null) as Row | null
  const halt = (det.halt ?? null) as Row | null
  const refusals = halt && halt.refusals && typeof halt.refusals === "object" ? Object.entries(halt.refusals as Record<string, unknown>) : []
  const heldFromHalt = refusals.map(([ch, why]) => `${arbiterChannelWords([ch])[0] ?? "A channel"}: ${(Array.isArray(why) ? why : [why]).map(plainWhy).filter(Boolean).join("; ") || "not lawful"}`)
  const gates = Array.isArray((na?.autonomy as Row | undefined)?.gates) ? ((na!.autonomy as Row).gates as Row[]) : []
  const heldFromGates = gates.filter((g) => g.ok === false && s(g.channel)).map((g) => `${arbiterChannelWords([g.channel])[0] ?? "A channel"}: ${plainWhy(g.why) || "refused"}`)
  const decidedAt = s(d.created_at)
  if (!na) {
    return { verb: "Stop this series", made: null, channels: [], timing: "now", managerLabel: managerLabelOf("ai_isa"), because: "No lawful channel is left for this person",
      next: "Nothing follows: no lawful channel is left, so a person decides", nextOnRecord: !!halt, heldChannels: [...new Set(heldFromHalt)], decidedBy: "A fixed rule", decidedAt, about }
  }
  const action = (na.action ?? {}) as Row
  const art = (action.artifact ?? null) as Row | null
  const when = (na.when ?? {}) as Row
  const why = (na.why_now ?? {}) as Row
  const nx = (na.next ?? {}) as Row
  const trig = s(nx.trigger)
  const next = nx.kind === "follow_on" && trig && FOLLOW_ON_WORD[trig] ? `Waits for: ${FOLLOW_ON_WORD[trig]}`
    : nx.kind === "no_follow_on" ? `Nothing follows${s(nx.reason) ? `: ${plainWhy(nx.reason)}` : ""}` : "No next step is on record"
  const earliest = fmtDay(s(when.earliest_at))
  const windowLabel = s((when.window as Row | null)?.label)
  return {
    verb: ARBITER_VERB[String(action.verb)] ?? humanizeKey(s(action.verb)),
    made: art ? ARBITER_FORMAT[String(art.format)] ?? humanizeKey(s(art.format)) : null,
    channels: arbiterChannelWords(action.channels),
    timing: [TIMING_BASIS[String(when.basis)] ?? null, windowLabel ? `in their ${windowLabel} window` : null, earliest ? `not before ${earliest}` : null].filter(Boolean).join(", ") || "not recorded",
    managerLabel: managerLabelOf(s(action.manager) ?? s((na.owner as Row | undefined)?.manager)),
    because: s(why.event_type) ? `${humanizeKey(why.event_type)}${fmtDay(s(why.event_at)) ? ` (${fmtDay(s(why.event_at))})` : ""}` : null,
    next, nextOnRecord: (nx.kind === "follow_on" && !!trig && !!FOLLOW_ON_WORD[trig]) || nx.kind === "no_follow_on",
    heldChannels: [...new Set([...heldFromGates, ...heldFromHalt])],
    decidedBy: (na.autonomy as Row | undefined)?.decided_by === "ai" ? "The AI arbiter, inside its closed menu" : "A fixed rule",
    decidedAt,
    about,
  }
}
/** The arbiter's row about THIS piece: its subject is the piece, it names the person it was decided for, and it carries the
 *  next_action/v1 record (lib/ai-isa/followup-arbiter.ts, "WHY THIS PIECE"). */
const isPieceDecision = (x: Row): boolean => {
  const det = (x.detail ?? null) as Row | null
  return !!det && !!det.decided_for && (det.next_action as Row | undefined)?.contract === "next_action/v1"
}

/** WAVE 159 (159K2 follow-up, G159-13): THE TOPIC LOOP's decisions read as the same choice block. The rows are the Campaign
 *  Orchestrator's own (lib/repurpose/refurbish-run.ts): the starter's opportunity (subject = the pool topic, detail.opportunity)
 *  and the creative step's outcome (subject = the post it filed, detail.creative). The three triggers the owner names ride it —
 *  a question several of the tenant's own customers asked (first_party_question), a measured search trend (google_trend) and a
 *  post of the tenant's own that MEASURED above its 28-day baseline (own_winner). Every "then" below names a trigger that has a
 *  real writer: a permitted approver approves (app/actions/social-media-automation.ts approveSocialPost); the publish cron sends it
 *  at its time (app/api/cron/publish-social-posts); the daily analytics sync measures it (lib/social/analytics-sync.ts) and the
 *  daily topic sweep turns a measured winner into ONE refreshed original (produceOwnContentWinnerTopics) — never a refresh of a
 *  refresh. A held step says why and promises nothing. */
const TOPIC_TRIGGER_WORDS: Readonly<Record<string, string>> = {
  first_party_question: "Several of your own customers asked the same question", google_trend: "A measured local search trend",
  public_chatter: "A public local conversation, reworded", competitor_watch: "A competitor on your watchlist",
  own_winner: "Your own post beat your 28-day baseline", own_underperformer: "Your own post fell below your 28-day baseline",
}
const TOPIC_LOOP_NEXT = {
  draft: "Waits for: one original draft in the sender's voice — it then waits for a person allowed to approve it",
  approval: "Waits for: a person allowed to approve it approves it — it then publishes at its scheduled time, and its measured result against your own 28-day baseline can start one refreshed original",
  approvalRefresh: "Waits for: a person allowed to approve it approves it — it then publishes at its scheduled time; its result is measured, and a refresh is never refreshed again",
  // once the platform's receipt is on record, the next step is the measurement (lib/social/analytics-sync.ts, the daily sync)
  measure: "Waits for: the daily analytics sync measures it against your own 28-day baseline — a measured winner starts one refreshed original",
  measureRefresh: "Waits for: the daily analytics sync measures it — a refresh is never refreshed again, so nothing more is made from it",
  // a refused publish is recovered by a person (app/actions/social-media-automation.ts retryFailedPost), never blindly re-sent
  recover: "Waits for: a person retries it — it then needs approval again, and the publish cron sends it at its time",
} as const
const isTopicLoopDecision = (x: Row): boolean => {
  const det = (x.detail ?? null) as Row | null
  if (!det || !String(x.action ?? "").startsWith("marketing.decision.")) return false
  return !!s((det.creative as Row | undefined)?.trigger) || !!s((det.opportunity as Row | undefined)?.trigger)
}
/** PURE. A topic-loop ledger row → the choice in words (the same shape the arbiter's rows read as). `pieceStatus` is the piece's
 *  status as READ NOW: once its platform receipt is on record the next step is the measurement; once its publish failed, the retry. */
function describeTopicLoopDecision(d: Row, about: "piece" | "person" = "piece", pieceStatus: CatalogStatus | null = null): CatalogArbiterChoice {
  const det = (d.detail ?? {}) as Row
  const c = (det.creative ?? null) as Row | null
  const o = (det.opportunity ?? null) as Row | null
  const trig = s(c?.trigger) ?? s(o?.trigger)
  const route = s(c?.route) ?? s(o?.route)
  const outcome = s(c?.outcome)
  const filed = !!c && outcome === "pending_approval"
  const opening = !c && !!o && route !== "research"
  const research = !c && route === "research"
  const next = filed && pieceStatus === "posted" ? (trig === "own_winner" ? TOPIC_LOOP_NEXT.measureRefresh : TOPIC_LOOP_NEXT.measure)
    : filed && pieceStatus === "failed" ? TOPIC_LOOP_NEXT.recover
    : filed ? (trig === "own_winner" ? TOPIC_LOOP_NEXT.approvalRefresh : TOPIC_LOOP_NEXT.approval)
    : opening ? TOPIC_LOOP_NEXT.draft
    : research ? "Nothing follows: its popularity is not measured yet, so nothing is made until it is researched"
    : `Nothing follows: this step was held (${plainWhy(outcome ?? "held").toLowerCase()}) — nothing was drafted or spent`
  return {
    verb: filed || opening ? "Make" : research ? "Research first" : "Do nothing",
    made: filed || opening ? ARBITER_FORMAT.social_post : null,
    channels: filed || opening ? describeChannels(["social"], []) : [],
    timing: filed && pieceStatus === "posted" ? "published — its platform receipt is on record" : filed && pieceStatus === "failed" ? "not published — the platform refused it" : filed ? "at its scheduled time, once a person approves it" : opening ? "after the draft is approved" : "not scheduled",
    managerLabel: managerLabelOf("campaign_orchestrator"),
    because: trig ? TOPIC_TRIGGER_WORDS[trig] ?? humanizeKey(trig) : null,
    next, nextOnRecord: true, heldChannels: [], decidedBy: "A fixed rule", decidedAt: s(d.created_at), about,
  }
}

/** WAVE 159 (159K2): how a person previews the piece — a video PLAYS, a PDF OPENS, or the row says plainly why not. The href is
 *  always the document door's (documentOpenHref) for a private object; a secured deal document never carries one. */
export interface CatalogMedia {
  kind: "video" | "audio" | "pdf" | "image" | "page" | null
  href: string | null
  poster: string | null
  state: "playable" | "opens" | "not_rendered" | "failed" | "secured" | "none"
  note: string
}
const VIDEO_ARTIFACTS: ReadonlySet<CatalogArtifact> = new Set(["personal_avatar_video", "educational_video", "listing_video", "brand_video", "remotion_video", "video_clip", "newsletter_video", "persona_variant"])
const isPdfUrl = (u: string | null | undefined) => !!u && /\.pdf(?:$|[?#])/i.test(u)
/** What a source row holds for its preview. The STORED values — every file and thumbnail reference below reaches a link
 *  only through documentOpenHref inside describeCatalogMedia. */
interface CatalogMediaInput {
  artifact: CatalogArtifact
  mime: string | null
  status: CatalogStatus
  secured: boolean
  fileUrl: string | null
  thumbnailUrl: string | null
  link: string | null
}
/** PURE. Decide the preview from what the source row really holds (a playable file, its type, the render's own state). */
function describeCatalogMedia(i: CatalogMediaInput): CatalogMedia {
  const file = i.fileUrl ? documentOpenHref(i.fileUrl) : null
  const poster = i.thumbnailUrl && !isPdfUrl(i.thumbnailUrl) ? documentOpenHref(i.thumbnailUrl) : null
  const pdf = i.mime === "application/pdf" || isPdfUrl(i.fileUrl)
  if (i.secured) return { kind: pdf ? "pdf" : null, href: null, poster: null, state: "secured", note: "Opens only in its secured workspace, after your access to the deal is checked." }
  if (VIDEO_ARTIFACTS.has(i.artifact) || (i.mime ?? "").startsWith("video/")) {
    if (file && !pdf) return { kind: "video", href: file, poster, state: "playable", note: "Plays here. The file opens through your workspace's secure link." }
    return i.status === "failed"
      ? { kind: "video", href: null, poster, state: "failed", note: "The render failed, so there is nothing to play. Re-render it from where it is edited." }
      : { kind: "video", href: null, poster, state: "not_rendered", note: "Not rendered yet — there is no playable file. It will play here once the render finishes." }
  }
  if (i.artifact === "podcast" || i.artifact === "audio_clip" || (i.mime ?? "").startsWith("audio/")) {
    return file ? { kind: "audio", href: file, poster: null, state: "playable", note: "Plays here." }
      : { kind: "audio", href: null, poster: null, state: i.status === "failed" ? "failed" : "not_rendered", note: i.status === "failed" ? "The audio failed to generate." : "No audio file yet." }
  }
  if (pdf) {
    return file ? { kind: "pdf", href: file, poster, state: "opens", note: "Opens the printable PDF in a new tab." }
      : { kind: "pdf", href: i.link, poster, state: "none", note: i.link ? "The printable file opens from where it was made." : "No printable file has been produced yet." }
  }
  if (poster || (file && /^image\//.test(i.mime ?? ""))) return { kind: "image", href: file ?? poster, poster: poster ?? file, state: "opens", note: "Opens the full image." }
  return { kind: i.link ? "page" : null, href: i.link, poster: null, state: "none", note: i.link ? "Opens where it is edited." : "There is nothing to preview for this item." }
}

/** Raw delivery words the sources store → the ONE channel. A word that names a THING (video, reel, idea, script, a
 *  bundle) is not a channel and maps to nothing. Social platforms keep their name as a variant of the social channel. */
const CHANNEL_WORD: Record<string, CatalogChannel | null> = {
  email: "email", email_1to1: "email", newsletter: "email", email_snippet: "email", both: "email",
  sms: "sms", text: "sms", mms: "sms",
  voice: "voice_call", call: "voice_call", phone: "voice_call", voice_drop: "voice_call", ai_call: "voice_call", voicemail: "voice_call",
  portal: "portal", in_app: "in_app_task", task: "in_app_task", assign_task: "in_app_task", push: "push",
  web: "website", website: "website", seo: "website", landing_page: "website", blog: "website",
  print: "print_mail", direct_mail: "print_mail", mail: "print_mail", qr: "print_mail",
  podcast: "podcast_feed", spotify: "podcast_feed", apple_podcasts: "podcast_feed",
  ad: "paid_ads", ads: "paid_ads", paid_ads: "paid_ads",
  social: "social",
  // artifact / format words — NOT channels (R9)
  video: null, video_email: null, reel: null, idea: null, multi_channel: null, script: null,
}
export const SOCIAL_PLATFORMS: ReadonlySet<string> = new Set(["facebook", "instagram", "instagram_reels", "linkedin", "linkedin_post", "tiktok", "youtube", "twitter", "x", "threads", "pinterest", "google_business", "google_business_post", "nextdoor", "instagram_carousel"])
/** PURE: raw words → { channels (the ONE vocabulary), variants (the platform words kept), dropped (not a channel) }. */
export function toDeliveryChannels(raw: Array<string | null | undefined>): { channels: CatalogChannel[]; variants: string[]; dropped: string[] } {
  const channels = new Set<CatalogChannel>(); const variants: string[] = []; const dropped: string[] = []
  for (const w0 of raw) {
    const w = String(w0 ?? "").trim().toLowerCase()
    if (!w) continue
    if (SOCIAL_PLATFORMS.has(w)) { channels.add("social"); variants.push(w); continue }
    const c = CHANNEL_WORD[w]
    if (c) channels.add(c); else dropped.push(w)
  }
  return { channels: [...channels], variants: [...new Set(variants)], dropped }
}

interface Mapped {
  /** WAVE 159 (159S): a Design Studio design (marketing_assets.metadata.design) — its saved revision; else absent */
  design?: { revision: number } | null
  title: string | null
  artifactType: string
  /** the ONE artifact vocabulary */
  artifact: CatalogArtifact
  /** RAW delivery words from the source; finalized through toDeliveryChannels */
  channels: string[]
  format?: string | null
  mime?: string | null
  language?: string | null
  contentTopicId?: string | null
  eventId?: string | null
  persona?: string | null
  leadId?: string | null
  version?: string | null
  expiresAt?: string | null
  status: CatalogStatus
  rawStatus: string | null
  preview?: string | null
  /** round QZ pass 7 (lane UC): words the piece is FOUND by but never shown — an A/B creative's own variation name, which the card
   *  no longer prints (an internal label) yet a person who named it may still search by. Read by the search below, nowhere else. */
  searchAlso?: string | null
  thumbnailUrl?: string | null
  scheduledAt?: string | null
  /** WAVE 158 (158I): the typed campaign purpose this record serves, when the source itself says (lifetime touchpoints do). */
  campaignPurpose?: CampaignPurpose | null
  /** WAVE 159 (159K2): the purpose in words when the record serves one that is NOT a campaign purpose (appointment preparation). */
  purposeNote?: string | null
  campaignId?: string | null
  contactId?: string | null
  listingId?: string | null
  transactionId?: string | null
  creatorUserId?: string | null
  creatorAgentId?: string | null
  teamId?: string | null
  visibility?: string | null
  audience?: string | null
  brandVoice?: string | null
  rights?: unknown
  origin?: { table: string; id: string } | null
  destinationUrls?: string[]
  receipts?: Array<{ kind: string; ref: string | null; at: string | null }>
  engagement?: Record<string, number> | null
  costUsd?: number | null
  qrCodeId?: string | null
  playableUrl?: string | null
  link?: string | null
  secured?: boolean
}

export interface CatalogSource {
  table: string
  family: CatalogFamily
  /** null ⇒ the row carries no owner column; `ownerless` / `parent` / `derived` decides who may see it. */
  owner: { column: string; kind: "agent" | "user" } | null
  ownerless?: "tenant_shared" | "admin_only"
  /** wave 155: the row's owner is its PARENT's owner (fk → parent.id; the parent's owner column decides scope). */
  parent?: { table: string; fk: string; ownerColumn: string; kind: "agent" | "user"
    /** round QZ pass 7 (lane UC): the row records no maker of its own, so its maker is the parent's `column` (a users.id) — unless
     *  the row's own `unlessSet` column is filled (it was generated, not written by that person). Read once per answer. */
    maker?: { column: string; unlessSet?: string } }
  /** wave 155: a DERIVED row (a variant of a master) is visible exactly when its master row is (master/derived lineage). */
  derived?: { idColumn: string; typeColumn: string; typeToTable: Record<string, string | null> }
  teamColumn?: string
  visibilityColumn?: string
  orderColumn: string
  campaignColumn?: string
  contactColumn?: string
  /** wave 155: an assigned TC sees the deal's marketing through this column */
  transactionColumn?: string
  /** wave 155: the artifacts this source can produce (the guard holds every mapped row inside it) */
  artifacts: readonly CatalogArtifact[]
  columns: string[]
  map: (r: Row) => Mapped
}

const s = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null)
const n = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null)
const clip = (v: unknown, max = 220): string | null => { const t = s(v); return t ? (t.length > max ? t.slice(0, max - 1) + "…" : t) : null }
/** Only MEASURED numbers become engagement; an empty object is null (unknown), never zeros. */
function metrics(pairs: Record<string, unknown>): Record<string, number> | null {
  const out: Record<string, number> = {}
  for (const [k, v] of Object.entries(pairs)) { const x = n(v); if (x !== null) out[k] = x }
  return Object.keys(out).length ? out : null
}
function jsonMetrics(v: unknown): Record<string, number> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? metrics(v as Record<string, unknown>) : null
}
const receipt = (kind: string, ref: unknown, at: unknown) => (s(ref) || s(at) ? [{ kind, ref: s(ref), at: s(at) }] : [])
function approval(a: unknown, fallback: CatalogStatus): CatalogStatus {
  if (a === "pending" || a === "pending_review") return "awaiting_approval"
  if (a === "rejected") return "rejected"
  if (a === "approved") return "ready"
  return fallback
}

const VIDEO_LISTING_TYPES = new Set(["just_listed", "listing_promo", "listing_tour", "coming_soon", "open_house_promo", "just_sold"])
const VIDEO_EDUCATION_TYPES = new Set(["education", "market_update", "presentation_chapter", "pre_appointment", "avatar_explainer"])
function videoArtifact(r: Row): CatalogArtifact {
  if (s(r.contact_id)) return "personal_avatar_video"
  if (VIDEO_LISTING_TYPES.has(String(r.video_type))) return "listing_video"
  if (VIDEO_EDUCATION_TYPES.has(String(r.video_type))) return "educational_video"
  return "brand_video"
}
/** WAVE 159 (159S): the Design Studio's record on a marketing_assets row (lib/design-studio/design-store.ts writes it). */
function designOf(r: Row): { revision: number } | null {
  const d = r.metadata && typeof r.metadata === "object" ? (r.metadata as Row).design : null
  return d && typeof d === "object" && (d as Row).doc ? { revision: Number((d as Row).revision ?? 0) } : null
}

function assetArtifact(r: Row): CatalogArtifact {
  switch (s(r.asset_type)) {
    case "image": case "graphic": return r.purpose === "listing_promo" ? "property_card" : "image"
    case "mailer": return "direct_mail_piece"
    case "qr": return "qr_print_graphic"
    case "video": return "brand_video"
    case "snippet": return "video_clip"
    case "script": return "script"
    case "template": return "template"
    case "social_post": return "social_post"
    case "newsletter": return "newsletter"
    case "blog": return "blog"
    case "podcast": return "podcast"
    case "ad_creative": return "ad_creative"
    default: return "image"
  }
}
/** marketing_assets.purpose is a GOAL, not a channel; only these goals imply a delivery path. */
const PURPOSE_CHANNEL: Record<string, string> = { ad: "paid_ads", social: "social", email_thumbnail: "email" }
const LEAD_MAGNET_ARTIFACT: Record<string, CatalogArtifact> = { book: "book", checklist: "checklist", guide: "guide", report: "market_report", video: "educational_video", valuation: "lead_magnet" }

// ─── THE SOURCES — every column is checked against scripts/schema-snapshot.ts by the guard ────────────────────
export const CONTENT_CATALOG_SOURCES: readonly CatalogSource[] = [
  { table: "content_topic_bank", family: "idea", owner: null, ownerless: "tenant_shared", orderColumn: "scraped_at", artifacts: ["topic"],
    columns: ["id", "topic_title", "value_angle", "status", "categories", "source_url", "scraped_at", "expires_at", "engagement_score", "performance_score", "raw_data"],
    map: (r) => ({ title: s(r.topic_title), artifactType: "topic", artifact: "topic", channels: [], rawStatus: s(r.status),
      status: r.status === "fresh" || r.status === "used" ? "ready" : r.status === "rejected" ? "rejected" : r.status === "stale" ? "cancelled" : "outcome_unknown",
      preview: clip(r.value_angle), destinationUrls: s(r.source_url) ? [r.source_url] : [], engagement: metrics({ engagement_score: r.engagement_score, performance_score: r.performance_score }),
      expiresAt: s(r.expires_at), contentTopicId: s(r.id),
      rights: r.raw_data && typeof r.raw_data === "object" ? (r.raw_data as Row).rights ?? null : null, link: "/dashboard/marketing/content-intel" }) },
  { table: "competitor_content", family: "idea", owner: null, ownerless: "tenant_shared", orderColumn: "observed_at", artifacts: ["idea"],
    columns: ["id", "platform", "content_type", "caption", "content_url", "observed_at", "is_high_performing", "engagement_rate", "detected_topics"],
    // IDEAS ONLY (R3/R4): the competitor's own wording is never the catalog title — the platform + type is.
    map: (r) => ({ title: `Competitor idea · ${s(r.platform) ?? "unknown platform"} ${s(r.content_type) ?? ""}`.trim(), artifactType: "refurbish_origin", artifact: "idea", channels: [],
      rawStatus: null, status: "ready", destinationUrls: s(r.content_url) ? [r.content_url] : [], engagement: metrics({ engagement_rate: r.engagement_rate }),
      rights: { basis: "idea_only_reworded" }, link: "/dashboard/marketing/competitors" }) },
  { table: "content_ideas", family: "idea", owner: { column: "created_by", kind: "user" }, orderColumn: "created_at", artifacts: ["idea"],
    columns: ["id", "created_by", "title", "description", "content_type", "status", "topic_id", "created_at"],
    map: (r) => ({ title: s(r.title), artifactType: `idea${s(r.content_type) ? `:${r.content_type}` : ""}`, artifact: "idea", channels: [], rawStatus: s(r.status),
      status: r.status === "idea" ? "draft" : r.status === "in_progress" ? "queued" : r.status === "published" ? "posted" : "outcome_unknown",
      preview: clip(r.description), creatorUserId: s(r.created_by), contentTopicId: s(r.topic_id), format: s(r.content_type), link: "/dashboard/marketing/studio?tab=lab" }) },
  { table: "ai_video_projects", family: "video", owner: { column: "agent_id", kind: "agent" }, orderColumn: "created_at", campaignColumn: "marketing_campaign_id", contactColumn: "contact_id",
    artifacts: ["personal_avatar_video", "listing_video", "educational_video", "brand_video"],
    columns: ["id", "agent_id", "title", "status", "approval_status", "video_type", "video_url", "thumbnail_url", "script_content", "contact_id", "listing_id", "marketing_campaign_id", "error_message", "is_published", "published_at", "audience_type", "brand_voice_context", "view_count", "provider_job_id", "locale", "format", "created_at"],
    map: (r) => {
      const playable = r.status === "completed" || r.status === "published" ? s(r.video_url) : null
      let status: CatalogStatus
      if (r.status === "failed") status = "failed"
      else if (r.status === "awaiting_presenter_setup") status = "unconfigured"
      else if (r.status === "queued" || r.status === "generating") status = "queued"
      else if (r.status === "draft" || r.status === "scripting" || r.status === "script_ready") status = "draft"
      else if (r.status === "published" || r.is_published === true || r.approval_status === "published") status = playable ? "posted" : "outcome_unknown"
      else if (r.status === "completed") status = !playable ? "outcome_unknown" : approval(r.approval_status, "ready")
      else status = "outcome_unknown"
      // R9: the video is the ARTIFACT; a personal one rides email (the 1:1 send), a general one rides social / web / email.
      return { title: s(r.title), artifactType: r.video_type === "avatar_explainer" ? "avatar_video" : `video${s(r.video_type) ? `:${r.video_type}` : ""}`, artifact: videoArtifact(r), channels: r.contact_id ? ["email"] : ["social", "email", "web"],
        status, rawStatus: [s(r.status), s(r.approval_status)].filter(Boolean).join(" / ") || null, preview: clip(r.script_content ?? r.error_message), thumbnailUrl: s(r.thumbnail_url),
        campaignId: s(r.marketing_campaign_id), contactId: s(r.contact_id), listingId: s(r.listing_id), creatorAgentId: s(r.agent_id), audience: s(r.audience_type),
        brandVoice: r.brand_voice_context ? (typeof r.brand_voice_context === "string" ? r.brand_voice_context : "recorded") : null, language: s(r.locale), format: s(r.format), mime: playable ? "video/mp4" : null,
        receipts: [...receipt("provider_job", r.provider_job_id, null), ...receipt("published", null, r.published_at)], engagement: metrics({ views: r.view_count }),
        playableUrl: playable, link: "/dashboard/marketing/video-staging" }
    } },
  { table: "remotion_composition_renders", family: "video", owner: { column: "agent_user_id", kind: "user" }, orderColumn: "created_at", artifacts: ["flyer", "carousel", "remotion_video"],
    columns: ["id", "agent_user_id", "composition_id", "render_status", "output_url", "thumbnail_url", "error_message", "is_published", "published_at", "entity_type", "entity_id", "created_at"],
    map: (r) => {
      // R6: a ListingFlyer composition IS a print flyer (a still), a carousel composition IS a social carousel — not "a render".
      const comp = s(r.composition_id) ?? ""
      const artifact: CatalogArtifact = /flyer/i.test(comp) ? "flyer" : /carousel/i.test(comp) ? "carousel" : "remotion_video"
      return { title: `${comp || "Remotion"} ${artifact === "flyer" ? "flyer" : artifact === "carousel" ? "carousel" : "render"}`, artifactType: "remotion_render", artifact,
        channels: artifact === "flyer" ? ["print", "web"] : ["social", "web"], rawStatus: s(r.render_status), format: comp || null, mime: artifact === "remotion_video" ? "video/mp4" : s(r.output_url) ? "image/png" : null,
        status: r.render_status === "failed" ? "failed" : r.render_status === "cancelled" ? "cancelled" : r.render_status === "succeeded" ? (s(r.output_url) ? (r.is_published ? "posted" : "ready") : "outcome_unknown") : r.render_status === "queued" || r.render_status === "rendering" ? "queued" : "outcome_unknown",
        thumbnailUrl: s(r.thumbnail_url), preview: clip(r.error_message), creatorUserId: s(r.agent_user_id), origin: s(r.entity_type) && s(r.entity_id) ? { table: r.entity_type, id: r.entity_id } : null,
        listingId: r.entity_type === "listing" || r.entity_type === "listings" ? s(r.entity_id) : null,
        playableUrl: r.render_status === "succeeded" ? s(r.output_url) : null, receipts: receipt("published", null, r.published_at) }
    } },
  { table: "video_snippets", family: "video", owner: { column: "created_by", kind: "user" }, orderColumn: "created_at", artifacts: ["video_clip"],
    columns: ["id", "created_by", "snippet_title", "approval_status", "platform_target", "thumbnail_url", "video_url", "caption_text", "video_project_id", "created_at"],
    map: (r) => ({ title: s(r.snippet_title), artifactType: "clip", artifact: "video_clip", channels: s(r.platform_target) ? [r.platform_target] : ["social"], rawStatus: s(r.approval_status),
      status: approval(r.approval_status, "draft"), thumbnailUrl: s(r.thumbnail_url), preview: clip(r.caption_text), creatorUserId: s(r.created_by), mime: s(r.video_url) ? "video/mp4" : null,
      origin: s(r.video_project_id) ? { table: "ai_video_projects", id: r.video_project_id } : null, playableUrl: s(r.video_url) }) },
  { table: "video_scripts_library", family: "text", owner: { column: "agent_id", kind: "agent" }, orderColumn: "created_at", contactColumn: "contact_id", artifacts: ["script"],
    // created_by (lane AA): the script's writer, which its door's one decision (decideVideoScriptApproval) judges beside its agent
    columns: ["id", "agent_id", "created_by", "title", "approval_status", "script_type", "script_content", "brand_voice_tone", "contact_id", "listing_id", "created_at"],
    // a script is an INPUT to a video / voice artifact — it rides no channel itself (at 9d9626b9 it listed "video" as one)
    map: (r) => ({ title: s(r.title), artifactType: `script${s(r.script_type) ? `:${r.script_type}` : ""}`, artifact: "script", channels: [], rawStatus: s(r.approval_status),
      status: approval(r.approval_status, "draft"), preview: clip(r.script_content), creatorAgentId: s(r.agent_id), brandVoice: s(r.brand_voice_tone), contactId: s(r.contact_id), listingId: s(r.listing_id) }) },
  { table: "social_posts", family: "social", owner: { column: "agent_id", kind: "agent" }, orderColumn: "created_at", campaignColumn: "marketing_campaign_id", artifacts: ["social_post"],
    columns: ["id", "agent_id", "user_id", "content", "platform", "post_type", "status", "approval_status", "scheduled_for", "published_at", "external_post_id", "engagement_data", "media_urls", "marketing_campaign_id", "listing_id", "error_message", "social_account_id", "created_at"],
    map: (r) => {
      let status: CatalogStatus
      if (r.status === "failed") status = "failed"
      else if (r.status === "cancelled") status = "cancelled"
      // POSTED needs the platform's receipt; a row marked published with no external id is an unproven claim.
      else if (r.status === "published") status = s(r.external_post_id) ? "posted" : "outcome_unknown"
      else if (r.status === "publishing") status = "queued"
      else if (r.status === "scheduled") status = r.approval_status === "approved" ? (s(r.social_account_id) ? "queued" : "unconfigured") : approval(r.approval_status, "awaiting_approval")
      else if (r.status === "draft") status = approval(r.approval_status, "draft")
      else status = "outcome_unknown"
      const media = Array.isArray(r.media_urls) ? (r.media_urls as unknown[]).filter((u): u is string => typeof u === "string") : []
      return { title: clip(r.content, 90), artifactType: `social_post${s(r.post_type) ? `:${r.post_type}` : ""}`, artifact: "social_post", channels: s(r.platform) ? [r.platform] : ["social"], status,
        rawStatus: [s(r.status), s(r.approval_status)].filter(Boolean).join(" / ") || null, preview: clip(r.content), thumbnailUrl: media[0] ?? null, scheduledAt: s(r.scheduled_for),
        campaignId: s(r.marketing_campaign_id), listingId: s(r.listing_id), creatorAgentId: s(r.agent_id), creatorUserId: s(r.user_id), format: s(r.post_type),
        receipts: receipt("platform_post", r.external_post_id, r.published_at), engagement: jsonMetrics(r.engagement_data), link: "/dashboard/social" }
    } },
  { table: "email_campaigns", family: "email", owner: { column: "created_by", kind: "user" }, orderColumn: "created_at", campaignColumn: "marketing_campaign_id", artifacts: ["email_campaign"],
    // updated_at is the row's VERSION (159K2, canary 5): a compliance officer's approve / send is a compare-and-set on it.
    // delivered_count is the mail provider's CONFIRMED count (159K2 follow-up 2 — written only from its delivery events by
    // lib/outcomes/provider-event-fanout.ts rollUpEmailCampaignDelivery); a send with none confirmed is handed over, not delivered.
    columns: ["id", "created_by", "campaign_name", "subject_line", "status", "approval_status", "send_date", "sent_at", "delivered_count", "recipient_count", "open_rate", "click_rate", "marketing_campaign_id", "created_at", "updated_at"],
    map: (r) => ({ title: s(r.campaign_name) ?? s(r.subject_line), artifactType: "email_campaign", artifact: "email_campaign", channels: ["email"], rawStatus: [s(r.status), s(r.approval_status)].filter(Boolean).join(" / ") || null, version: s(r.updated_at),
      status: r.status === "failed" ? "failed" : r.status === "cancelled" ? "cancelled" : r.status === "scheduled" || r.status === "sending" ? "queued" : r.status === "paused" ? "ready"
        : r.status === "sent" ? ((n(r.delivered_count) ?? 0) > 0 ? "delivered" : "accepted") : r.status === "draft" ? approval(r.approval_status, "draft") : "outcome_unknown",
      preview: clip(r.subject_line), scheduledAt: s(r.send_date), campaignId: s(r.marketing_campaign_id), creatorUserId: s(r.created_by), mime: "text/html",
      receipts: receipt("sent", null, r.sent_at), engagement: metrics({ delivered: r.delivered_count, recipients: r.recipient_count, open_rate: r.open_rate, click_rate: r.click_rate }) }) },
  { table: "newsletter_campaigns", family: "email", owner: { column: "created_by", kind: "user" }, orderColumn: "created_at", campaignColumn: "marketing_campaign_id", artifacts: ["newsletter"],
    columns: ["id", "created_by", "campaign_name", "subject_line", "status", "approval_status", "send_date", "open_rate", "click_rate", "marketing_campaign_id", "created_at"],
    map: (r) => ({ title: s(r.campaign_name) ?? s(r.subject_line), artifactType: "newsletter", artifact: "newsletter", channels: ["email"], rawStatus: [s(r.status), s(r.approval_status)].filter(Boolean).join(" / ") || null,
      status: r.status === "scheduled" || r.status === "sending" ? "queued" : r.status === "sent" ? "accepted" : r.status === "draft" || r.status === "deferred" ? approval(r.approval_status, "draft") : "outcome_unknown",
      preview: clip(r.subject_line), scheduledAt: s(r.send_date), campaignId: s(r.marketing_campaign_id), creatorUserId: s(r.created_by), mime: "text/html",
      engagement: metrics({ open_rate: r.open_rate, click_rate: r.click_rate }), link: "/dashboard/marketing/studio?tab=newsletters" }) },
  { table: "newsletter_video_renders", family: "video", owner: { column: "agent_id", kind: "agent" }, orderColumn: "created_at", artifacts: ["newsletter_video"],
    columns: ["id", "agent_id", "newsletter_campaign_id", "video_project_id", "status", "video_url", "voiceover_url", "error_message", "completed_at", "created_at"],
    // the video version of a newsletter: rides the newsletter's email (R9 — the video is the artifact, email the channel)
    map: (r) => ({ title: "Newsletter video", artifactType: "newsletter_video", artifact: "newsletter_video", channels: ["email"], rawStatus: s(r.status),
      status: r.status === "completed" ? (s(r.video_url) ? "ready" : "outcome_unknown") : r.status === "failed" ? "failed" : r.status === "queued" || r.status === "rendering" ? "queued" : r.status === "suppressed" ? "cancelled" : "outcome_unknown",
      preview: clip(r.error_message), creatorAgentId: s(r.agent_id), mime: s(r.video_url) ? "video/mp4" : null,
      origin: s(r.newsletter_campaign_id) ? { table: "newsletter_campaigns", id: r.newsletter_campaign_id } : s(r.video_project_id) ? { table: "ai_video_projects", id: r.video_project_id } : null,
      playableUrl: r.status === "completed" ? s(r.video_url) : null, receipts: receipt("rendered", null, r.completed_at), link: "/dashboard/marketing/studio?tab=newsletters" }) },
  { table: "direct_mail_campaigns", family: "print", owner: { column: "created_by", kind: "user" }, orderColumn: "created_at", campaignColumn: "marketing_campaign_id", contactColumn: "contact_id", artifacts: ["direct_mail_piece"],
    columns: ["id", "created_by", "agent_id", "campaign_name", "status", "approval_status", "mail_format", "piece_type", "design_url", "proof_url", "proof_status", "copy_text", "qr_code_id", "lob_order_id", "mailing_date", "pieces_mailed", "per_piece_cost", "quantity", "contact_id", "lead_id", "marketing_campaign_id", "bundle_dispatch_id", "created_at"],
    map: (r) => ({ title: s(r.campaign_name), artifactType: `mail:${s(r.mail_format) ?? s(r.piece_type) ?? "piece"}`, artifact: "direct_mail_piece", channels: ["direct_mail"], rawStatus: [s(r.status), s(r.proof_status)].filter(Boolean).join(" / ") || null,
      // "mailed" is handed to the carrier — not a delivery receipt.
      status: r.status === "failed" ? "failed" : r.status === "cancelled" ? "cancelled" : r.status === "mailed" ? "accepted" : r.status === "printed" ? "queued" : r.status === "approved" ? "ready" : r.status === "planning" ? approval(r.approval_status, "draft") : "outcome_unknown",
      preview: clip(r.copy_text), thumbnailUrl: s(r.proof_url) ?? s(r.design_url), scheduledAt: s(r.mailing_date), campaignId: s(r.marketing_campaign_id), contactId: s(r.contact_id), leadId: s(r.lead_id),
      creatorUserId: s(r.created_by), creatorAgentId: s(r.agent_id), qrCodeId: s(r.qr_code_id), format: s(r.mail_format) ?? s(r.piece_type),
      origin: s(r.bundle_dispatch_id) ? { table: "campaign_bundle_dispatches", id: r.bundle_dispatch_id } : null,
      costUsd: n(r.per_piece_cost) !== null && n(r.pieces_mailed) !== null ? Math.round(r.per_piece_cost * r.pieces_mailed * 100) / 100 : null,
      // WAVE 159 (159K2): the print PROOF is the printable file a person opens (a door href for a private object)
      playableUrl: s(r.proof_url),
      receipts: receipt("print_order", r.lob_order_id, null), engagement: metrics({ pieces_mailed: r.pieces_mailed }), link: "/dashboard/marketing/studio?tab=mail" }) },
  { table: "blog_posts", family: "web", owner: { column: "agent_user_id", kind: "user" }, teamColumn: "team_id", visibilityColumn: "visibility_scope", orderColumn: "created_at", campaignColumn: "marketing_campaign_id", artifacts: ["blog"],
    columns: ["id", "agent_user_id", "team_id", "visibility_scope", "title", "excerpt", "publish_status", "approval_status", "published_at", "slug", "featured_image_url", "wordpress_post_id", "view_count_total", "share_count_total", "seo_score", "marketing_campaign_id", "created_at"],
    map: (r) => ({ title: s(r.title), artifactType: "blog_post", artifact: "blog", channels: ["web", "seo"], rawStatus: s(r.publish_status),
      // Lane YN: "awaiting a person" is the post's ONE pending spelling (lib/kernel/approval-pending.ts PIECE_PENDING.blog — 'draft'
      // or 'pending_review'), the state every approval desk lists. TOMBSTONE: this map named 'pending_review' alone and read a
      // bench-staged 'draft' as "Draft", so the Studio offered no decision on a post the desks all showed as waiting.
      status: r.publish_status === "published" ? "posted" : r.publish_status === "scheduled" ? "queued" : r.publish_status === "approved" ? "ready" : isPendingState("blog", r) ? "awaiting_approval" : r.publish_status === "rejected" ? "rejected" : r.publish_status === "archived" ? "cancelled" : "outcome_unknown",
      preview: clip(r.excerpt), thumbnailUrl: s(r.featured_image_url), campaignId: s(r.marketing_campaign_id), creatorUserId: s(r.agent_user_id), teamId: s(r.team_id), visibility: s(r.visibility_scope), mime: "text/html",
      destinationUrls: s(r.slug) ? [`/blog/${r.slug}`] : [], receipts: [...receipt("wordpress", r.wordpress_post_id, null), ...receipt("published", null, r.published_at)],
      engagement: metrics({ views: r.view_count_total, shares: r.share_count_total, seo_score: r.seo_score }), link: "/dashboard/marketing/blog" }) },
  { table: "podcast_episodes", family: "audio", owner: { column: "agent_id", kind: "agent" }, orderColumn: "created_at", campaignColumn: "marketing_campaign_id", artifacts: ["podcast"],
    columns: ["id", "agent_id", "title", "description", "status", "approval_status", "audio_url", "scheduled_at", "published_at", "publish_channels", "source_video_project_id", "error_message", "marketing_campaign_id", "created_at"],
    map: (r) => ({ title: s(r.title), artifactType: "podcast_episode", artifact: "podcast", channels: Array.isArray(r.publish_channels) && r.publish_channels.length ? r.publish_channels : ["podcast"], rawStatus: [s(r.status), s(r.approval_status)].filter(Boolean).join(" / ") || null,
      status: r.status === "failed" ? "failed" : r.status === "published" ? "posted" : r.status === "scheduled" || r.status === "generating" || r.status === "processing" ? "queued" : r.status === "completed" ? (s(r.audio_url) ? approval(r.approval_status, "ready") : "outcome_unknown") : r.status === "draft" ? "draft" : "outcome_unknown",
      preview: clip(r.description ?? r.error_message), scheduledAt: s(r.scheduled_at), campaignId: s(r.marketing_campaign_id), creatorAgentId: s(r.agent_id), mime: s(r.audio_url) ? "audio/mpeg" : null,
      origin: s(r.source_video_project_id) ? { table: "ai_video_projects", id: r.source_video_project_id } : null, receipts: receipt("published", null, r.published_at), playableUrl: s(r.audio_url), link: "/dashboard/marketing/podcast" }) },
  { table: "marketing_assets", family: "print", owner: { column: "agent_user_id", kind: "user" }, teamColumn: "team_id", visibilityColumn: "visibility_scope", orderColumn: "created_at", campaignColumn: "campaign_id", contactColumn: "contact_id",
    artifacts: ["image", "property_card", "direct_mail_piece", "qr_print_graphic", "brand_video", "video_clip", "script", "template", "social_post", "newsletter", "blog", "podcast", "ad_creative"],
    columns: ["id", "agent_user_id", "team_id", "visibility_scope", "asset_type", "asset_name", "approval_status", "asset_url", "thumbnail_url", "preview_text", "campaign_id", "contact_id", "listing_id", "source_table", "source_id", "rights", "audience", "brand", "purpose", "regen_status", "cost_usd", "generation_model", "performance", "variants", "metadata", "created_at"],
    map: (r) => ({ title: s(r.asset_name), artifactType: `asset:${s(r.asset_type) ?? "unknown"}`, artifact: assetArtifact(r), channels: s(r.purpose) && PURPOSE_CHANNEL[r.purpose] ? [PURPOSE_CHANNEL[r.purpose]] : [], rawStatus: [s(r.approval_status), s(r.regen_status)].filter(Boolean).join(" / ") || null,
      // WAVE 159 (159S): a Design Studio design is "pending" only because the live CHECK has no draft (OWNER SQL PACKET m1372) —
      // until its owner REQUESTS approval (metadata.design.approval_request) it reads as a draft, not as awaiting an approver.
      design: designOf(r),
      status: r.regen_status === "failed" ? "failed" : r.regen_status === "processing" || r.regen_status === "requested" ? "queued" : designOf(r) && r.approval_status === "pending" && !(r.metadata as Row).design.approval_request ? "draft" : approval(r.approval_status, "draft"),
      preview: clip(r.preview_text), thumbnailUrl: s(r.thumbnail_url) ?? (s(r.asset_type) === "image" || s(r.asset_type) === "graphic" ? s(r.asset_url) : null),
      campaignId: s(r.campaign_id), contactId: s(r.contact_id), listingId: s(r.listing_id), creatorUserId: s(r.agent_user_id), teamId: s(r.team_id), visibility: s(r.visibility_scope), format: s(r.purpose),
      audience: typeof r.audience === "string" ? r.audience : r.audience ? JSON.stringify(r.audience) : null, brandVoice: r.brand ? (typeof r.brand === "string" ? r.brand : (s((r.brand as Row).brand_name) ?? "recorded")) : null, rights: r.rights ?? null,
      contentTopicId: r.source_table === "content_topic_bank" ? s(r.source_id) : null,
      origin: s(r.source_table) && s(r.source_id) ? { table: r.source_table, id: r.source_id } : null, costUsd: n(r.cost_usd), engagement: jsonMetrics(r.performance), link: "/dashboard/marketing/studio?tab=assets" }) },
  { table: "asset_persona_renders", family: "video", owner: null, orderColumn: "created_at", artifacts: ["persona_variant"],
    derived: { idColumn: "asset_id", typeColumn: "asset_type", typeToTable: { blog_post: "blog_posts", direct_mail: "direct_mail_campaigns", landing_page: "listing_landing_pages", listing_promo: null, marketing_plan_item: null, newsletter_campaign: "newsletter_campaigns", newsletter_video: "newsletter_video_renders", podcast_episode: "podcast_episodes", social_post: "social_posts" } },
    columns: ["id", "asset_id", "asset_type", "persona", "status", "composite_video_url", "thumbnail_url", "failure_reason", "completed_at", "created_at"],
    map: (r) => ({ title: `${s(r.persona) ?? "Persona"} variant`.replace(/_/g, " "), artifactType: `persona_variant:${s(r.asset_type) ?? "asset"}`, artifact: "persona_variant", channels: [], rawStatus: s(r.status), persona: s(r.persona),
      status: r.status === "completed" ? (s(r.composite_video_url) ? "ready" : "outcome_unknown") : r.status === "failed" ? "failed" : r.status === "queued" || r.status === "rendering" ? "queued" : r.status === "skipped" ? "cancelled" : "outcome_unknown",
      preview: clip(r.failure_reason), thumbnailUrl: s(r.thumbnail_url), mime: s(r.composite_video_url) ? "video/mp4" : null, playableUrl: r.status === "completed" ? s(r.composite_video_url) : null,
      receipts: receipt("rendered", null, r.completed_at) }) },
  { table: "repurposed_content_log", family: "social", owner: { column: "created_by", kind: "user" }, orderColumn: "created_at", artifacts: ["variant"],
    columns: ["id", "created_by", "output_type", "platform_target", "status", "approval_status", "source_type", "source_id", "output_ref_table", "output_ref_id", "notes", "created_at"],
    map: (r) => ({ title: `${s(r.output_type) ?? "Variant"}${s(r.platform_target) ? ` · ${r.platform_target}` : ""}`, artifactType: "refurbish_variant", artifact: "variant", channels: s(r.platform_target) ? [r.platform_target] : [],
      rawStatus: [s(r.status), s(r.approval_status)].filter(Boolean).join(" / ") || null, format: s(r.output_type),
      status: r.status === "failed" ? "failed" : r.status === "published" ? "posted" : r.status === "scheduled" ? "queued" : r.status === "generated" ? approval(r.approval_status, "draft") : "outcome_unknown",
      preview: clip(r.notes), creatorUserId: s(r.created_by), origin: s(r.source_id) ? { table: s(r.source_type) ?? "unknown", id: r.source_id } : null, link: "/dashboard/marketing/studio?tab=lab" }) },
  { table: "campaign_bundles", family: "campaign", owner: { column: "created_by", kind: "user" }, orderColumn: "created_at", artifacts: ["campaign_bundle"],
    columns: ["id", "created_by", "name", "description", "is_active", "scope_type", "scope_id", "created_at"],
    map: (r) => ({ title: s(r.name), artifactType: "campaign_bundle", artifact: "campaign_bundle", channels: [], rawStatus: r.is_active === true ? "active" : r.is_active === false ? "inactive" : null,
      status: r.is_active === true ? "ready" : r.is_active === false ? "cancelled" : "outcome_unknown", preview: clip(r.description), creatorUserId: s(r.created_by), link: "/dashboard/marketing/studio?tab=omnichannel" }) },
  { table: "campaign_bundle_dispatches", family: "campaign", owner: null, parent: { table: "campaign_bundles", fk: "bundle_id", ownerColumn: "created_by", kind: "user" }, orderColumn: "dispatched_at", contactColumn: "contact_id", artifacts: ["dispatch_receipt"],
    columns: ["id", "bundle_id", "contact_id", "lead_id", "dispatched_at", "channel_outcomes", "leads_count", "scans_count"],
    map: (r) => {
      const outcomes = r.channel_outcomes && typeof r.channel_outcomes === "object" && !Array.isArray(r.channel_outcomes) ? r.channel_outcomes as Row : {}
      const said = Object.values(outcomes).map((v) => (v && typeof v === "object" ? s((v as Row).status) : s(v))).filter(Boolean) as string[]
      return { title: "Bundle dispatch", artifactType: "bundle_dispatch", artifact: "dispatch_receipt", channels: Object.keys(outcomes), rawStatus: said.join(" / ") || null,
        status: said.length && said.every((x) => /fail|error|refus/i.test(x)) ? "failed" : said.some((x) => /deliver/i.test(x)) ? "delivered" : said.some((x) => /sent|accept|queued|mailed/i.test(x)) ? "accepted" : "outcome_unknown",
        contactId: s(r.contact_id), leadId: s(r.lead_id), origin: s(r.bundle_id) ? { table: "campaign_bundles", id: r.bundle_id } : null,
        receipts: receipt("dispatched", null, r.dispatched_at), engagement: metrics({ leads: r.leads_count, scans: r.scans_count }), link: "/dashboard/marketing/studio?tab=omnichannel" }
    } },
  { table: "ad_creative_variations", family: "campaign", owner: null, parent: { table: "ad_campaigns", fk: "ad_campaign_id", ownerColumn: "agent_user_id", kind: "user", maker: { column: "created_by", unlessSet: "generated_from" } }, orderColumn: "created_at", artifacts: ["ad_creative"],
    columns: ["id", "ad_campaign_id", "variation_name", "headline", "primary_text", "call_to_action", "destination_url", "media_asset_url", "approval_status", "source_marketing_asset_id", "generated_from", "created_at"],
    // round QZ (lane FR-B): ONE approval vocabulary. A creative's `draft` IS its place in the approval queue — every writer stages a new
    // creative as `draft` for review before any spend (AD_CREATIVE_PENDING_APPROVAL_STATUSES, lib/kernel/approval-pending.ts, which the
    // Command Center's queue reads) — so it reads "Awaiting approval" here too; it read "Draft" while the owner's Command Center showed
    // the same creative as a proposed approval 12 days old (reviewer S1). Its title is its HEADLINE, the words a person ran.
    // Round QZ pass 7 (lane UC — reviewer R1: "Variation 1 · Get a free estimate…" shows an internal label): the A/B variation name is
    // the writers' own bookkeeping ("Variation 1", "Organic winner — auto", "ChatGPT … — auto"), so it no longer leads the preview; the
    // preview is the ad's primary text, and a search by the variation name still finds it (searchAlso, never shown). A creative with
    // no headline is still titled by its variation name, so none goes untitled.
    // Its MAKER is the person who made its campaign (ad_campaigns.created_by, read through `parent.maker` below) when the creative was
    // written with the campaign (generated_from is null); a generated creative names no person it did not come from.
    map: (r) => ({ title: s(r.headline) ?? s(r.variation_name), artifactType: "ad_creative", artifact: "ad_creative", channels: ["paid_ads"], rawStatus: s(r.approval_status),
      status: (AD_CREATIVE_PENDING_APPROVAL_STATUSES as readonly unknown[]).includes(r.approval_status) ? "awaiting_approval" : approval(r.approval_status, "outcome_unknown"),
      preview: clip(s(r.primary_text) ?? (s(r.headline) ? null : s(r.variation_name))), searchAlso: s(r.variation_name), thumbnailUrl: s(r.media_asset_url),
      destinationUrls: s(r.destination_url) ? [r.destination_url] : [], format: s(r.call_to_action),
      origin: s(r.source_marketing_asset_id) ? { table: "marketing_assets", id: r.source_marketing_asset_id } : null, link: "/dashboard/marketing/studio?tab=ads" }) },
  { table: "lifetime_customer_touchpoints", family: "journey", owner: { column: "agent_id", kind: "agent" }, orderColumn: "created_at", contactColumn: "contact_id", artifacts: ["journey_touchpoint"],
    columns: ["id", "agent_id", "contact_id", "touchpoint_type", "channel", "status", "scheduled_date", "sent_date", "engagement_data", "created_at"],
    map: (r) => ({ title: `${s(r.touchpoint_type) ?? "Touchpoint"}`.replace(/_/g, " "), artifactType: `lifetime:${s(r.touchpoint_type) ?? "touchpoint"}`, artifact: "journey_touchpoint", channels: s(r.channel) ? [r.channel] : [], rawStatus: s(r.status),
      status: r.status === "delivered" ? "delivered" : r.status === "sent" ? "accepted" : r.status === "scheduled" ? "queued" : r.status === "pending_review" ? "awaiting_approval" : r.status === "failed" ? "failed" : r.status === "cancelled" || r.status === "skipped" ? "cancelled" : "outcome_unknown",
      scheduledAt: s(r.scheduled_date), contactId: s(r.contact_id), creatorAgentId: s(r.agent_id), receipts: receipt("sent", null, r.sent_date), engagement: jsonMetrics(r.engagement_data),
      campaignPurpose: "lifetime_touchpoint" }) },
  // ── WAVE 159 (159K2, G159-13 / OC-28): APPOINTMENT PREP, REVIEW REQUESTS AND PROPERTY ALERTS in the one index. Their canonical
  //    writers are unchanged (lib/listing-presentation/section-drip.ts, lib/reputation/review-ask.ts, lib/property-alerts/alert-engine.ts);
  //    this only READS what they leave. A slide deck is presented in person — it rides no channel; its chapters ride email / portal.
  { table: "listing_presentations", family: "document", owner: { column: "agent_user_id", kind: "user" }, orderColumn: "created_at", contactColumn: "contact_id", artifacts: ["slide_deck"],
    columns: ["id", "agent_user_id", "contact_id", "status", "appointment_at", "delivery_approved_at", "notification_sent_at", "built_at", "created_at"],
    map: (r) => ({ title: "Appointment slide deck", artifactType: "slide_deck", artifact: "slide_deck", channels: [], rawStatus: s(r.status),
      status: r.status === "draft" ? "draft" : r.status === "ready" ? (s(r.delivery_approved_at) ? "ready" : "awaiting_approval") : r.status === "presented" || r.status === "converted" ? "delivered" : r.status === "abandoned" ? "cancelled" : "outcome_unknown",
      scheduledAt: s(r.appointment_at), contactId: s(r.contact_id), creatorUserId: s(r.agent_user_id), purposeNote: "Appointment preparation",
      receipts: [...receipt("produced", null, r.built_at), ...receipt("sent", null, r.notification_sent_at), ...(r.status === "presented" || r.status === "converted" ? receipt("presented", null, r.appointment_at) : [])],
      link: `/dashboard/listings/presentations/${r.id}` }) },
  { table: "presentation_sections", family: "journey", owner: null, parent: { table: "listing_presentations", fk: "presentation_id", ownerColumn: "agent_user_id", kind: "user" }, orderColumn: "created_at", contactColumn: "contact_id", artifacts: ["presentation_chapter"],
    columns: ["id", "presentation_id", "contact_id", "section_order", "title", "channel", "status", "scheduled_for", "delivered_at", "viewed_at", "created_at"],
    map: (r) => ({ title: s(r.title) ?? (n(r.section_order) !== null ? `Chapter ${r.section_order}` : "Presentation chapter"), artifactType: "presentation_chapter", artifact: "presentation_chapter",
      channels: r.channel === "both" ? ["email", "portal"] : s(r.channel) ? [r.channel] : [], rawStatus: s(r.status),
      status: r.status === "delivered" || r.status === "viewed" ? "delivered" : r.status === "scheduled" ? "queued" : r.status === "failed" ? "failed" : r.status === "pending" ? "draft" : "outcome_unknown",
      scheduledAt: s(r.scheduled_for), contactId: s(r.contact_id), purposeNote: "Appointment preparation", origin: s(r.presentation_id) ? { table: "listing_presentations", id: r.presentation_id } : null,
      receipts: [...receipt("delivered", null, r.delivered_at), ...receipt("viewed", null, r.viewed_at)], engagement: s(r.viewed_at) ? { views: 1 } : null,
      link: s(r.presentation_id) ? `/dashboard/listings/presentations/${r.presentation_id}` : null }) },
  { table: "review_requests", family: "journey", owner: { column: "agent_id", kind: "agent" }, orderColumn: "created_at", contactColumn: "contact_id", artifacts: ["review_ask"],
    // contact_name is never selected — the index shows who by number, not by name
    columns: ["id", "agent_id", "contact_id", "platform", "status", "sent_at", "completed_at", "created_at"],
    map: (r) => ({ title: `Review request${s(r.platform) ? ` (${humanizeKey(r.platform)})` : ""}`, artifactType: "review_ask", artifact: "review_ask", channels: [], rawStatus: s(r.status),
      status: s(r.completed_at) || r.status === "completed" ? "delivered" : s(r.sent_at) || r.status === "sent" ? "accepted" : r.status === "failed" ? "failed" : r.status === "cancelled" ? "cancelled" : r.status === "pending" ? "queued" : "outcome_unknown",
      contactId: s(r.contact_id), creatorAgentId: s(r.agent_id), campaignPurpose: "review_request",
      receipts: [...receipt("sent", null, r.sent_at), ...receipt("review_left", null, r.completed_at)], engagement: s(r.completed_at) ? { reviews_left: 1 } : null, link: "/dashboard/reputation" }) },
  { table: "property_alert_delivery_log", family: "email", owner: null, parent: { table: "property_alerts", fk: "alert_id", ownerColumn: "agent_user_id", kind: "user" }, orderColumn: "created_at", contactColumn: "contact_id", artifacts: ["property_alert_digest"],
    columns: ["id", "alert_id", "contact_id", "channels_used", "properties_matched", "properties_sent", "error_message", "created_at"],
    map: (r) => ({ title: "Property alert", artifactType: "property_alert_digest", artifact: "property_alert_digest", channels: Array.isArray(r.channels_used) ? r.channels_used.map(String) : [],
      rawStatus: s(r.error_message) ? "failed" : (n(r.properties_sent) ?? 0) > 0 ? "sent" : "nothing new to send",
      status: s(r.error_message) ? "failed" : (n(r.properties_sent) ?? 0) > 0 ? "accepted" : "cancelled",
      contactId: s(r.contact_id), campaignPurpose: "property_alert", origin: s(r.alert_id) ? { table: "property_alerts", id: r.alert_id } : null,
      receipts: s(r.error_message) ? receipt("alert_run:failed", null, r.created_at) : (n(r.properties_sent) ?? 0) > 0 ? receipt("sent", null, r.created_at) : [],
      engagement: metrics({ homes_matched: r.properties_matched, homes_sent: r.properties_sent }) }) },
  { table: "open_house_invitations", family: "web", owner: null, parent: { table: "open_house_events", fk: "event_id", ownerColumn: "agent_id", kind: "agent" }, orderColumn: "created_at", contactColumn: "contact_id", artifacts: ["event_invitation"],
    columns: ["id", "event_id", "contact_id", "channel", "invitation_type", "status", "personalized_message", "sent_at", "opened_at", "clicked_at", "rsvp_response", "created_at"],
    // an RSVP is analytics, never an open-house count (R2) — shown as a receipt, not a result
    map: (r) => ({ title: `${s(r.invitation_type) ?? "Event"} invitation`.replace(/_/g, " "), artifactType: `event_invitation:${s(r.invitation_type) ?? "event"}`, artifact: "event_invitation",
      channels: s(r.channel) ? (r.channel === "both" ? ["email", "sms"] : [r.channel]) : [], rawStatus: [s(r.status), s(r.rsvp_response)].filter(Boolean).join(" / ") || null,
      status: s(r.sent_at) || r.status === "sent" ? "accepted" : r.status === "failed" ? "failed" : r.status === "cancelled" ? "cancelled" : r.status === "draft" || r.status === "pending" ? "draft" : "outcome_unknown",
      preview: clip(r.personalized_message), contactId: s(r.contact_id), eventId: s(r.event_id), format: s(r.invitation_type), origin: s(r.event_id) ? { table: "open_house_events", id: r.event_id } : null,
      receipts: [...receipt("sent", null, r.sent_at), ...receipt("opened", null, r.opened_at), ...receipt("clicked", null, r.clicked_at)], link: "/dashboard/open-houses" }) },
  { table: "lead_magnet_deliverables", family: "document", owner: null, ownerless: "admin_only", orderColumn: "created_at", artifacts: ["book", "checklist", "guide", "market_report", "educational_video", "lead_magnet"],
    columns: ["id", "kind", "title", "status", "asset_url", "version", "produced_at", "created_at"],
    map: (r) => ({ title: s(r.title), artifactType: `lead_magnet:${s(r.kind) ?? "deliverable"}`, artifact: LEAD_MAGNET_ARTIFACT[String(r.kind)] ?? "lead_magnet", channels: ["web", "email"], rawStatus: s(r.status),
      status: r.status === "ready" ? "ready" : r.status === "staged" ? "awaiting_approval" : r.status === "producing" ? "queued" : r.status === "failed" ? "failed" : r.status === "superseded" ? "cancelled" : "outcome_unknown",
      version: r.version != null ? String(r.version) : null, playableUrl: r.status === "ready" ? s(r.asset_url) : null,
      receipts: receipt("produced", null, r.produced_at), link: "/dashboard/marketing/lead-magnets" }) },
  { table: "book_projects", family: "book", owner: { column: "agent_id", kind: "agent" }, teamColumn: "team_id", orderColumn: "created_at", artifacts: ["book"],
    columns: ["id", "agent_id", "team_id", "title", "stage", "audience", "publication_context", "created_at"],
    map: (r) => ({ title: s(r.title), artifactType: `book${s(r.publication_context) ? `:${r.publication_context}` : ""}`, artifact: "book", channels: ["print", "web"], rawStatus: s(r.stage),
      status: r.stage === "ready_for_review" ? "awaiting_approval" : s(r.stage) ? "draft" : "outcome_unknown", creatorAgentId: s(r.agent_id), teamId: s(r.team_id), audience: s(r.audience) }) },
  { table: "listing_landing_pages", family: "web", owner: null, ownerless: "tenant_shared", orderColumn: "created_at", artifacts: ["landing_page"],
    columns: ["id", "listing_id", "slug", "status", "view_count", "lead_count", "created_at"],
    map: (r) => ({ title: s(r.slug) ? `Landing page /${r.slug}` : "Listing landing page", artifactType: "landing_page", artifact: "landing_page", channels: ["web", "seo"], rawStatus: s(r.status),
      status: r.status === "published" ? "posted" : r.status === "pending" ? "awaiting_approval" : r.status === "archived" ? "cancelled" : r.status === "draft" ? "draft" : "outcome_unknown",
      listingId: s(r.listing_id), destinationUrls: s(r.slug) ? [`/l/${r.slug}`] : [], engagement: metrics({ views: r.view_count, leads: r.lead_count }) }) },
  { table: "home_value_page_configs", family: "web", owner: { column: "agent_id", kind: "agent" }, orderColumn: "created_at", artifacts: ["home_value_page"],
    // R6 "website": the agent's home-value page IS a published web page (its configuration is the page) — re-examined from a 154 exclusion
    columns: ["id", "agent_id", "headline", "subheadline", "is_active", "created_at"],
    map: (r) => ({ title: s(r.headline) ?? "Home value page", artifactType: "home_value_page", artifact: "home_value_page", channels: ["web"], rawStatus: r.is_active === true ? "active" : r.is_active === false ? "inactive" : null,
      status: r.is_active === true ? "posted" : r.is_active === false ? "cancelled" : "outcome_unknown", preview: clip(r.subheadline), creatorAgentId: s(r.agent_id), link: "/dashboard/tools/home-value" }) },
  { table: "neighborhood_reports", family: "report", owner: null, ownerless: "tenant_shared", orderColumn: "generated_at", artifacts: ["market_report"],
    columns: ["id", "neighborhood_name", "city", "state", "zip_code", "data_source", "generated_at", "expires_at", "ai_summary"],
    map: (r) => ({ title: `Market report · ${[s(r.neighborhood_name), s(r.city), s(r.state)].filter(Boolean).join(", ") || "area"}`, artifactType: "market_report", artifact: "market_report", channels: ["email", "web", "print"],
      rawStatus: null, status: "ready", preview: clip(r.ai_summary), expiresAt: s(r.expires_at), rights: s(r.data_source) ? { source: r.data_source } : null }) },
  { table: "cma_reports", family: "report", owner: { column: "agent_id", kind: "agent" }, orderColumn: "created_at", contactColumn: "contact_id", artifacts: ["cma_report"],
    // LINK ONLY (re-examined 154 exclusion): no price / value / range column is selected — the numbers stay on the CMA page (§5)
    columns: ["id", "agent_id", "contact_id", "listing_id", "status", "property_address", "presented_at", "expires_at", "created_at"],
    map: (r) => ({ title: `CMA · ${s(r.property_address) ?? "property"}`, artifactType: "cma_report", artifact: "cma_report", channels: [], rawStatus: s(r.status),
      status: r.status === "presented" ? "delivered" : r.status === "ready" ? "ready" : r.status === "draft" ? "draft" : r.status === "archived" ? "cancelled" : "outcome_unknown",
      contactId: s(r.contact_id), listingId: s(r.listing_id), creatorAgentId: s(r.agent_id), expiresAt: s(r.expires_at), receipts: receipt("presented", null, r.presented_at), link: `/dashboard/cma/${r.id}` }) },
  { table: "seller_weekly_reports", family: "report", owner: null, parent: { table: "listings", fk: "listing_id", ownerColumn: "agent_id", kind: "agent" }, orderColumn: "created_at", contactColumn: "contact_id", artifacts: ["seller_report"],
    // LINK ONLY: the report's content (which carries the seller's numbers) is not selected
    columns: ["id", "contact_id", "listing_id", "report_week_start", "generated_at", "created_at"],
    map: (r) => ({ title: `Seller weekly report${s(r.report_week_start) ? ` · week of ${r.report_week_start}` : ""}`, artifactType: "seller_weekly_report", artifact: "seller_report", channels: ["email", "portal"], rawStatus: null,
      status: s(r.generated_at) ? "ready" : "outcome_unknown", contactId: s(r.contact_id), listingId: s(r.listing_id), receipts: receipt("generated", null, r.generated_at),
      link: s(r.listing_id) ? `/dashboard/listings/${r.listing_id}` : null }) },
  { table: "listing_marketing_content", family: "text", owner: null, parent: { table: "listings", fk: "listing_id", ownerColumn: "agent_id", kind: "agent" }, orderColumn: "generated_at", artifacts: ["listing_copy"],
    columns: ["id", "listing_id", "content_type", "content", "generated_at"],
    map: (r) => ({ title: `Listing copy${s(r.content_type) ? ` · ${String(r.content_type).replace(/_/g, " ")}` : ""}`, artifactType: `listing_copy:${s(r.content_type) ?? "copy"}`, artifact: "listing_copy", channels: [], rawStatus: null,
      status: s(r.content) ? "ready" : "outcome_unknown", preview: clip(r.content), listingId: s(r.listing_id), format: s(r.content_type), link: s(r.listing_id) ? `/dashboard/listings/${r.listing_id}` : null }) },
  { table: "qr_codes", family: "qr", owner: { column: "created_by_user_id", kind: "user" }, orderColumn: "created_at", campaignColumn: "marketing_campaign_id", artifacts: ["qr_print_graphic"],
    columns: ["id", "created_by_user_id", "agent_id", "slug", "label", "purpose", "target_url", "destination_type", "is_active", "retired_at", "expires_at", "scan_count", "lead_count", "destination_history", "marketing_campaign_id", "created_at"],
    map: (r) => ({ title: s(r.label) ?? `QR /${s(r.slug) ?? "?"}`, artifactType: `qr:${s(r.purpose) ?? "general"}`, artifact: "qr_print_graphic", channels: ["print"], rawStatus: r.retired_at ? "retired" : r.is_active === false ? "paused" : "active",
      status: r.retired_at ? "cancelled" : r.is_active === false ? "draft" : s(r.target_url) ? "ready" : "unconfigured", expiresAt: s(r.expires_at),
      version: Array.isArray(r.destination_history) ? String(r.destination_history.length || 1) : "1",
      campaignId: s(r.marketing_campaign_id), creatorUserId: s(r.created_by_user_id), creatorAgentId: s(r.agent_id), destinationUrls: s(r.target_url) ? [r.target_url] : [],
      engagement: metrics({ scans: r.scan_count, leads: r.lead_count }), qrCodeId: s(r.id), link: "/dashboard/marketing/studio?tab=qr" }) },
  { table: "agent_client_messages", family: "email", owner: null, ownerless: "admin_only", orderColumn: "created_at", contactColumn: "recipient_contact_id", artifacts: ["personal_message"],
    columns: ["id", "channel", "subject", "status", "audience", "recipient_contact_id", "recipient_lead_id", "entity_type", "entity_id", "rationale", "provider_message_id", "sent_at", "sent_confirmed_at", "send_error", "created_at"],
    map: (r) => ({ title: s(r.subject) ?? "Personal message", artifactType: `personal_${s(r.channel) ?? "message"}`, artifact: "personal_message", channels: s(r.channel) ? [r.channel] : [], rawStatus: s(r.status),
      status: r.status === "proposed" ? "awaiting_approval" : r.status === "approved" ? "queued" : r.status === "sent" ? (s(r.sent_confirmed_at) ? "delivered" : "accepted") : r.status === "failed" ? "failed" : r.status === "rejected" ? "rejected" : "outcome_unknown",
      preview: clip(r.rationale ?? r.send_error), contactId: s(r.recipient_contact_id), leadId: s(r.recipient_lead_id), audience: s(r.audience),
      origin: s(r.entity_type) && s(r.entity_id) ? { table: r.entity_type === "video_project" ? "ai_video_projects" : r.entity_type, id: r.entity_id } : null,
      receipts: receipt("provider_message", r.provider_message_id, r.sent_confirmed_at ?? r.sent_at), link: "/dashboard/admin/command-center" }) },
  { table: "ai_message_drafts", family: "text", owner: { column: "agent_user_id", kind: "user" }, orderColumn: "created_at", contactColumn: "contact_id", artifacts: ["reply_draft"],
    columns: ["id", "agent_user_id", "channel", "draft_subject", "status", "contact_id", "conversation_id", "trigger_event", "sent_message_id", "created_at"],
    map: (r) => ({ title: s(r.draft_subject) ?? `Reply draft${s(r.trigger_event) ? ` · ${r.trigger_event}` : ""}`, artifactType: `draft:${s(r.channel) ?? "message"}`, artifact: "reply_draft", channels: s(r.channel) ? [r.channel] : [], rawStatus: s(r.status),
      status: r.status === "pending" ? "awaiting_approval" : r.status === "accepted" || r.status === "edited" ? "ready" : r.status === "sent" ? "accepted" : r.status === "dismissed" ? "rejected" : "outcome_unknown",
      contactId: s(r.contact_id), creatorUserId: s(r.agent_user_id), receipts: receipt("message", r.sent_message_id, null), origin: s(r.conversation_id) ? { table: "conversations", id: r.conversation_id } : null }) },
  { table: "ai_generated_content", family: "text", owner: { column: "agent_id", kind: "agent" }, orderColumn: "created_at", artifacts: ["text_draft"],
    // generation HISTORY (re-examined 154 PARTIAL): the draft itself, findable; the saved artifact (the channel row) stays its own entry
    columns: ["id", "agent_id", "user_id", "title", "content_type", "content_subtype", "platform", "status", "approval_status", "compliance_status", "subject_line", "content", "target_persona", "scheduled_for", "published_at", "published_url", "created_at"],
    map: (r) => ({ title: s(r.title) ?? s(r.subject_line) ?? `AI ${s(r.content_type) ?? "draft"}`, artifactType: `ai_draft:${s(r.content_type) ?? "text"}`, artifact: "text_draft", channels: s(r.platform) ? [r.platform] : [],
      rawStatus: [s(r.status), s(r.approval_status), s(r.compliance_status)].filter(Boolean).join(" / ") || null,
      status: r.status === "published" || s(r.published_at) ? (s(r.published_url) ? "posted" : "outcome_unknown") : r.status === "scheduled" ? "queued" : r.status === "failed" ? "failed" : r.status === "archived" ? "cancelled" : approval(r.approval_status, r.status === "draft" ? "draft" : "outcome_unknown"),
      preview: clip(r.content), creatorAgentId: s(r.agent_id), creatorUserId: s(r.user_id), persona: s(r.target_persona), format: s(r.content_subtype) ?? s(r.content_type), scheduledAt: s(r.scheduled_for),
      destinationUrls: s(r.published_url) ? [r.published_url] : [], receipts: receipt("published", r.published_url, r.published_at), link: "/dashboard/marketing/studio?tab=lab" }) },
  // SECURED DOCUMENTS (G7.1 last paragraph): a deal document keeps its own storage, signing, retention and visibility. The
  // catalog selects NO blob column — it can only ever show a permission-checked LINK to the deal page (loadDealWorkAccess).
  // A LISTING BROCHURE (lib/documents/listing-brochure.ts) is a MARKETING piece (R6), not a deal document: it is labeled a
  // brochure and links to its listing — still no blob column.
  { table: "generated_documents", family: "document", owner: { column: "agent_id", kind: "agent" }, orderColumn: "created_at", artifacts: ["brochure", "secured_document"],
    columns: ["id", "agent_id", "document_type", "transaction_id", "listing_id", "created_at"],
    map: (r) => r.document_type === "listing_brochure"
      ? { title: "Listing brochure", artifactType: "brochure", artifact: "brochure", channels: ["print", "email"], rawStatus: null, status: "ready", creatorAgentId: s(r.agent_id), listingId: s(r.listing_id), mime: "application/pdf",
          link: s(r.listing_id) ? `/dashboard/listings/${r.listing_id}` : null }
      : { title: `${s(r.document_type) ?? "Document"}`.replace(/_/g, " "), artifactType: `secured_document:${s(r.document_type) ?? "document"}`, artifact: "secured_document", channels: [], rawStatus: null, status: "ready",
          creatorAgentId: s(r.agent_id), transactionId: s(r.transaction_id), listingId: s(r.listing_id), secured: true,
          link: s(r.transaction_id) ? `/dashboard/transactions/${r.transaction_id}` : s(r.listing_id) ? `/dashboard/listings/${r.listing_id}` : null } },
  // WAVE 156 (lane 156H): the CALCULATOR artifact — a lead_capture_forms row with magnet_type "calculator" (settings.calculator,
  // lib/calculators/artifact.ts), published through the lead-magnet publish door. Other magnet types are indexed by their
  // deliverable (lead_magnet_deliverables above); this source lists only the calculators, by the row's own magnet_type.
  { table: "lead_capture_forms", family: "web", owner: { column: "agent_id", kind: "agent" }, orderColumn: "created_at", artifacts: ["calculator", "landing_page"],
    columns: ["id", "agent_id", "name", "slug", "magnet_type", "is_active", "settings", "submission_count", "created_at"],
    map: (r) => {
      const calc = r.magnet_type === "calculator"
      const lifecycle = (r.settings && typeof r.settings === "object" ? (r.settings as Row).lifecycle : null) as Row | null
      return { title: s(r.name) ?? (calc ? "Calculator" : "Landing page"), artifactType: calc ? `calculator:${s(((r.settings as Row | null)?.calculator as Row | undefined)?.kind) ?? "unknown"}` : `landing_page:${s(r.magnet_type) ?? "form"}`,
        artifact: calc ? "calculator" : "landing_page", channels: ["web"], rawStatus: s(lifecycle?.state) ?? (r.is_active === true ? "active" : "inactive"),
        status: r.is_active === true ? "posted" : lifecycle?.state === "published" ? "cancelled" : "draft",
        creatorAgentId: s(r.agent_id), destinationUrls: s(r.slug) ? [`/lm/${r.slug}`] : [], engagement: metrics({ submissions: r.submission_count }), link: "/dashboard/marketing/studio?tab=command" }
    } },
]

/** content_topic_uses.asset_type (its live CHECK) → the table that asset id lives in; null = no catalog table (stated, not guessed). */
export const TOPIC_USE_ASSET_TABLE: Record<string, string | null> = {
  blog_post: "blog_posts", direct_mail_postcard: "direct_mail_campaigns", newsletter_campaign: "newsletter_campaigns", podcast_episode: "podcast_episodes",
  situational_reel: "ai_video_projects", social_post: "social_posts", newsletter_video: null, ctv_ad: null, marketing_plan_item: null,
}

// ─── THE VIEWER — the session decides; scope from the ONE egress resolver ─────

export interface CatalogViewer {
  userId: string
  brokerageId: string
  userType: string
  scope: EgressScope
  scopeLabel: string
  /** null ⇒ every seat in the tenant (brokerage scope). */
  memberUserIds: string[] | null
  memberAgentIds: string[] | null
  teamIds: string[]
  seesProviderCost: boolean
  refusal: string | null
  /** wave 155 (R4 / PRIV-004): the Lead link is shown ONLY to a lead-desk seat (lib/auth/lead-visibility.ts
   *  resolveLeadVisibility — LEAD_DESK_USER_TYPES or a pinned grant); null scope = an ordinary seat: no Lead identity. */
  leadScope: { kind: "platform" | "brokerage"; brokerageId: string | null } | { kind: "team"; brokerageId: string; agentIds: string[] } | null
  /** wave 155 (R7): the ONE marketing approver facts (lib/kernel/approval-authority.ts); null = unread (no approval offered). */
  approver: MarketingApproverFacts | null
  /** wave 155: an assigned compliance officer / TC sees the marketing of their assigned contacts and deals. */
  assignedContactIds: string[]
  assignedTransactionIds: string[]
}

export async function resolveCatalogViewer(db: Db, who: { userId: string; brokerageId: string; userType: string }): Promise<CatalogViewer> {
  const { data: me, error: meErr } = await db.from("users").select("id, team_id, location_id").eq("id", who.userId).eq("brokerage_id", who.brokerageId).maybeSingle()
  const meRow = (me ?? null) as { team_id: string | null; location_id: string | null } | null
  const egress = await resolveEgressScopeForViewer(db as any, {
    userType: who.userType, userId: who.userId, brokerageId: who.brokerageId, teamId: meRow?.team_id ?? null, locationId: meRow?.location_id ?? null,
  })
  const scopeRefusal = egress.refusal
  // THE COMPLIANCE OFFICER HOLDS THE BROKERAGE'S MARKETING STUDIO (owner, 2026-12-28: "a compliance officer role should have
  // grants to the brokerages marketing studio"). In a multi-office tenant the hierarchy gives a seat with no office grant its own
  // work only; the compliance seat sees the whole brokerage's marketing here instead, as a tenant-wide grant would — the same
  // reach decideMarketingApproval (lib/kernel/approval-authority.ts) gives it. Only when the scope was RESOLVED: a read that could
  // not run keeps its fail-closed narrowing and says so. Lead identity stays with the lead desk (leadScope below, which a
  // compliance officer is not on — CLAUDE.md §5) and provider cost with the finance admins (seesProviderCost).
  const scope: EgressScope = !scopeRefusal && egress.scope.kind !== "brokerage" && toCanonicalRole(who.userType as never) === "compliance_officer"
    ? { brokerageId: who.brokerageId, kind: "brokerage", locationId: null, teamId: null, agentUserId: null, seesAllLocations: true, basis: [...(egress.scope.basis ?? []), "compliance officer: the brokerage's marketing (owner, 2026-12-28)"] }
    : egress.scope
  // R4 / R7 facts — read once per viewer; every refusal narrows (no Lead link; no approval offered) and is never "allowed".
  const { resolveLeadVisibility } = await import("@/lib/auth/lead-visibility")
  const lv = await resolveLeadVisibility(db as any, { userId: who.userId, userType: who.userType, brokerageId: who.brokerageId, platformRole: null })
  const leadScope: CatalogViewer["leadScope"] = lv.allowed ? (lv.scope as CatalogViewer["leadScope"]) : null
  const approver = await loadMarketingApproverFacts(db as any, { userId: who.userId, brokerageId: who.brokerageId, userType: who.userType })
  const assigned = approver.refusal ? { assignedContactIds: [] as string[], assignedTransactionIds: [] as string[] }
    : { assignedContactIds: uniq([...approver.complianceContactIds, ...approver.tcContactIds]), assignedTransactionIds: [...approver.tcTransactionIds] }
  const base = { ...who, scope, scopeLabel: describeScope(scope), seesProviderCost: false, teamIds: [] as string[], leadScope, approver, ...assigned }
  const own = async (refusal: string | null): Promise<CatalogViewer> => {
    const { data: ag } = await db.from("agents").select("id").eq("user_id", who.userId).eq("brokerage_id", who.brokerageId)
    return { ...base, memberUserIds: [who.userId], memberAgentIds: ((ag ?? []) as Array<{ id: string }>).map((a) => a.id), refusal }
  }
  // FAIL CLOSED (§4): an unreadable identity row narrows to the viewer's own work and says so.
  if (meErr || !meRow) return own(`showing your own work only — your seat could not be read (${meErr?.message ?? "no seat row in this workspace"})`)
  if (scope.kind === "brokerage") {
    return { ...base, memberUserIds: null, memberAgentIds: null, seesProviderCost: BROKERAGE_FINANCE_ADMIN_USER_TYPES.has(who.userType), refusal: scopeRefusal }
  }
  if (scope.kind === "agent") return own(scopeRefusal)
  const teamIds = scope.kind === "team" ? (scope.teamIds?.length ? scope.teamIds : scope.teamId ? [scope.teamId] : []) : (scope.teamIds ?? [])
  const locationIds = scope.kind === "location" ? (scope.locationIds?.length ? scope.locationIds : scope.locationId ? [scope.locationId] : []) : []
  const userIds = new Set<string>([who.userId])
  const agentIds = new Set<string>()
  const reads: Array<PromiseLike<{ data: unknown; error: { message: string } | null }>> = []
  if (teamIds.length) {
    reads.push(db.from("users").select("id").eq("brokerage_id", who.brokerageId).in("team_id", teamIds))
    reads.push(db.from("agents").select("id, user_id").eq("brokerage_id", who.brokerageId).in("team_id", teamIds))
  }
  if (locationIds.length) {
    reads.push(db.from("users").select("id").eq("brokerage_id", who.brokerageId).in("location_id", locationIds))
    reads.push(db.from("agents").select("id, user_id").eq("brokerage_id", who.brokerageId).in("location_id", locationIds))
  }
  for (const r of await Promise.all(reads)) {
    if (r.error) return own(`showing your own work only — your ${scope.kind === "team" ? "team" : "offices"} could not be read (${r.error.message})`)
    for (const x of (r.data ?? []) as Array<{ id: string; user_id?: string | null }>) {
      if ("user_id" in x) { agentIds.add(x.id); if (x.user_id) userIds.add(x.user_id) } else userIds.add(x.id)
    }
  }
  const { data: ag2, error: agErr } = await db.from("agents").select("id").eq("brokerage_id", who.brokerageId).in("user_id", [...userIds])
  if (agErr) return own(`showing your own work only — the seats in your scope could not be read (${agErr.message})`)
  for (const a of (ag2 ?? []) as Array<{ id: string }>) agentIds.add(a.id)
  return { ...base, teamIds, memberUserIds: [...userIds], memberAgentIds: [...agentIds], refusal: scopeRefusal }
}

// ─── THE CATALOG ROW ──────────────────────────────────────────────────────────

export type CatalogActionKind =
  | "approve" | "reject" | "publish" | "create_variant" | "route_omnipresence" | "route_refurbish" | "send_personal_email"
  | "assign_task" | "render_avatar_clip" | "prepare_direct_mail" | "release_direct_mail" | "hold_research"
  | "accept_proposal" | "decline_proposal" | "change_qr_destination" | "archive"
  // WAVE 159 (159K2, canary 5 — owner ruling OC-4): a compliance officer approves, then sends, an email campaign through the
  // recorded compliance write (lib/auth/agent-work-oversight.ts withComplianceWrite) — offered to that seat only
  | "compliance_approve" | "compliance_send"

/** The EXISTING canonical writers — the guard proves campaign-registry's door imports exactly these. */
export const CATALOG_ACTION_WRITERS = {
  approve_asset: { module: "app/actions/marketing-studio.ts", exportName: "approveAsset" },
  reject_asset: { module: "app/actions/marketing-studio.ts", exportName: "rejectAsset" },
  create_topic_asset: { module: "app/actions/marketing-studio.ts", exportName: "createAsset" },
  approve_social: { module: "app/actions/social-media-automation.ts", exportName: "approveSocialPost" },
  reject_social: { module: "app/actions/social-media-automation.ts", exportName: "rejectSocialPost" },
  approve_video: { module: "app/dashboard/marketing/video-staging/actions.ts", exportName: "approveStagedVideoAction" },
  approve_queue: { module: "app/actions/command-center.ts", exportName: "approveAgentAction" },
  reject_queue: { module: "app/actions/command-center.ts", exportName: "rejectAgentAction" },
  publish_blog: { module: "app/actions/blog.ts", exportName: "publishBlogPost" },
  publish_podcast: { module: "app/actions/podcast-generation.ts", exportName: "publishPodcastEpisode" },
  release_direct_mail: { module: "app/actions/direct-mail.ts", exportName: "sendCampaign" },
  prepare_direct_mail: { module: "app/actions/direct-mail.ts", exportName: "createMailCampaign" },
  render_avatar_clip: { module: "app/actions/custom-video.ts", exportName: "createDescribedVideoAction" },
  route_refurbish: { module: "lib/repurpose/actions.ts", exportName: "refurbishCompetitorIdea" },
  route_omnipresence: { module: "lib/repurpose/actions.ts", exportName: "createRepurposePipeline" },
  route_omnipresence_run: { module: "lib/repurpose/actions.ts", exportName: "executePipeline" },
  assign_task: { module: "app/actions/tasks.ts", exportName: "createTask" },
  change_qr_destination: { module: "lib/marketing/qr-governance.ts", exportName: "editQrDestination" },
  // wave 155 (155D): the newly indexed formats act ONLY through their existing writers; none is offered where none exists
  approve_ad_creative: { module: "lib/ads/ad-creator.ts", exportName: "approveCreativeVariation" },
  reject_ad_creative: { module: "lib/ads/ad-creator.ts", exportName: "rejectCreativeVariation" },
  archive_qr: { module: "lib/marketing/qr-governance.ts", exportName: "changeQrLifecycle" },
  archive_bundle: { module: "app/actions/campaign-bundles.ts", exportName: "deactivateCampaignBundle" },
  // wave 159 (159K2, canary 5): the email campaign's EXISTING doors (lane 159A3) — each runs the compliance officer's recorded,
  // version-checked write (withComplianceWrite approve_campaign / send_campaign) and hands a send to the ONE sender
  compliance_approve_campaign: { module: "app/actions/email-campaigns.ts", exportName: "updateEmailCampaign" },
  compliance_send_campaign: { module: "app/actions/email-campaigns.ts", exportName: "sendEmailCampaign" },
} as const
export type CatalogWriterId = keyof typeof CATALOG_ACTION_WRITERS

// TOMBSTONE (wave 159 resume, lane 159A0b): the hand-typed COMMAND_CENTER_APPROVER_TYPES mirror that stood here is gone. The
// buttons and the Command Center decision door (app/actions/command-center.ts requireApprover) now read the SAME constant,
// AGENT_ACTION_APPROVER_USER_TYPES (lib/auth/resolve-user-role.ts), so an offered button is never one the writer always
// refuses — by construction rather than by a guard comparing two copies. Survivor: lib/auth/resolve-user-role.ts
// AGENT_ACTION_APPROVER_USER_TYPES.

export interface CatalogDecision { source: string; what: string; at: string | null; by: string | null; outcome: string | null; reason: string | null
  /** WAVE 159 (159K2): the decision in words — who (a manager's name or a person's), what and how it ended; never a key or an id. */
  summary?: string }
export interface CatalogNextAction {
  manager: string | null
  /** WAVE 159 (159K2): the manager's English name (MANAGERS) — the key is never shown to a person. */
  managerLabel?: string | null
  /** WAVE 159 (159K2): the next step in words (the stored action / signal key is never shown) */
  actionLabel?: string
  action: string; why: string | null; trigger: string | null; audience: string | null
  dueAt: string | null; status: string; ref: { table: string; id: string }
  /** a proposal the Command Center door can accept or decline */
  door: { queue: "marketing" | "asset" | "client_message"; actionId: string } | null
}
export interface CatalogQrLink { qrCodeId: string; slug: string | null; targetUrl: string | null; active: boolean; version: number | null; scans: number | null
  /** wave 155 (155J): where on the artifact the code sits (mint_context.artifact_slot) and the printed placement (mint_context.placement) — null when the minter recorded none. */
  slot?: string | null; placement?: string | null }
export interface CatalogDependency { kind: string; ref: string | null; satisfied: boolean; note: string }
export interface OfferedAction { kind: CatalogActionKind; label: string; writer: CatalogWriterId }
/** Where a waiting piece the viewer may approve is decided (lane AA): its story on this page (the Catalog's own Approve, through the
 *  door whose rule was asked), the Approvals page, or the video library (a video script's one door). */
export type CatalogDecisionPlace = "story" | "approvals" | "video_library"
/** May THIS seat approve this waiting piece — its door's own answer (lane AA): where it is decided, or why it is not the seat's. */
export type CatalogPieceDecision = { mine: true; places: CatalogDecisionPlace[]; basis: string } | { mine: false; reason: string }

export interface CatalogRow {
  key: string
  sourceType: string
  sourceId: string
  family: CatalogFamily
  tenantId: string
  creatorUserId: string | null
  creatorAgentId: string | null
  teamId: string | null
  visibility: string | null
  brandVoice: string | null
  audience: string | null
  title: string
  artifactType: string
  /** the ONE artifact vocabulary (CATALOG_ARTIFACTS) — what was made */
  artifact: CatalogArtifact
  /** the ONE channel vocabulary (CATALOG_CHANNELS) — how it reaches a person; never "video" (R9) */
  channels: CatalogChannel[]
  /** platform-specific variants of a channel (e.g. instagram on social) */
  channelVariants: string[]
  /** the source's own delivery words, verbatim (a writer that takes them back — publishPodcastEpisode — gets these) */
  rawChannels: string[]
  format: string | null
  mime: string | null
  language: string | null
  contentTopicId: string | null
  transactionId: string | null
  eventId: string | null
  persona: string | null
  version: string | null
  expiresAt: string | null
  /** R4: the Lead this piece was made for / sent to — ONLY for a lead-desk seat in scope; "restricted" for every other
   *  seat whether or not a link exists (no oracle, PRIV-004). A converted Lead names its Contact as the ONE
   *  communication owner (lineage, never two owners). */
  leadLink: { leadIds: string[]; relation: "made_for" | "sent_to" | "converted_to_contact"; communicationOwner: "lead_desk" | "contact"; convertedContactId: string | null } | null
  leadLinkVisibility: "shown" | "restricted" | "none"
  /** how a person opens / previews it: a private object only through the docref door (documentOpenHref), else the in-app page */
  openHref: string | null
  /** R7: the five separate authorities for this piece and whether THIS viewer holds each (marketing_assets only) */
  approvals: Array<{ authority: MarketingAuthority; label: string; ok: boolean; why: string }> | null
  /** an approved version that was edited since: its approval is RE-OPENED (fingerprint changed) */
  approvalReopened: boolean
  /** WAVE 159 round QZ pass 12 (lane AA): may THIS seat approve this waiting piece, and where — the answer of its OWN door's rule
   *  (catalogPieceDecision). Null / absent: the piece is not waiting, or no rule of its door is asked on this screen (the Studio then
   *  reads the Approvals page's own list). */
  decision?: CatalogPieceDecision | null
  status: CatalogStatus
  statusLabel: string
  rawStatus: string | null
  preview: string | null
  thumbnailUrl: string | null
  scheduledAt: string | null
  createdAt: string | null
  campaign: { id: string; name: string | null } | null
  /** WAVE 158 (158I, W158-11): the typed campaign purpose (lib/providers/dispatch.ts CAMPAIGN_PURPOSES) — from the send's own ledger
   *  row (detail.campaign_purpose, written by the dispatch sink) or the source; null = the record states none (never guessed). */
  campaignPurpose: CampaignPurpose | null
  /** WAVE 159 (159S): set when this row is a Design Studio design — the Command Center offers "Edit design" on it */
  design?: { revision: number } | null
  recipientContactId: string | null
  listingId: string | null
  topics: Array<{ id: string; title: string | null }>
  origin: { table: string; id: string } | null
  rights: unknown
  rightsVerdict: string | null
  dependencies: CatalogDependency[]
  destinationUrls: string[]
  qrLinks: CatalogQrLink[]
  receipts: Array<{ kind: string; ref: string | null; at: string | null }>
  providerCostUsd: number | null
  providerCostVisibility: "shown" | "restricted" | "unknown"
  engagement: Record<string, number> | null
  attributedResults: Record<string, number> | null
  /** a playable render handed from the Asset Manager to the Campaign Orchestrator (video only; null = not a video) */
  sendable: boolean | null
  lastDecision: CatalogDecision | null
  nextAction: CatalogNextAction | null
  /** WAVE 159 (159K2, G159-13): the arbiter's latest recorded decision about the person this piece is for, in words — null when
   *  no decision is on record (the UI then says so; it never invents a follow-up). */
  arbiterChoice: CatalogArbiterChoice | null
  link: string | null
  secured: boolean
  actions: OfferedAction[]
  blocked: Array<{ kind: CatalogActionKind; reason: string }>
  /** WAVE 159 (159K2): where it stands in the delivery lifecycle, with the receipt that says so (catalogLifecycle). */
  lifecycle: CatalogLifecycle
  /** WAVE 159 (159K2): how a person previews it — a video plays, a PDF opens, or the reason it cannot (describeCatalogMedia). */
  media: CatalogMedia
  /** WAVE 159 (159K2): the maker's name from the tenant's own seat rows; null when the record names no maker or it is unreadable. */
  creatorName: string | null
  /** WAVE 159 (159K2): the artifact and its channels in words (CATALOG_ARTIFACT_LABEL / describeChannels). */
  artifactLabel: string
  channelLabels: string[]
  /** WAVE 159 (159K2): the campaign purpose in words (CAMPAIGN_PURPOSE_LABEL); null when the record states none. */
  campaignPurposeLabel: string | null
}

export interface CatalogFilters {
  sourceType?: string | null
  sourceId?: string | null
  search?: string | null
  status?: CatalogStatus | null
  channel?: string | null
  family?: CatalogFamily | null
  campaignId?: string | null
  contactId?: string | null
  topicId?: string | null
  creatorUserId?: string | null
  hasResult?: boolean | null
  artifact?: CatalogArtifact | null
  /** a lead-desk seat only — anyone else asking by Lead is refused (PRIV-004) */
  leadId?: string | null
  perSourceLimit?: number
}

export interface CatalogRead { ok: boolean; rows: CatalogRow[]; scopeLabel: string; refusal: string | null; unreadable: Array<{ table: string; error: string }>; perSourceLimit: number }

const chunk = <T,>(xs: T[], size = 100): T[][] => { const out: T[][] = []; for (let i = 0; i < xs.length; i += size) out.push(xs.slice(i, i + size)); return out }
const uniq = (xs: Array<string | null | undefined>): string[] => [...new Set(xs.filter((x): x is string => !!x))]

async function readIn(db: Db, table: string, cols: string, brokerageId: string, col: string, ids: string[], extra?: (q: any) => any): Promise<{ rows: Row[]; error: string | null }> {
  const rows: Row[] = []
  for (const part of chunk(ids)) {
    let q: any = db.from(table).select(cols).eq("brokerage_id", brokerageId).in(col, part)
    if (extra) q = extra(q)
    const { data, error } = await q
    if (error) return { rows, error: error.message }
    rows.push(...((data ?? []) as Row[]))
  }
  return { rows, error: null }
}

/** THE ONE READER. Tenant from the viewer (resolved from the session by the caller); scope from the egress resolver. */
export async function readContentCatalog(db: Db, viewer: CatalogViewer, filters: CatalogFilters = {}): Promise<CatalogRead> {
  const B = viewer.brokerageId
  const perSourceLimit = Math.min(Math.max(filters.perSourceLimit ?? 60, 1), 200)
  const unreadable: Array<{ table: string; error: string }> = []
  const tenantWide = viewer.memberUserIds === null
  const base: Array<{ src: CatalogSource; r: Row; m: Mapped }> = []

  // PRIV-004: asking the catalog BY LEAD is a lead-desk act — anyone else is refused, never shown an empty-but-answered list.
  if (filters.leadId && !viewer.leadScope) {
    return { ok: false, rows: [], scopeLabel: viewer.scopeLabel, refusal: "Leads belong to the brokerage — searching content by Lead is for the lead desk. Your own content is searchable by Contact.", unreadable, perSourceLimit }
  }
  const ASSIGN_CAP = 200 // an or-filter list is bounded; a TC / compliance officer past it under-reports (blind spot, stated)
  const assignedContacts = viewer.assignedContactIds.slice(0, ASSIGN_CAP)
  const assignedDeals = viewer.assignedTransactionIds.slice(0, ASSIGN_CAP)
  /** The scope terms (or-filter) a non-tenant-wide viewer reads a source through; [] = nothing visible. */
  const scopeTerms = async (src: CatalogSource): Promise<string[]> => {
    const terms: string[] = []
    if (src.owner) {
      const ids = src.owner.kind === "agent" ? viewer.memberAgentIds ?? [] : viewer.memberUserIds ?? []
      if (ids.length) terms.push(`${src.owner.column}.in.(${ids.join(",")})`)
    } else if (src.parent) {
      const ids = src.parent.kind === "agent" ? viewer.memberAgentIds ?? [] : viewer.memberUserIds ?? []
      if (ids.length) {
        const { data, error } = await db.from(src.parent.table).select("id").eq("brokerage_id", B).in(src.parent.ownerColumn, ids).limit(500)
        if (error) { unreadable.push({ table: src.parent.table, error: error.message }); return [] }
        const pids = ((data ?? []) as Row[]).map((x) => String(x.id))
        if (pids.length) terms.push(`${src.parent.fk}.in.(${pids.join(",")})`)
      }
    } else if (src.ownerless !== "tenant_shared") return []
    else return ["__all__"]
    if (src.visibilityColumn) terms.push(`${src.visibilityColumn}.eq.brokerage`)
    if (src.teamColumn && viewer.teamIds.length) terms.push(`${src.teamColumn}.in.(${viewer.teamIds.join(",")})`)
    // R7: an ASSIGNED compliance officer / TC sees the marketing of their assigned contacts and deals (assignment, not role)
    if (src.contactColumn && assignedContacts.length) terms.push(`${src.contactColumn}.in.(${assignedContacts.join(",")})`)
    if (src.transactionColumn && assignedDeals.length) terms.push(`${src.transactionColumn}.in.(${assignedDeals.join(",")})`)
    return terms
  }

  const derivedSources: CatalogSource[] = []
  for (const src of CONTENT_CATALOG_SOURCES) {
    if (filters.sourceType && filters.sourceType !== src.table) continue
    if (filters.family && filters.family !== src.family) continue
    if (src.derived) { derivedSources.push(src); continue }
    let q: any = db.from(src.table).select(src.columns.join(", ")).eq("brokerage_id", B)
    if (!tenantWide) {
      const terms = await scopeTerms(src)
      if (!terms.length) continue
      if (terms[0] !== "__all__") q = q.or(terms.join(","))
    }
    if (filters.sourceId) q = q.eq("id", filters.sourceId)
    if (filters.campaignId) { if (!src.campaignColumn) continue; q = q.eq(src.campaignColumn, filters.campaignId) }
    if (filters.contactId) { if (!src.contactColumn) continue; q = q.eq(src.contactColumn, filters.contactId) }
    const { data, error } = await q.order(src.orderColumn, { ascending: false }).limit(perSourceLimit)
    if (error) { unreadable.push({ table: src.table, error: error.message }); continue }
    for (const r of (data ?? []) as Row[]) base.push({ src, r, m: src.map(r) })
  }
  // DERIVED rows (a persona variant of a master): visible exactly when the master is — the master re-checked under the
  // same scope terms, so a variant never shows a master the viewer cannot see.
  for (const src of derivedSources) {
    const d = src.derived!
    let q: any = db.from(src.table).select(src.columns.join(", ")).eq("brokerage_id", B)
    if (filters.sourceId) q = q.eq("id", filters.sourceId)
    if (filters.campaignId || filters.contactId) continue
    const { data, error } = await q.order(src.orderColumn, { ascending: false }).limit(perSourceLimit)
    if (error) { unreadable.push({ table: src.table, error: error.message }); continue }
    const cand = (data ?? []) as Row[]
    const visible = new Set<string>()
    if (tenantWide) for (const r of cand) visible.add(String(r.id))
    else {
      const byTable = new Map<string, string[]>()
      for (const r of cand) { const t = d.typeToTable[String(r[d.typeColumn])]; if (t && r[d.idColumn]) byTable.set(t, [...(byTable.get(t) ?? []), String(r[d.idColumn])]) }
      for (const [t, ids] of byTable) {
        const master = CONTENT_CATALOG_SOURCES.find((x) => x.table === t)
        if (!master) continue
        const terms = await scopeTerms(master)
        if (!terms.length) continue
        let mq: any = db.from(t).select("id").eq("brokerage_id", B).in("id", uniq(ids))
        if (terms[0] !== "__all__") mq = mq.or(terms.join(","))
        const { data: ms, error: me } = await mq
        if (me) { unreadable.push({ table: t, error: me.message }); continue }
        const ok = new Set(((ms ?? []) as Row[]).map((x) => String(x.id)))
        for (const r of cand) if (d.typeToTable[String(r[d.typeColumn])] === t && ok.has(String(r[d.idColumn]))) visible.add(String(r.id))
      }
    }
    for (const r of cand) if (visible.has(String(r.id))) {
      const m = src.map(r)
      const t = d.typeToTable[String(r[d.typeColumn])]
      base.push({ src, r, m: { ...m, origin: t && s(r[d.idColumn]) ? { table: t, id: String(r[d.idColumn]) } : m.origin ?? null } })
    }
  }

  const idsOf = (table: string) => base.filter((b) => b.src.table === table).map((b) => String(b.r.id))
  const allIds = uniq(base.map((b) => String(b.r.id)))

  // ── topics: content_topic_uses + marketing_assets.source_table — the provenance that already exists ──
  const topicByAsset = new Map<string, Set<string>>()
  const linkTopic = (table: string, id: string, topicId: string) => { const k = `${table}:${id}`; if (!topicByAsset.has(k)) topicByAsset.set(k, new Set()); topicByAsset.get(k)!.add(topicId) }
  if (allIds.length) {
    const uses = await readIn(db, "content_topic_uses", "topic_id, asset_id, asset_type", B, "asset_id", allIds)
    if (uses.error) unreadable.push({ table: "content_topic_uses", error: uses.error })
    for (const u of uses.rows) { const t = TOPIC_USE_ASSET_TABLE[String(u.asset_type)]; if (t && u.topic_id && u.asset_id) linkTopic(t, String(u.asset_id), String(u.topic_id)) }
  }
  for (const b of base) if (b.src.table === "marketing_assets" && b.r.source_table === "content_topic_bank" && s(b.r.source_id)) linkTopic("marketing_assets", String(b.r.id), b.r.source_id)
  for (const b of base) if (b.src.table === "content_topic_bank") linkTopic("content_topic_bank", String(b.r.id), String(b.r.id))
  // wave 155: a source that carries its topic directly (content_ideas.topic_id) joins the same provenance
  for (const b of base) if (b.src.table !== "content_topic_bank" && b.src.table !== "marketing_assets" && b.m.contentTopicId) linkTopic(b.src.table, String(b.r.id), b.m.contentTopicId)
  const topicIds = uniq([...topicByAsset.values()].flatMap((x) => [...x]))
  const topicTitle = new Map<string, string | null>(base.filter((b) => b.src.table === "content_topic_bank").map((b) => [String(b.r.id), s(b.r.topic_title)]))
  const missingTopics = topicIds.filter((t) => !topicTitle.has(t))
  if (missingTopics.length) {
    const t = await readIn(db, "content_topic_bank", "id, topic_title", B, "id", missingTopics)
    if (t.error) unreadable.push({ table: "content_topic_bank", error: t.error })
    for (const x of t.rows) topicTitle.set(String(x.id), s(x.topic_title))
  }

  // ── campaigns, attributed results ──
  const campaignIds = uniq(base.map((b) => b.m.campaignId))
  const campaignName = new Map<string, string | null>()
  const roiByCampaign = new Map<string, Record<string, number> | null>()
  if (campaignIds.length) {
    const c = await readIn(db, "marketing_campaigns", "id, campaign_name", B, "id", campaignIds)
    if (c.error) unreadable.push({ table: "marketing_campaigns", error: c.error })
    for (const x of c.rows) campaignName.set(String(x.id), s(x.campaign_name))
    const roi = await readIn(db, "campaign_roi", "marketing_campaign_id, total_leads, qualified_leads, total_conversions, total_revenue, roi_percentage", B, "marketing_campaign_id", campaignIds)
    if (roi.error) unreadable.push({ table: "campaign_roi", error: roi.error })
    for (const x of roi.rows) roiByCampaign.set(String(x.marketing_campaign_id), metrics({ leads: x.total_leads, qualified_leads: x.qualified_leads, conversions: x.total_conversions, revenue: x.total_revenue, roi_percentage: x.roi_percentage }))
  }

  // ── QR links: marketing_asset_qr_links + direct_mail_campaigns.qr_code_id + the qr row itself ──
  const qrByAsset = new Map<string, string[]>()
  const assetIds = idsOf("marketing_assets")
  if (assetIds.length) {
    const l = await readIn(db, "marketing_asset_qr_links", "marketing_asset_id, qr_code_id", B, "marketing_asset_id", assetIds)
    if (l.error) unreadable.push({ table: "marketing_asset_qr_links", error: l.error })
    for (const x of l.rows) qrByAsset.set(`marketing_assets:${x.marketing_asset_id}`, [...(qrByAsset.get(`marketing_assets:${x.marketing_asset_id}`) ?? []), String(x.qr_code_id)])
  }
  for (const b of base) if (b.m.qrCodeId) qrByAsset.set(`${b.src.table}:${b.r.id}`, uniq([...(qrByAsset.get(`${b.src.table}:${b.r.id}`) ?? []), b.m.qrCodeId]))
  // wave 155 (lane 155J — carries lane 155E request 5): NO source row carries a qr_code_id for blogs, newsletters, podcasts,
  // presentations … — the ONE minter (lib/marketing/tracked-qr.ts resolveArtifactQrSlot) records the artifact ON THE CODE:
  // qr_codes.mint_context->>source_table / ->>asset_id (artifact_slot names the slot). Read back by that lineage, tenant-pinned,
  // and joined to the row whose table matches — never by id alone (two tables can share an id space). mint_context.lead_id
  // is NOT projected here (it reaches LEAD_DESK_USER_TYPES only, through the lead link below).
  const qrRow = new Map<string, Row>()
  if (allIds.length) {
    const minted = await readIn(db, "qr_codes", "id, slug, target_url, is_active, retired_at, expires_at, destination_history, scan_count, mint_context", B, "mint_context->>asset_id", allIds)
    if (minted.error) unreadable.push({ table: "qr_codes (artifact lineage)", error: minted.error })
    const baseKeys = new Set(base.map((b) => `${b.src.table}:${b.r.id}`))
    for (const x of minted.rows) {
      const mc = (x.mint_context && typeof x.mint_context === "object" ? x.mint_context : {}) as Record<string, unknown>
      const k = `${s(mc.source_table) ?? ""}:${s(mc.asset_id) ?? ""}`
      if (!baseKeys.has(k)) continue
      qrByAsset.set(k, uniq([...(qrByAsset.get(k) ?? []), String(x.id)]))
      qrRow.set(String(x.id), x)
    }
  }
  const qrIds = uniq([...qrByAsset.values()].flat()).filter((id) => !qrRow.has(id))
  if (qrIds.length) {
    const q = await readIn(db, "qr_codes", "id, slug, target_url, is_active, retired_at, expires_at, destination_history, scan_count, mint_context", B, "id", qrIds)
    if (q.error) unreadable.push({ table: "qr_codes", error: q.error })
    for (const x of q.rows) qrRow.set(String(x.id), x)
  }

  // ── decisions + proposals: manager_signals, the action ledger, client-message proposals, manager action queues ──
  const signals = allIds.length ? await readIn(db, "manager_signals", "id, from_manager, to_manager, signal_type, message, entity_id, status, consumed_action, consumed_at, created_at, payload", B, "entity_id", allIds) : { rows: [], error: null }
  if (signals.error) unreadable.push({ table: "manager_signals", error: signals.error })
  const ledger = allIds.length ? await readIn(db, "agent_action_ledger", "subject_id, action, status, outcome, reason_code, actor_manager_key, actor_user_id, provider, cost_usd, created_at, detail", B, "subject_id", allIds) : { rows: [], error: null }
  if (ledger.error) unreadable.push({ table: "agent_action_ledger", error: ledger.error })
  const messages = allIds.length ? await readIn(db, "agent_client_messages", "id, entity_id, status, channel, audience, rationale, proposed_at, recipient_contact_id, recipient_lead_id", B, "entity_id", allIds) : { rows: [], error: null }
  if (messages.error) unreadable.push({ table: "agent_client_messages", error: messages.error })
  // WAVE 159 (159K2, G159-13): the ARBITER's decisions about the PERSON a piece is for — the decision rows the one door
  // (lib/ai-isa/followup-arbiter.ts arbitratePlannedTouch) ledgers with the subject = that contact. Only rows that carry the
  // next-action record (next_action/v1) or a no-lawful-channel halt are decisions here; nothing is inferred from anything else.
  const personIds = uniq(base.map((b) => b.m.contactId))
  const personDecisions = personIds.length ? await readIn(db, "agent_action_ledger", "subject_id, action, created_at, detail", B, "subject_id", personIds) : { rows: [], error: null }
  if (personDecisions.error) unreadable.push({ table: "agent_action_ledger (decisions about the person)", error: personDecisions.error })
  const decisionByPerson = new Map<string, Row>()
  for (const d of [...personDecisions.rows].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))) {
    const det = d.detail as Row | null
    if (!det || !((det.next_action as Row | undefined)?.contract === "next_action/v1" || (det.halt as Row | undefined)?.reason === "no_lawful_channel")) continue
    if (!decisionByPerson.has(String(d.subject_id))) decisionByPerson.set(String(d.subject_id), d)
  }
  const proposals: Array<{ table: "marketing_agent_actions" | "asset_manager_actions"; queue: "marketing" | "asset"; manager: string; row: Row }> = []
  for (const [table, queue, manager] of [["marketing_agent_actions", "marketing", "marketing_agent"], ["asset_manager_actions", "asset", "asset_manager"]] as const) {
    const { data, error } = await db.from(table).select("id, action_type, action_input, rationale, status, proposed_at").eq("brokerage_id", B).eq("status", "proposed").order("proposed_at", { ascending: false }).limit(200)
    if (error) { unreadable.push({ table, error: error.message }); continue }
    for (const row of (data ?? []) as Row[]) proposals.push({ table, queue, manager, row })
  }
  const proposalFor = (id: string) => proposals.find((p) => p.row.action_input && typeof p.row.action_input === "object" && Object.values(p.row.action_input as Row).some((v) => v === id))
  const publishLog = idsOf("social_posts").length ? await readIn(db, "social_publish_log", "social_post_id, publish_status, external_post_id, published_at, error_message, created_at", B, "social_post_id", idsOf("social_posts")) : { rows: [], error: null }
  if (publishLog.error) unreadable.push({ table: "social_publish_log", error: publishLog.error })

  // ── secured documents: the existing deal-access predicate decides; a refusal or an unreadable check hides the row ──
  const dealRead = new Map<string, boolean>()
  const txIds = uniq(base.filter((b) => b.m.secured && b.m.transactionId).map((b) => b.m.transactionId)).slice(0, 25)
  if (txIds.length) {
    const { loadDealWorkAccess } = await import("@/lib/auth/deal-work-ownership")
    for (const tx of txIds) {
      const a = await loadDealWorkAccess(db as any, { userId: viewer.userId, brokerageId: B, userType: viewer.userType, transactionId: tx })
      dealRead.set(tx, a.ok && a.access.capabilities.read)
    }
  }
  const needsRights = base.some((b) => b.src.table === "marketing_assets")
  const rightsVerdict = needsRights ? (await import("@/lib/kernel/media-intelligence")).rightsVerdict : null

  // ── R4 THE LEAD LINK — from EXISTING relationships only (no lead_id column added anywhere):
  //    direct_mail_campaigns.lead_id · campaign_bundle_dispatches.lead_id · agent_client_messages.recipient_lead_id (the
  //    message names the artifact it carried: entity_id) · a Contact that a Lead CONVERTED into (leads.contact_id).
  //    Read ONLY for a lead-desk seat; the lead row's own agent_id is scoped with the ONE rule (leadRowInScope). ──
  const leadByKey = new Map<string, Set<string>>()
  const addLead = (k: string, leadId: string | null | undefined) => { if (!leadId) return; if (!leadByKey.has(k)) leadByKey.set(k, new Set()); leadByKey.get(k)!.add(leadId) }
  const leadRows = new Map<string, Row>()
  const leadsByContact = new Map<string, string[]>()
  if (viewer.leadScope) {
    for (const b of base) addLead(`${b.src.table}:${b.r.id}`, b.m.leadId ?? null)
    for (const msg of messages.rows) if (msg.entity_id && msg.recipient_lead_id) for (const b of base) if (String(b.r.id) === String(msg.entity_id)) addLead(`${b.src.table}:${b.r.id}`, String(msg.recipient_lead_id))
    const contactIds = uniq(base.map((b) => b.m.contactId))
    const ids = uniq([...leadByKey.values()].flatMap((x) => [...x]))
    const byId = ids.length ? await readIn(db, "leads", "id, agent_id, brokerage_id, contact_id, converted_at", B, "id", ids) : { rows: [], error: null }
    const byContact = contactIds.length ? await readIn(db, "leads", "id, agent_id, brokerage_id, contact_id, converted_at", B, "contact_id", contactIds) : { rows: [], error: null }
    if (byId.error) unreadable.push({ table: "leads", error: byId.error })
    if (byContact.error) unreadable.push({ table: "leads", error: byContact.error })
    const { leadRowInScope } = await import("@/lib/auth/lead-visibility")
    for (const l of [...byId.rows, ...byContact.rows]) if (leadRowInScope(viewer.leadScope as any, { brokerage_id: l.brokerage_id, agent_id: l.agent_id })) leadRows.set(String(l.id), l)
    for (const l of byContact.rows) if (leadRows.has(String(l.id)) && l.contact_id) leadsByContact.set(String(l.contact_id), [...(leadsByContact.get(String(l.contact_id)) ?? []), String(l.id)])
  }

  // ── R7 APPROVAL SCOPE for the pieces the marketing approver rule decides (marketing_assets): owner office + teams ──
  const ownerOffice = new Map<string, string | null>()
  const ownerTeams = new Map<string, string[]>()
  const assetOwners = uniq(base.filter((b) => b.src.table === "marketing_assets").map((b) => s(b.r.agent_user_id)))
  if (assetOwners.length && viewer.approver && !viewer.approver.refusal) {
    const us = await readIn(db, "users", "id, location_id", B, "id", assetOwners)
    const ags = await readIn(db, "agents", "id, user_id", B, "user_id", assetOwners)
    if (us.error || ags.error) unreadable.push({ table: "users/agents (approval scope)", error: us.error ?? ags.error ?? "" })
    for (const u of us.rows) ownerOffice.set(String(u.id), s(u.location_id))
    const agentToUser = new Map(ags.rows.map((a) => [String(a.id), String(a.user_id)]))
    const tms = agentToUser.size ? await readIn(db, "team_members", "agent_id, team_id, is_active", B, "agent_id", [...agentToUser.keys()]) : { rows: [], error: null }
    if (tms.error) unreadable.push({ table: "team_members", error: tms.error })
    for (const t of tms.rows) if (t.is_active !== false && t.team_id) { const u = agentToUser.get(String(t.agent_id)); if (u) ownerTeams.set(u, [...(ownerTeams.get(u) ?? []), String(t.team_id)]) }
  }

  // ── WAVE 159 (159K2): the MAKER's name, from this tenant's own seat rows (users by id; agents → users) — a row the viewer
  // already sees names its maker in words, never an id. An unreadable seat read leaves the name null ("unknown") and is named.
  const creatorName = new Map<string, string>()
  const agentUser = new Map<string, string>()
  // round QZ pass 7 (lane UC): a row that records no maker of its own takes its PARENT's maker where the source names one
  // (`parent.maker` — an ad creative written inside its campaign was made by whoever made the campaign). One read per parent table,
  // tenant-pinned; an unreadable one leaves the maker null ("unknown") and is named, never guessed.
  const byParentTable = new Map<string, { src: CatalogSource; items: typeof base }>()
  for (const b of base) {
    const pm = b.src.parent?.maker
    if (!pm || b.m.creatorUserId || b.m.creatorAgentId || (pm.unlessSet && s(b.r[pm.unlessSet])) || !s(b.r[b.src.parent!.fk])) continue
    const g = byParentTable.get(b.src.parent!.table) ?? { src: b.src, items: [] }
    g.items.push(b)
    byParentTable.set(b.src.parent!.table, g)
  }
  for (const [table, g] of byParentTable) {
    const p = g.src.parent!, col = p.maker!.column
    const pr = await readIn(db, table, `id, ${col}`, B, "id", uniq(g.items.map((b) => s(b.r[p.fk]))))
    if (pr.error) { unreadable.push({ table: `${table} (who made it)`, error: pr.error }); continue }
    const makerOf = new Map(pr.rows.map((x) => [String(x.id), s(x[col])] as const))
    for (const b of g.items) b.m.creatorUserId = makerOf.get(String(b.r[p.fk])) ?? null
  }
  const makerAgents = uniq(base.map((b) => b.m.creatorAgentId))
  if (makerAgents.length) {
    const ag = await readIn(db, "agents", "id, user_id", B, "id", makerAgents)
    if (ag.error) unreadable.push({ table: "agents (who made it)", error: ag.error })
    for (const a of ag.rows) if (a.user_id) agentUser.set(String(a.id), String(a.user_id))
  }
  const makerUsers = uniq([...base.map((b) => b.m.creatorUserId), ...agentUser.values()])
  if (makerUsers.length) {
    const us = await readIn(db, "users", "id, first_name, last_name", B, "id", makerUsers)
    if (us.error) unreadable.push({ table: "users (who made it)", error: us.error })
    for (const u of us.rows) { const nm = [s(u.first_name), s(u.last_name)].filter(Boolean).join(" "); if (nm) creatorName.set(String(u.id), nm) }
  }
  const nameOfMaker = (m: Mapped): string | null => (m.creatorUserId ? creatorName.get(m.creatorUserId) : undefined) ?? (m.creatorAgentId && agentUser.get(m.creatorAgentId) ? creatorName.get(agentUser.get(m.creatorAgentId)!) : undefined) ?? null
  /** one clock per read: "scheduled" means after THIS moment for every row of the same answer */
  const readAt = new Date().toISOString()
  /** who decided, in words: a manager by its registry name, a maker by name, any other seat without its id */
  const isManagerKey = (k: string) => k in (MANAGERS as Record<string, unknown>) || k in (PLATFORM_MANAGERS as Record<string, unknown>)
  const decisionSummary = (d: CatalogDecision): string => {
    const who = !d.by ? null : isManagerKey(d.by) ? managerLabelOf(d.by) : creatorName.get(d.by) ?? (humanizeKey(d.by) === "unknown" ? "a person in your workspace" : humanizeKey(d.by))
    const day = fmtDay(d.at)
    return `${LEDGER_ACTION_WORDS[d.what] ?? humanizeKey(d.what)}${d.outcome ? ` — ${humanizeKey(d.outcome).toLowerCase()}` : ""}${who ? `, by ${who}` : ""}${day ? `, ${day}` : ""}`
  }

  // OI-P7-3 (wave 159 round QZ pass 11, lane YF): WHO MAY DECIDE each waiting marketing piece is THE ONE function the Command
  // Center card and the Approvals page ask (decideContentPieceApproval), asked here per piece, approve and reject apart, so the
  // story offers Approve exactly when the door it writes to would admit this seat — no role list of the Studio's own. READ ONLY.
  // At most CATALOG_PIECE_DECISION_CAP pieces are asked (five at a time); a piece past it, or a check that throws, offers nothing
  // and says why (fail closed).
  const pieceDecisions = new Map<string, { approve: ContentPieceDecision; reject: ContentPieceDecision }>()
  const askable = base.filter(({ src, m }) => !!CATALOG_PIECE_KIND[src.table] && (m.status === "awaiting_approval" || (src.table === "direct_mail_campaigns" && m.status === "draft"))).slice(0, CATALOG_PIECE_DECISION_CAP)
  for (let i = 0; i < askable.length; i += 5) {
    await Promise.all(askable.slice(i, i + 5).map(async ({ src, r }) => {
      const kind = CATALOG_PIECE_KIND[src.table] as ContentPieceKind
      const ask = (decision: "approve" | "reject"): Promise<ContentPieceDecision> =>
        decideContentPieceApproval({ brokerageId: B, viewer: { userId: viewer.userId, userType: viewer.userType }, kind, id: String(r.id), decision, client: db as never })
          .catch(() => ({ ok: false as const, reason: "who may decide this could not be checked — nothing is offered until it can" }))
      const [approve, reject] = await Promise.all([ask("approve"), ask("reject")])
      pieceDecisions.set(`${src.table}:${String(r.id)}`, { approve, reject })
    }))
  }
  // LANE AA (wave 159 round QZ pass 12 — the owner, 2026-12-26: "an agent can approve their video script"; the card said "2 are
  // yours to decide" to the agent whose three waiting pieces were all theirs): a waiting VIDEO SCRIPT asks the video library's one
  // decision (decideVideoScriptApproval — that door's reach rule, role gate and writer rule, over the hard fair-housing finding the
  // one finder reads), so the card counts it exactly as its door decides it. READ ONLY; the same cap, five at a time. A check that
  // cannot run (the finder does not load, or the rule throws) leaves the script unanswered — claimed for nobody (fail closed).
  const scriptDecisions = new Map<string, VideoScriptDecision>()
  const waitingScripts = base.filter(({ src, m }) => src.table === "video_scripts_library" && m.status === "awaiting_approval").slice(0, CATALOG_PIECE_DECISION_CAP)
  if (waitingScripts.length) {
    // the finder bound BY NAME (a read of the module's one pure function, never the module's writers)
    const finder = await (async () => {
      try { const { scriptHardFairHousingFlags } = await import("@/lib/video/script-compliance"); return scriptHardFairHousingFlags } catch { return null }
    })()
    for (let i = 0; finder && i < waitingScripts.length; i += 5) {
      await Promise.all(waitingScripts.slice(i, i + 5).map(async ({ r }) => {
        try {
          const d = await decideVideoScriptApproval(db as never, {
            brokerageId: B, viewer: { userId: viewer.userId, userType: viewer.userType },
            script: { agentId: s(r.agent_id), createdBy: s(r.created_by) }, hardFairHousingFlags: finder(String(r.script_content ?? "")), decision: "approve",
          })
          scriptDecisions.set(`video_scripts_library:${String(r.id)}`, d)
        } catch { /* unanswered: the piece is claimed for nobody */ }
      }))
    }
  }

  const rows: CatalogRow[] = []
  const searchAlso = new Map<string, string>()
  for (const { src, r, m } of base) {
    const id = String(r.id)
    const key = `${src.table}:${id}`
    if (m.secured && (!m.transactionId || !dealRead.get(m.transactionId))) {
      // a non-deal document stays visible only to its own agent's scope (already applied); a deal document needs read access
      if (m.transactionId) continue
    }
    const topics = [...(topicByAsset.get(key) ?? [])].map((t) => ({ id: t, title: topicTitle.get(t) ?? null }))
    const qrLinks: CatalogQrLink[] = (qrByAsset.get(key) ?? []).map((qid) => {
      const q = qrRow.get(qid)
      return { qrCodeId: qid, slug: s(q?.slug), targetUrl: s(q?.target_url), active: !!q && q.is_active !== false && !q.retired_at && !(s(q.expires_at) && q.expires_at < new Date().toISOString()),
        version: Array.isArray(q?.destination_history) ? q!.destination_history.length || 1 : q ? 1 : null, scans: n(q?.scan_count),
        slot: s(q?.mint_context?.artifact_slot), placement: s(q?.mint_context?.placement) }
    })
    const mySignals = signals.rows.filter((x) => String(x.entity_id) === id).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
    const myLedger = ledger.rows.filter((x) => String(x.subject_id) === id).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
    const myMessages = messages.rows.filter((x) => String(x.entity_id) === id)
    const myLog = src.table === "social_posts" ? publishLog.rows.filter((x) => String(x.social_post_id) === id) : []

    // RIGHTS — the one judge; an asset that fails it is BLOCKED, whatever its approval says.
    let status = m.status
    let verdict: string | null = null
    if (src.table === "marketing_assets" && rightsVerdict && r.rights) {
      const v = rightsVerdict(r.rights, r.generation_model)
      verdict = v.ok ? "ok" : v.reason
      if (!v.ok && status !== "failed") status = "blocked_by_rights"
    }
    // a social post's publish log is its receipt; a failed log entry is a real failure
    if (myLog.some((x) => x.publish_status === "published" && s(x.external_post_id))) status = "posted"
    else if (myLog.length && myLog.every((x) => x.publish_status === "failed") && status === "queued") status = "failed"

    // R7 INHERITANCE / RE-OPEN: an approval stamped on a version (approveAsset) holds only while that version is what the
    // row says; a substantive edit since (any writer — e.g. the screenshot regen that replaces asset_url) RE-OPENS it.
    let approvalReopened = false
    let approvals: CatalogRow["approvals"] = null
    if (src.table === "marketing_assets") {
      // wave 155 (155J): THE one re-open rule (approval-authority.ts marketingApprovalReopened) — the same rule the send / publish
      // doors refuse on; a regen that reset the row to pending after a stamped approval reads re-opened too, not merely "pending".
      const reopen = marketingApprovalReopened(r, B)
      if (reopen.reopened && r.approval_status !== "rejected" && status !== "failed" && status !== "blocked_by_rights") { approvalReopened = true; status = "awaiting_approval" }
      if (viewer.approver) {
        const owner = s(r.agent_user_id)
        const scope: MarketingArtifactScope = {
          brokerageId: B, ownerUserId: owner, teamId: s(r.team_id), ownerLocationId: owner ? ownerOffice.get(owner) ?? null : null, ownerTeamIds: owner ? ownerTeams.get(owner) ?? [] : [],
          actsFor: r.visibility_scope === "brokerage" || r.visibility_scope === "multi_location" ? "brokerage" : r.visibility_scope === "team" && s(r.team_id) ? "team" : null,
          contactId: s(r.contact_id), transactionId: null, renderProven: !!s(r.asset_url) && r.regen_status !== "failed",
        }
        approvals = MARKETING_AUTHORITY_KEYS.map((a) => { const d = decideMarketingApproval(viewer.approver!, scope, a); return { authority: a, label: MARKETING_APPROVAL_AUTHORITIES[a].label, ok: d.ok, why: d.ok ? `you are the ${d.basis.join(" and the ")}` : d.reason } })
      }
    }

    const dependencies: CatalogDependency[] = []
    for (const ql of qrLinks) dependencies.push({ kind: "qr_destination", ref: ql.qrCodeId, satisfied: ql.active && !!ql.targetUrl, note: ql.active && ql.targetUrl ? `prints /qr/${ql.slug ?? "?"} → ${ql.targetUrl}` : "the QR code this piece prints is missing, paused, retired or has no destination" })
    let sendable: boolean | null = null
    if (src.family === "video" && src.table === "ai_video_projects") {
      const handoff = mySignals.find((x) => x.from_manager === "asset_manager" && x.to_manager === "campaign_orchestrator" && ["video_ready", "contact_outreach_ready", "lead_outreach_ready"].includes(String(x.signal_type)))
      sendable = !!m.playableUrl && !!handoff
      dependencies.push({ kind: "playable_render", ref: id, satisfied: !!m.playableUrl, note: m.playableUrl ? "the render finished and has a playable file" : status === "failed" ? "the render FAILED — nothing to send" : "the render has not produced a playable file" })
      dependencies.push({ kind: "asset_to_campaign_handoff", ref: handoff ? String(handoff.id) : null, satisfied: !!handoff, note: handoff ? `Asset Manager → Campaign Orchestrator: ${humanizeKey(String(handoff.signal_type)).toLowerCase()}` : "the Asset Manager has not handed this render to the Campaign Orchestrator" })
    }

    const led = myLedger[0]
    const sig = mySignals[0]
    const lastDecision: CatalogDecision | null = led
      ? { source: "agent_action_ledger", what: String(led.action), at: s(led.created_at), by: s(led.actor_manager_key) ?? s(led.actor_user_id), outcome: s(led.outcome) ?? s(led.status), reason: s(led.reason_code) }
      : sig ? { source: "manager_signals", what: String(sig.signal_type), at: s(sig.consumed_at) ?? s(sig.created_at), by: s(sig.from_manager), outcome: sig.status === "consumed" ? s(sig.consumed_action) ?? "consumed" : s(sig.status), reason: clip(sig.message, 160) }
      : null
    // THE ARBITER'S CHOICE: the decision about THIS piece when one is on record, else the latest about its person (said which).
    const pieceDecision = myLedger.find(isPieceDecision)
    // the topic loop's own row about THIS post (159K2 follow-up): a question, a trend or a measured winner that made it
    const topicDecision = pieceDecision ? null : myLedger.find(isTopicLoopDecision)
    const arbiterChoice: CatalogArbiterChoice | null = pieceDecision ? describeArbiterChoice(pieceDecision, "piece")
      : topicDecision ? describeTopicLoopDecision(topicDecision, "piece", status)
      : m.contactId && decisionByPerson.has(m.contactId) ? describeArbiterChoice(decisionByPerson.get(m.contactId)!, "person") : null
    if (lastDecision) {
      // the arbiter's own row reads as its choice in words, never as its ledger key ("followup decision send touch")
      const own = led && isPieceDecision(led) ? describeArbiterChoice(led, "piece") : led && isTopicLoopDecision(led) ? describeTopicLoopDecision(led, "piece", status) : null
      lastDecision.summary = own ? `${own.verb}${own.made ? ` · ${own.made}` : ""}, by ${managerLabelOf(s(led.actor_manager_key) ?? "ai_isa")}${fmtDay(lastDecision.at) ? `, ${fmtDay(lastDecision.at)}` : ""}` : decisionSummary(lastDecision)
    }
    const openMsg = myMessages.find((x) => x.status === "proposed")
    const prop = proposalFor(id)
    const openSig = mySignals.find((x) => x.status === "open")
    const nextAction: CatalogNextAction | null = openMsg
      ? { manager: "campaign_orchestrator", action: `propose personal ${s(openMsg.channel) ?? "message"}`, why: clip(openMsg.rationale, 200), trigger: sig ? String(sig.signal_type) : null, audience: s(openMsg.audience), dueAt: null, status: "proposed", ref: { table: "agent_client_messages", id: String(openMsg.id) }, door: { queue: "client_message", actionId: String(openMsg.id) } }
      : prop ? { manager: prop.manager, action: String(prop.row.action_type), why: clip(prop.row.rationale, 200), trigger: String(prop.row.action_type), audience: null, dueAt: null, status: "proposed", ref: { table: prop.table, id: String(prop.row.id) }, door: { queue: prop.queue, actionId: String(prop.row.id) } }
      : openSig ? { manager: s(openSig.to_manager), action: String(openSig.signal_type), why: clip(openSig.message, 200), trigger: String(openSig.signal_type), audience: null, dueAt: null, status: "open", ref: { table: "manager_signals", id: String(openSig.id) }, door: null }
      : m.scheduledAt && (status === "queued" || status === "ready") ? { manager: null, action: "scheduled delivery", why: null, trigger: "schedule", audience: null, dueAt: m.scheduledAt, status: "scheduled", ref: { table: src.table, id }, door: null }
      : null
    if (nextAction) { nextAction.managerLabel = managerLabelOf(nextAction.manager); nextAction.actionLabel = humanizeKey(nextAction.action) }

    const cost = m.costUsd ?? (led ? n(led.cost_usd) : null)
    // R4 lead link — a lead-desk seat in scope only; every other seat reads "restricted" whether or not a link exists
    let leadLink: CatalogRow["leadLink"] = null
    if (viewer.leadScope) {
      const direct = [...(leadByKey.get(key) ?? [])].filter((x) => leadRows.has(x))
      const viaContact = m.contactId ? (leadsByContact.get(m.contactId) ?? []) : []
      const all = uniq([...direct, ...viaContact])
      if (all.length) {
        const converted = all.map((x) => leadRows.get(x)!).find((l) => s(l.contact_id) || s(l.converted_at))
        const sentReceipt = src.table === "campaign_bundle_dispatches" || src.table === "agent_client_messages" || (src.table === "direct_mail_campaigns" && (status === "accepted" || status === "delivered"))
        leadLink = { leadIds: all, relation: converted ? "converted_to_contact" : sentReceipt ? "sent_to" : "made_for",
          // ONE communication owner: once converted, the Contact (and its agent) owns the conversation; the Lead is lineage
          communicationOwner: converted ? "contact" : "lead_desk", convertedContactId: converted ? s(converted.contact_id) : null }
      }
    }
    const delivery = toDeliveryChannels(m.channels)
    if (m.searchAlso) searchAlso.set(key, m.searchAlso)
    const row: CatalogRow = {
      key, sourceType: src.table, sourceId: id, family: src.family, tenantId: B,
      creatorUserId: m.creatorUserId ?? null, creatorAgentId: m.creatorAgentId ?? null, teamId: m.teamId ?? null, visibility: m.visibility ?? (src.owner ? "owner" : src.ownerless ?? (src.parent ? "parent_owner" : src.derived ? "master" : null)),
      brandVoice: m.brandVoice ?? null, audience: m.audience ?? null, title: m.title ?? "(untitled)", artifactType: m.artifactType,
      artifact: m.artifact, channels: delivery.channels, channelVariants: delivery.variants, rawChannels: m.channels, format: m.format ?? null, mime: m.mime ?? null, language: m.language ?? null,
      contentTopicId: m.contentTopicId ?? topics[0]?.id ?? null, transactionId: m.transactionId ?? null, eventId: m.eventId ?? null, persona: m.persona ?? null,
      version: m.version ?? null, expiresAt: m.expiresAt ?? null,
      leadLink, leadLinkVisibility: viewer.leadScope ? (leadLink ? "shown" : "none") : "restricted",
      // a private object (docref:// or a legacy signed URL) opens ONLY through the door; a public file or the in-app page passes through
      openHref: m.secured ? (m.link ?? null) : documentOpenHref(m.playableUrl ?? null) ?? m.link ?? null,
      approvals, approvalReopened, design: m.design ?? null,
      status, statusLabel: approvalReopened ? "Edited after approval — re-approval needed" : STATUS_LABEL[status], rawStatus: m.rawStatus, preview: m.preview ?? null, thumbnailUrl: documentOpenHref(m.thumbnailUrl ?? null), scheduledAt: m.scheduledAt ?? null,
      createdAt: s(r.created_at) ?? s(r[src.orderColumn]),
      campaign: m.campaignId ? { id: m.campaignId, name: campaignName.get(m.campaignId) ?? null } : null,
      campaignPurpose: (myLedger.map((x) => (x.detail as { campaign_purpose?: unknown } | null)?.campaign_purpose).find((v): v is CampaignPurpose => typeof v === "string" && v.length > 0) ?? m.campaignPurpose ?? null),
      recipientContactId: m.contactId ?? null, listingId: m.listingId ?? null, topics, origin: m.origin ?? null, rights: m.rights ?? null, rightsVerdict: verdict, dependencies,
      destinationUrls: m.destinationUrls ?? [], qrLinks,
      receipts: [...(m.receipts ?? []), ...myLog.filter((x) => s(x.external_post_id) || x.publish_status === "failed").map((x) => ({ kind: `publish_log:${x.publish_status}`, ref: s(x.external_post_id), at: s(x.published_at) ?? s(x.created_at) }))],
      providerCostUsd: viewer.seesProviderCost ? cost : null, providerCostVisibility: !viewer.seesProviderCost ? "restricted" : cost === null ? "unknown" : "shown",
      engagement: m.engagement ?? null, attributedResults: m.campaignId ? roiByCampaign.get(m.campaignId) ?? null : null,
      sendable, lastDecision, nextAction, link: m.link ?? null, secured: !!m.secured, actions: [], blocked: [],
      arbiterChoice,
      // WAVE 159 (159K2) — filled just below from the finished row (its receipts include the publish log above)
      lifecycle: { stage: "unknown", label: CATALOG_LIFECYCLE_LABEL.unknown, evidence: "" },
      media: describeCatalogMedia({ artifact: m.artifact, mime: m.mime ?? null, status, secured: !!m.secured, fileUrl: m.playableUrl ?? null, thumbnailUrl: m.thumbnailUrl ?? null, link: m.link ?? null }),
      creatorName: nameOfMaker(m), artifactLabel: CATALOG_ARTIFACT_LABEL[m.artifact] ?? humanizeKey(m.artifact), channelLabels: describeChannels(delivery.channels, delivery.variants),
      campaignPurposeLabel: null,
    }
    row.campaignPurposeLabel = row.campaignPurpose ? CAMPAIGN_PURPOSE_LABEL[row.campaignPurpose] ?? humanizeKey(row.campaignPurpose) : m.purposeNote ?? null
    row.lifecycle = catalogLifecycle(row, readAt)
    // the raw stored media link never leaves the reader for a private object (docref) — only the door's href does
    if (m.playableUrl && documentOpenHref(m.playableUrl) !== m.playableUrl) row.destinationUrls = row.destinationUrls.filter((u) => u !== m.playableUrl)
    const offer = offerActions(row, viewer, r, pieceDecisions.get(key))
    row.actions = offer.actions
    row.blocked = offer.blocked
    row.decision = catalogPieceDecision(row, pieceDecisions.get(key), scriptDecisions.get(key))
    rows.push(row)
  }

  // ── search + view filters (after the topic join, so a topic's title finds every artifact made from it) ──
  const needle = (filters.search ?? "").trim().toLowerCase()
  const out = rows.filter((x) =>
    (!needle || [x.title, x.preview, searchAlso.get(x.key), x.artifactType, x.artifact.replace(/_/g, " "), ...x.topics.map((t) => t.title ?? "")].some((f) => (f ?? "").toLowerCase().includes(needle)))
    && (!filters.status || x.status === filters.status)
    && (!filters.channel || x.channels.includes(filters.channel as CatalogChannel) || x.channelVariants.includes(filters.channel))
    && (!filters.artifact || x.artifact === filters.artifact)
    && (!filters.leadId || !!x.leadLink?.leadIds.includes(filters.leadId))
    && (!filters.topicId || x.topics.some((t) => t.id === filters.topicId))
    && (!filters.creatorUserId || x.creatorUserId === filters.creatorUserId)
    && (filters.hasResult == null || (filters.hasResult ? !!(x.engagement || x.attributedResults) : !(x.engagement || x.attributedResults))))
  out.sort((a, b) => String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? "")))
  return { ok: unreadable.length === 0, rows: out, scopeLabel: viewer.scopeLabel, refusal: viewer.refusal, unreadable, perSourceLimit }
}

// ─── THE ACTION SURFACE — every offer names its existing writer; a blocked one says why ──────────────────────

/** The catalog tables whose waiting piece is decided by THE ONE function (lib/kernel/approval-authority.ts decideContentPieceApproval
 *  — owner ruling OI-P7-3), by that function's kind (the Command Center's queue keys). */
const CATALOG_PIECE_KIND: Readonly<Record<string, ContentPieceKind>> = {
  newsletter_campaigns: "newsletter", direct_mail_campaigns: "direct_mail", blog_posts: "blog", podcast_episodes: "podcast", ad_creative_variations: "ad_creative",
}
/** The most waiting pieces one catalog read asks the rule about (each asks it twice: approve, reject). */
const CATALOG_PIECE_DECISION_CAP = 50
// TOMBSTONE (lane YL): DECIDED_IN_APPROVALS_BY_COMPLIANCE ("a compliance officer decides this piece in Approvals…" — said for a
// mailer too, which the Approvals page does not list) merged onto the one sentence every door shows, lib/kernel/approval-authority.ts
// complianceDecisionPointer, true per kind.

/** OI-P7-3 (lane YF): offer Approve / Reject on a marketing piece exactly as THE ONE function answered for this seat — every
 *  refusal said in its own words (fail closed: no answer offers nothing). */
function offerPieceDecision(
  kind: ContentPieceKind,
  d: { approve: ContentPieceDecision; reject: ContentPieceDecision } | undefined,
  add: (kind: CatalogActionKind, label: string, writer: CatalogWriterId) => void,
  blocked: Array<{ kind: CatalogActionKind; reason: string }>,
  labels: { approve: string; approveWriter: CatalogWriterId; rejectWriter: CatalogWriterId },
): void {
  if (!d) { blocked.push({ kind: "approve", reason: "who may decide this was not checked on this screen — decide it in Approvals" }); return }
  if (d.approve.ok) {
    if (d.approve.via === "reach") add("approve", labels.approve, labels.approveWriter)
    else blocked.push({ kind: "approve", reason: complianceDecisionPointer(kind) })
  } else blocked.push({ kind: "approve", reason: d.approve.reason })
  if (d.reject.ok && d.reject.via === "reach") add("reject", "Reject", labels.rejectWriter)
}

/**
 * MAY THIS SEAT APPROVE THIS WAITING PIECE, AND WHERE (wave 159 round QZ pass 12, lane AA — the Studio's card counted "yours" from
 * the Approvals page's list, which holds no video script, so the agent's own script read as someone else's). The answer is the one
 * its OWN door asks, never a list of the Studio's:
 *   · a newsletter, blog post, podcast episode, mailer or ad creative — THE ONE function (decideContentPieceApproval, asked above):
 *     admitted through reach, it is decided from its story here (offerPieceDecision offers that Approve) and on the Approvals page
 *     when that page lists the kind (approvalsPageListsPiece); a compliance officer's decision is the recorded compliance write,
 *     which only the Approvals page runs — for a kind it does not list, the kernel's own pointer says who decides it instead;
 *   · a video script — the video library's one decision (decideVideoScriptApproval, asked above): decided in the video library;
 *   · a marketing asset — the R7 content authority the story's Approve already follows (row.approvals): decided from its story.
 * Not waiting, secured, or not asked on this screen (past the cap, a check that could not run, any other source): null.
 */
function catalogPieceDecision(row: CatalogRow, piece?: { approve: ContentPieceDecision; reject: ContentPieceDecision }, script?: VideoScriptDecision): CatalogPieceDecision | null {
  if (row.lifecycle.stage !== "awaiting_approval" || row.secured) return null
  const kind = CATALOG_PIECE_KIND[row.sourceType]
  if (kind) {
    if (!piece) return null
    const d = piece.approve
    if (!d.ok) return { mine: false, reason: d.reason }
    const listed = approvalsPageListsPiece(kind)
    if (d.via === "compliance_write") return listed ? { mine: true, places: ["approvals"], basis: d.basis } : { mine: false, reason: complianceDecisionPointer(kind) }
    return { mine: true, places: listed ? ["story", "approvals"] : ["story"], basis: d.basis }
  }
  if (row.sourceType === "video_scripts_library") {
    if (!script) return null
    return script.ok ? { mine: true, places: ["video_library"], basis: script.basis } : { mine: false, reason: script.reason }
  }
  if (row.sourceType === "marketing_assets") {
    const content = row.approvals?.find((a) => a.authority === "content_brand")
    if (!content) return null
    return content.ok ? { mine: true, places: ["story"], basis: content.why } : { mine: false, reason: content.why }
  }
  return null
}

function offerActions(row: CatalogRow, viewer: CatalogViewer, r: Row, piece?: { approve: ContentPieceDecision; reject: ContentPieceDecision }): { actions: OfferedAction[]; blocked: Array<{ kind: CatalogActionKind; reason: string }> } {
  const actions: OfferedAction[] = []
  const blocked: Array<{ kind: CatalogActionKind; reason: string }> = []
  const add = (kind: CatalogActionKind, label: string, writer: CatalogWriterId) => actions.push({ kind, label, writer })
  const approver = AGENT_ACTION_APPROVER_USER_TYPES.has(viewer.userType)
  if (row.secured) return { actions, blocked }
  if (row.status === "blocked_by_rights") blocked.push({ kind: "approve", reason: `rights: ${row.rightsVerdict ?? "not established"}` })

  switch (row.sourceType) {
    case "content_topic_bank":
      if (row.status === "ready") {
        add("create_variant", "Draft an image from this topic", "create_topic_asset")
        add("render_avatar_clip", "Render an avatar clip", "render_avatar_clip")
        add("prepare_direct_mail", "Prepare a postcard", "prepare_direct_mail")
        add("hold_research", "Hold — research first", "assign_task")
      }
      break
    case "competitor_content":
      add("route_refurbish", "Refurbish into an original piece", "route_refurbish")
      break
    case "marketing_assets":
      if (row.status === "awaiting_approval") {
        // R7: offered exactly when the ONE marketing rule says THIS seat may decide (approveAsset re-checks the same rule)
        const content = row.approvals?.find((a) => a.authority === "content_brand")
        if (content?.ok) { add("approve", row.approvalReopened ? "Re-approve the edited version" : "Approve", "approve_asset"); add("reject", "Reject", "reject_asset") }
        else blocked.push({ kind: "approve", reason: content ? content.why : "your approval scope could not be read — nothing is approved until it can" })
      }
      break
    case "ad_creative_variations":
      // OI-P7-3 (lane YF): offered as THE ONE function answers (the reach rule, and C5 for an approval) — the same function the Ad OS
      // writers (approveCreativeVariation / rejectCreativeVariation) ask before they write; they also run the compliance gate.
      if (row.status === "awaiting_approval") offerPieceDecision("ad_creative", piece, add, blocked, { approve: "Approve creative", approveWriter: "approve_ad_creative", rejectWriter: "reject_ad_creative" })
      break
    case "campaign_bundles":
      if (row.status === "ready") add("archive", "Archive (deactivate the bundle)", "archive_bundle")
      break
    case "social_posts":
      if (row.status === "awaiting_approval") { add("approve", "Approve (publishes on schedule)", "approve_social"); add("reject", "Reject", "reject_social") }
      if (row.status === "posted") add("route_omnipresence", "Repurpose across channels", "route_omnipresence")
      break
    case "ai_video_projects":
      if (row.status === "failed") blocked.push({ kind: "send_personal_email", reason: "the render failed — a failed video is never offered as sendable" })
      else if (row.status === "awaiting_approval") add("approve", "Approve render", "approve_video")
      if (row.sendable && row.nextAction?.door?.queue === "client_message" && approver) add("send_personal_email", "Approve & send the personal email", "approve_queue")
      else if (row.status !== "failed" && row.recipientContactId) blocked.push({ kind: "send_personal_email", reason: row.sendable ? "the Campaign Orchestrator has not drafted the personal email yet" : !row.dependencies.find((d) => d.kind === "playable_render")?.satisfied ? "no playable render yet" : "waiting for the Asset Manager → Campaign Orchestrator hand-off" })
      if (row.dependencies.find((d) => d.kind === "playable_render")?.satisfied && (row.status === "ready" || row.status === "posted")) add("route_omnipresence", "Repurpose across channels", "route_omnipresence")
      break
    case "newsletter_campaigns": case "direct_mail_campaigns": case "blog_posts": case "podcast_episodes":
      if (row.status === "awaiting_approval" || (row.sourceType === "direct_mail_campaigns" && row.status === "draft")) {
        // OI-P7-3 (wave 159 round QZ pass 11, lane YF): THIS panel's door (approveAgentAction → approveContentSource) now decides a
        // piece by THE ONE function the Approvals page asks, so the panel offers Approve to exactly the seats it admits — the
        // piece's own agent, the team lead over that agent, an admin whose office reaches it — and says the rule's own reason to
        // anyone else. TOMBSTONE: the line "approving from this panel is for a broker or admin — the piece's own agent, or a team
        // lead or admin over that agent, decides it in Approvals" (lane UC) said the panel's old roster (AGENT_ACTION_APPROVER_USER_TYPES);
        // survivor: offerPieceDecision above.
        offerPieceDecision(CATALOG_PIECE_KIND[row.sourceType], piece, add, blocked, { approve: "Approve", approveWriter: "approve_queue", rejectWriter: "reject_queue" })
      }
      if (row.sourceType === "blog_posts" && row.status === "ready") add("publish", "Publish", "publish_blog")
      if (row.sourceType === "podcast_episodes" && row.status === "ready") add("publish", "Publish", "publish_podcast")
      if (row.sourceType === "direct_mail_campaigns" && row.status === "ready") {
        const qr = row.dependencies.filter((d) => d.kind === "qr_destination")
        if (r.qr_code_id && (qr.length === 0 || qr.some((d) => !d.satisfied))) blocked.push({ kind: "release_direct_mail", reason: "the QR code this piece prints has no live destination — fix the QR first" })
        else add("release_direct_mail", "Release to print", "release_direct_mail")
      }
      if ((row.sourceType === "blog_posts" || row.sourceType === "podcast_episodes") && row.status === "posted") add("route_omnipresence", "Repurpose across channels", "route_omnipresence")
      break
    case "qr_codes":
      if (row.status !== "cancelled") { add("change_qr_destination", "Change where it lands (same printed code)", "change_qr_destination"); add("archive", "Retire this code", "archive_qr") }
      break
    case "email_campaigns": {
      // WAVE 159 (159K2, canary 5 — owner ruling OC-4): the compliance officer APPROVES, then SENDS, through the recorded
      // compliance write (app/actions/email-campaigns.ts updateEmailCampaign / sendEmailCampaign → withComplianceWrite, which
      // re-checks the seat, the record's place in the officer's CURRENT grant and the version). Offered to that seat ONLY: any
      // other seat is offered neither (canary 6 — no ungranted bypass), and the door refuses it if asked anyway.
      if (toCanonicalRole(viewer.userType as never) !== "compliance_officer") break
      const st = s(r.status) ?? "", approved = s(r.approval_status) === "approved"
      if (st === "sent" || st === "sending" || st === "cancelled") break
      if (!row.version) { blocked.push({ kind: approved ? "compliance_send" : "compliance_approve", reason: "this campaign's version could not be read — reload it before approving or sending" }); break }
      if (!approved) add("compliance_approve", "Approve as compliance officer", "compliance_approve_campaign")
      else add("compliance_send", "Send now as compliance officer", "compliance_send_campaign")
      break
    }
  }
  if (row.nextAction?.door && row.nextAction.door.queue !== "client_message") {
    if (approver) { add("accept_proposal", `Accept: ${row.nextAction.action}`, "approve_queue"); add("decline_proposal", "Decide to do nothing", "reject_queue") }
    else blocked.push({ kind: "accept_proposal", reason: "a broker or admin decides manager proposals" })
  }
  if (row.recipientContactId && row.status !== "failed") add("assign_task", "Assign an agent task", "assign_task")
  return { actions, blocked }
}

export type ContentActionInput = { sourceType: string; sourceId: string; action: CatalogActionKind; targetUrl?: string | null; reason?: string | null
  /** the row's version as the person saw it (CatalogRow.version) — a compliance write is a compare-and-set on it */
  expectedVersion?: string | null }
export type ContentActionPlan =
  | { ok: true; writer: CatalogWriterId; args: Record<string, unknown> }
  | { ok: false; error: string }

/** Pure: given a row the VIEWER may see (re-read under the session) and the requested action, the exact writer + its args.
 *  Anything not offered is refused here — the door never trusts the button. */
export function planContentAction(row: CatalogRow | null, input: ContentActionInput): ContentActionPlan {
  if (!row) return { ok: false, error: "That item is not in your workspace (or you can't see it)." }
  const blockedHit = row.blocked.find((b) => b.kind === input.action)
  const offer = row.actions.find((a) => a.kind === input.action)
  if (!offer) return { ok: false, error: blockedHit ? blockedHit.reason : "That action isn't available for this item right now." }
  const id = row.sourceId
  const title = row.title.slice(0, 120)
  switch (offer.writer) {
    case "approve_asset": case "approve_social": case "approve_video": return { ok: true, writer: offer.writer, args: { id } }
    case "reject_asset": case "reject_social": return { ok: true, writer: offer.writer, args: { id, reason: input.reason ?? null } }
    case "approve_queue": case "reject_queue": {
      const door = input.action === "send_personal_email" || input.action === "accept_proposal" || input.action === "decline_proposal" ? row.nextAction?.door : null
      if (door) return { ok: true, writer: offer.writer, args: { queue: door.queue, actionId: door.actionId } }
      const queue = row.sourceType === "newsletter_campaigns" ? "newsletter" : row.sourceType === "direct_mail_campaigns" ? "direct_mail" : row.sourceType === "blog_posts" ? "blog" : row.sourceType === "podcast_episodes" ? "podcast" : null
      return queue ? { ok: true, writer: offer.writer, args: { queue, actionId: id } } : { ok: false, error: "No decision door for this item." }
    }
    case "publish_blog": return { ok: true, writer: offer.writer, args: { postId: id } }
    case "approve_ad_creative": return { ok: true, writer: offer.writer, args: { variationId: id } }
    case "reject_ad_creative": return { ok: true, writer: offer.writer, args: { variationId: id, reason: input.reason ?? null } }
    case "archive_qr": return { ok: true, writer: offer.writer, args: { qrCodeId: id, reason: input.reason ?? null } }
    case "archive_bundle": return { ok: true, writer: offer.writer, args: { bundleId: id } }
    case "publish_podcast": return { ok: true, writer: offer.writer, args: { episodeId: id, channels: row.rawChannels } }
    case "release_direct_mail": return { ok: true, writer: offer.writer, args: { campaignId: id } }
    // the version the person SAW is passed through untouched (never the re-read row's): a change in between is a conflict
    case "compliance_approve_campaign": case "compliance_send_campaign":
      return { ok: true, writer: offer.writer, args: { campaignId: id, expectedVersion: typeof input.expectedVersion === "string" ? input.expectedVersion : null, reason: typeof input.reason === "string" ? input.reason.slice(0, 500) : null } }
    case "prepare_direct_mail": return { ok: true, writer: offer.writer, args: { campaignName: `Postcard · ${title}`.slice(0, 120), targetAudience: row.audience ?? "sphere", quantity: 1, copyText: row.preview ?? title } }
    case "render_avatar_clip": return { ok: true, writer: offer.writer, args: { topicId: id, title, audience: row.audience ?? "homeowners and buyers in my market", goal: row.preview ?? title, host: "avatar" } }
    case "create_topic_asset": return { ok: true, writer: offer.writer, args: { assetType: "graphic", assetName: `Image · ${title}`.slice(0, 120), sourceTable: "content_topic_bank", sourceId: id, previewText: row.preview ?? undefined } }
    case "route_refurbish": return { ok: true, writer: offer.writer, args: { competitorContentId: id, outputFormats: ["instagram_carousel", "linkedin_post", "email_snippet"] } }
    case "route_omnipresence": {
      const sourceType = row.sourceType === "ai_video_projects" ? "video_project" : row.sourceType === "blog_posts" ? "blog_post" : row.sourceType === "podcast_episodes" ? "podcast_episode" : row.sourceType === "social_posts" ? "social_post" : null
      return sourceType ? { ok: true, writer: offer.writer, args: { sourceType, sourceId: id, pipelineName: `Omnipresence · ${title}`.slice(0, 120), outputFormats: ["instagram_reels", "linkedin_post", "email_snippet", "google_business_post"] } } : { ok: false, error: "This item can't be repurposed." }
    }
    case "assign_task": return { ok: true, writer: offer.writer, args: { title: (input.action === "hold_research" ? `Research before using: ${title}` : `Follow up: ${title}`).slice(0, 160), contactId: row.recipientContactId ?? undefined, priority: input.action === "hold_research" ? "low" : "medium" } }
    case "change_qr_destination": {
      const target = (input.targetUrl ?? "").trim()
      return target ? { ok: true, writer: offer.writer, args: { qrCodeId: id, targetUrl: target, reason: input.reason ?? null } } : { ok: false, error: "Enter where scanners should land." }
    }
    default: return { ok: false, error: "That action isn't available for this item right now." }
  }
}
