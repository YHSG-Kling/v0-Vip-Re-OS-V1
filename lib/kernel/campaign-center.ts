// lib/kernel/campaign-center.ts
//
// THE CAMPAIGN COMMAND CENTER — one surface for everything the marketing bench staged. The plays (Farm, Launch War Room,
// Intent Campaign, Lookalike, idle-hands) draft across social, email, newsletter, blog, direct mail, ads, neighbor farms, and
// open houses — all gated. This aggregator pulls every channel's PENDING/DRAFT rows into one feed, grouped by channel, each row carrying
// its play (from the AI brief/rationale), each channel read at the pending spelling its writers write, from THE ONE place
// (lib/kernel/approval-pending.ts PIECE_PENDING — wave 159 round QZ pass 11, lane YM). NOT server-only.
import { createServiceClient } from "@/lib/supabase/service"
import { admitPending, isPendingState, PIECE_PENDING } from "@/lib/kernel/approval-pending"
import type { ContentPieceKind } from "@/lib/kernel/approval-authority"
import type { MarketingAssetKind } from "@/lib/kernel/approval-queue-aggregator"

type Svc = ReturnType<typeof createServiceClient>

export type CampaignChannel = "social" | "email" | "newsletter" | "blog" | "direct_mail" | "ad" | "podcast" | "neighbor_farm" | "open_house"

export interface CampaignItem {
  channel: CampaignChannel
  id: string
  title: string
  /** The play that staged it (parsed from the brief/rationale: FARM PLAY / LAUNCH … / INTENT …). */
  play: string | null
  status: string
  createdAt: string
}

/** A channel whose read was REFUSED (lane YN): it is shown as "couldn't load", never as a channel with nothing waiting. */
export interface CampaignChannelRefusal { channel: CampaignChannel; reason: string }

export interface CampaignCenterData {
  items: CampaignItem[]
  byChannel: Record<string, number>
  byPlay: Record<string, number>
  total: number
  /** Every channel whose read came back refused — `total` counts only the channels that loaded. */
  refused: CampaignChannelRefusal[]
}

/** Pure: extract the play tag from an AI brief / rationale / name. */
export function playTagOf(text: unknown): string | null {
  // social_posts.post_brief is jsonb (m1606): only a STRING brief carries a play tag.
  const t = (typeof text === "string" ? text : "").toUpperCase()
  if (t.includes("FARM PLAY")) return "Farm Play"
  if (t.includes("LAUNCH WAR ROOM") || t.includes("LAUNCH ")) return "Launch War Room"
  if (t.includes("INTENT CAMPAIGN")) return "Intent Campaign"
  if (t.includes("LOOKALIKE")) return "Lookalike"
  if (t.includes("IDLE HANDS")) return "Idle Hands"
  return null
}

/** Load the brokerage's staged-but-unapproved campaign drafts across every channel. */
export async function loadCampaignCenter(brokerageId: string, client?: Svc): Promise<CampaignCenterData> {
  const supabase = client ?? createServiceClient()
  const items: CampaignItem[] = []

  const [social, email, nl, blog, dm, ads, podcasts, farms, ohs] = await Promise.all([
    admitPending(supabase.from("social_posts").select("id, post_type, post_brief, approval_status, created_at").eq("brokerage_id", brokerageId), "social").limit(200),
    admitPending(supabase.from("email_campaigns").select("id, campaign_name, approval_status, created_at").eq("brokerage_id", brokerageId), "email").limit(200),
    admitPending(supabase.from("newsletter_campaigns").select("id, campaign_name, approval_status, created_at").eq("brokerage_id", brokerageId), "newsletter").limit(200),
    // A blog post waits at either spelling its writers write ('draft' or 'pending_review'); this page read 'pending_review' only.
    admitPending(supabase.from("blog_posts").select("id, title, publish_status, created_at").eq("brokerage_id", brokerageId), "blog").limit(200),
    admitPending(supabase.from("direct_mail_campaigns").select("id, campaign_name, approval_status, created_at").eq("brokerage_id", brokerageId), "direct_mail").limit(200),
    supabase.from("ad_campaigns").select("id, campaign_name, status, created_at, targeting_config").eq("brokerage_id", brokerageId).eq("status", "draft").limit(200),
    // Podcast episodes the auto-producer staged — generated and pending the agent's review before
    // they syndicate to the user's configured podcast channels (Transistor).
    admitPending(supabase.from("podcast_episodes").select("id, title, approval_status, created_at").eq("brokerage_id", brokerageId), "podcast").limit(200),
    supabase.from("neighbor_notification_campaigns").select("id, status, created_at, listing_id").eq("brokerage_id", brokerageId).eq("status", "awaiting_seller_permission").limit(200),
    // open_house_events is the survivor; `open_houses` was a second spelling of it
    // and was retired by m543 (title merged onto this table in the same migration).
    supabase.from("open_house_events").select("id, title, status, created_at").eq("brokerage_id", brokerageId).eq("status", "draft").limit(200),
  ])

  // A REFUSED READ IS NOT AN EMPTY CHANNEL (wave 159 round QZ pass 11, lane YN — CLAUDE.md §3: supabase-js resolves a refusal).
  // TOMBSTONE: each channel was read as `(x.data ?? [])` with its `error` never looked at, so a refused read (a dropped column, a
  // policy, a timeout) rendered as "nothing waiting" and a play's one-click approval skipped that channel silently. Each refusal
  // is now named, with its reason, beside what did load.
  const refused: CampaignChannelRefusal[] = []
  const reads: Array<[CampaignChannel, { error: { message?: string } | null }]> = [
    ["social", social], ["email", email], ["newsletter", nl], ["blog", blog], ["direct_mail", dm], ["ad", ads], ["podcast", podcasts], ["neighbor_farm", farms], ["open_house", ohs],
  ]
  for (const [channel, r] of reads) if (r.error) refused.push({ channel, reason: r.error.message || "the read was refused without a reason" })

  for (const s of (social.data ?? []) as any[]) items.push({ channel: "social", id: s.id, title: `Social: ${String(s.post_type ?? "post").replace(/_/g, " ")}`, play: playTagOf(s.post_brief), status: s.approval_status, createdAt: s.created_at })
  for (const e of (email.data ?? []) as any[]) items.push({ channel: "email", id: e.id, title: e.campaign_name, play: playTagOf(e.campaign_name), status: e.approval_status, createdAt: e.created_at })
  for (const n of (nl.data ?? []) as any[]) items.push({ channel: "newsletter", id: n.id, title: n.campaign_name, play: playTagOf(n.campaign_name), status: n.approval_status, createdAt: n.created_at })
  for (const b of (blog.data ?? []) as any[]) items.push({ channel: "blog", id: b.id, title: b.title, play: playTagOf(b.title), status: b.publish_status, createdAt: b.created_at })
  for (const d of (dm.data ?? []) as any[]) items.push({ channel: "direct_mail", id: d.id, title: d.campaign_name, play: playTagOf(d.campaign_name), status: d.approval_status, createdAt: d.created_at })
  for (const a of (ads.data ?? []) as any[]) items.push({ channel: "ad", id: a.id, title: a.campaign_name, play: playTagOf(a.campaign_name) ?? playTagOf((a.targeting_config?.play ?? "")), status: a.status, createdAt: a.created_at })
  for (const p of (podcasts.data ?? []) as any[]) items.push({ channel: "podcast", id: p.id, title: `Podcast: ${p.title}`, play: playTagOf(p.title), status: p.approval_status, createdAt: p.created_at })
  for (const f of (farms.data ?? []) as any[]) items.push({ channel: "neighbor_farm", id: f.id, title: "Neighbor farm (awaiting seller OK)", play: "Farm Play", status: f.status, createdAt: f.created_at })
  for (const o of (ohs.data ?? []) as any[]) items.push({ channel: "open_house", id: o.id, title: o.title, play: "Launch War Room", status: o.status, createdAt: o.created_at })

  const byChannel: Record<string, number> = {}
  const byPlay: Record<string, number> = {}
  for (const it of items) {
    byChannel[it.channel] = (byChannel[it.channel] ?? 0) + 1
    const p = it.play ?? "Other"
    byPlay[p] = (byPlay[p] ?? 0) + 1
  }
  items.sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""))
  return { items, byChannel, byPlay, total: items.length, refused }
}

export interface ApproveResult { ok: boolean; note?: string }

/** The SESSION seat the "use server" door resolved (requireCaller — the person and the tenant; no role list). `door` names the
 *  surface that asked, for the ledger row (lane YN: the mail dashboard's Approve and the blog editor's Approve ride this same
 *  decision and transition — one path, not a copy of it); omitted, it is this page. */
export interface CampaignSeat { brokerageId: string; userId: string; userType: string | null; door?: string }

/** A channel's OWN door, handed in by the "use server" door (a kernel module imports no app code). Each decides by the kernel. */
export interface CampaignDoors {
  /** A social post: app/actions/social-media-automation.ts approveSocialPost — C5 requirePublishApprover (assetKind social_post). */
  social?: (id: string) => Promise<{ success: boolean; error?: string }>
  /** An email campaign: app/actions/email-campaigns.ts updateEmailCampaign — approverFor (publication) within reach, DG-08 revision. */
  email?: (id: string) => Promise<{ success: boolean; error?: string }>
  /** A paid-ad campaign: NO kernel decision exists for one, so today's gate is kept — a seat whose reach is the whole tenant. */
  adDesk?: () => Promise<boolean>
}

const ALREADY_DECIDED = "Already decided, or not found — nothing was approved."
const EMAIL_COMPLIANCE_POINTER = "A compliance officer approves an email campaign from its card in the Studio, where the decision is recorded against the version you opened — nothing was approved here."
const AD_DESK_REFUSAL = "A paid-ad campaign is approved here only by a seat whose reach is the whole brokerage (no other approval rule exists for an ad campaign yet) — nothing was approved."

/**
 * THE FIFTH APPROVAL DOOR (wave 159 round QZ pass 11, lane YM — the ruling in force: ONE approver list at every door). Approve one
 * campaign item through its channel's own decision, with the SESSION seat the door resolved:
 *   · a newsletter, blog post, podcast episode or mailer — THE ONE function the other four doors ask (lib/kernel/approval-authority.ts
 *     decideContentPieceApproval: the machine refusal, the piece read inside the tenant, the reach rule, the `publication` policy),
 *     then the ONE canonical transition, held to the piece still awaiting a person and counted (applyMarketingAssetApproval
 *     onlyPending), on the action ledger. A compliance officer is told where the recorded decision is (complianceDecisionPointer);
 *   · a social post / an email campaign — the channel's own kernel decision, at its own door (CampaignDoors), once the item is read
 *     still pending; a compliance officer's email decision is the version-checked write the Studio's card runs;
 *   · a paid-ad campaign — today's gate (the tenant-wide desk), its write reading the error and counting the rows (`upd`);
 *   · a neighbor farm or an open house cannot be one-click approved, and says why.
 * TOMBSTONE: the old body gated every channel on the door's tenant-admin roster (lib/auth/require-caller.ts
 * authTenantAdminBrokerage) and wrote each channel's columns itself through `upd`, which read nothing back — no office reach, no
 * policy check, no ledger; it left a social post at status 'draft' (never published), never scheduled a newsletter, never defaulted
 * a podcast's channels, and moved a 1:1 mailer out of the drain.
 */
export async function approveCampaignItem(
  seat: CampaignSeat, channel: CampaignChannel, id: string, doors: CampaignDoors = {}, client?: Svc,
): Promise<ApproveResult> {
  const supabase = client ?? createServiceClient()
  if (!seat?.brokerageId || !seat.userId || !id) return { ok: false, note: "Your seat could not be confirmed — nothing was approved." }
  // A content piece is the kernel's to name (lib/kernel/approval-authority.ts isContentPieceKind over CONTENT_PIECE_KINDS — no list
  // of this page's own). An `ad` here is an ad_campaigns row, the campaign — not the ad_creative piece — so it is not admitted.
  const { isContentPieceKind } = await import("@/lib/kernel/approval-authority")
  if (isContentPieceKind(channel)) return approvePiece(seat, channel, id, supabase)
  switch (channel) {
    case "social":        return approveAtOwnDoor(seat, "social", id, doors.social, supabase)
    case "email":         return approveAtOwnDoor(seat, "email", id, doors.email, supabase)
    case "ad":            return approveAdCampaign(seat, id, doors.adDesk, supabase)
    case "neighbor_farm": return { ok: false, note: "Neighbor farms need the seller's written permission — grant it on the listing before this can go out." }
    case "open_house":    return { ok: false, note: "Set a date for this open house — the system never schedules one for you." }
  }
  return { ok: false, note: `This page does not approve a '${String(channel)}' item — nothing was approved.` }
}

/** A content piece: THE ONE decision, then the canonical transition held to the still-pending row (counted), on the ledger. */
async function approvePiece(seat: CampaignSeat, kind: ContentPieceKind & MarketingAssetKind, id: string, supabase: Svc): Promise<ApproveResult> {
  const { decideContentPieceApproval, complianceDecisionPointer } = await import("@/lib/kernel/approval-authority")
  const d = await decideContentPieceApproval({ brokerageId: seat.brokerageId, viewer: { userId: seat.userId, userType: seat.userType }, kind, id, decision: "approve", client: supabase })
  if (!d.ok) return { ok: false, note: d.reason }
  if (d.via === "compliance_write") return { ok: false, note: complianceDecisionPointer(kind) }
  const { applyMarketingAssetApproval } = await import("@/lib/kernel/approval-queue-aggregator")
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const r = await ledgerSessionAction(
    { brokerageId: seat.brokerageId, action: "marketing.piece.approve", actor: { type: "user", userId: seat.userId }, subject: { type: kind, id }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { door: seat.door ?? "campaign_center", basis: d.basis, policy_reserved: d.policyReserved } },
    async (): Promise<{ success: boolean; error?: string }> => {
      const res = await applyMarketingAssetApproval(kind, id, { userId: seat.userId }, { brokerageId: seat.brokerageId })
      return res.ok ? { success: true } : { success: false, error: res.error }
    },
  )
  return r.success ? { ok: true } : { ok: false, note: r.error ?? "The approval was not recorded — nothing was approved." }
}

/** A social post or an email campaign: read it still pending (the error read), then its OWN door decides — never this page. */
async function approveAtOwnDoor(seat: CampaignSeat, kind: "social" | "email", id: string, door: CampaignDoors["social"], supabase: Svc): Promise<ApproveResult> {
  const spec = PIECE_PENDING[kind]
  const { data: row, error } = await supabase.from(spec.table).select(`id, ${spec.column}`).eq("id", id).eq("brokerage_id", seat.brokerageId).maybeSingle()
  if (error) return { ok: false, note: "The item could not be read — nothing was approved." }
  if (!isPendingState(kind, row as Record<string, unknown> | null)) return { ok: false, note: ALREADY_DECIDED }
  // The email door's own test for the officer (app/actions/email-campaigns.ts readCampaignSeat: the canonical role), not a copy of a list.
  if (kind === "email" && (await import("@/lib/security/types")).toCanonicalRole(String(seat.userType ?? "")) === "compliance_officer") return { ok: false, note: EMAIL_COMPLIANCE_POINTER }
  if (!door) return { ok: false, note: `A ${kind === "social" ? "social post" : "email campaign"} is approved at its own door, which this call does not reach — nothing was approved.` }
  const r = await door(id)
  return r.success ? { ok: true } : { ok: false, note: r.error || "The approval was refused without a reason — nothing was approved." }
}

/** A paid-ad campaign: today's gate (kept — no kernel decision exists for one), then the one direct write left here, on the ledger. */
async function approveAdCampaign(seat: CampaignSeat, id: string, adDesk: CampaignDoors["adDesk"], supabase: Svc): Promise<ApproveResult> {
  if (!adDesk || !(await adDesk())) return { ok: false, note: AD_DESK_REFUSAL }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const r = await ledgerSessionAction(
    { brokerageId: seat.brokerageId, action: "marketing.ad_campaign.approve", actor: { type: "user", userId: seat.userId }, subject: { type: "ad_campaign", id }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { door: "campaign_center", gate: "tenant_wide_desk" } },
    () => upd(supabase, "ad_campaigns", { status: "approved" }, id, seat.brokerageId, "status", "draft"),
  )
  return r.success ? { ok: true } : { ok: false, note: r.error ?? "The approval was not recorded — nothing was approved." }
}

/**
 * The one direct write left on this page (lane YM, item 2 — it used to read nothing, so a refusal and a row already decided both
 * read as "not ok" with no reason, and nothing told them apart). It READS the error — a refusal returns its reason — and COUNTS
 * the rows it changed: none means the row was already decided or is not in this tenant, said in those words, never a success
 * (CLAUDE.md §3: an UPDATE that matches nothing resolves exactly like one that worked).
 */
async function upd(supabase: Svc, table: string, patch: Record<string, unknown>, id: string, brokerageId: string, statusCol: string, fromState: string): Promise<{ success: boolean; error?: string }> {
  const { data, error } = await supabase.from(table).update(patch).eq("id", id).eq("brokerage_id", brokerageId).eq(statusCol, fromState).select("id")
  if (error) return { success: false, error: `The approval was not saved: ${error.message}` }
  if (!Array.isArray(data) || data.length === 0) return { success: false, error: ALREADY_DECIDED }
  return { success: true }
}

/** One item of a play that was not approved, with the reason its decision gave. */
export interface CampaignRefusal { channel: CampaignChannel; id: string; title: string; reason: string }

/** Approve every item of a play in one shot — each through the SAME per-item decision as its own button. Returns how many were
 *  approved and, for each one that was not, its reason (never a bare count). */
export async function approveCampaignPlay(
  seat: CampaignSeat, play: string, doors: CampaignDoors = {}, client?: Svc,
): Promise<{ approved: number; needsAttention: number; refusals: CampaignRefusal[] }> {
  const supabase = client ?? createServiceClient()
  const data = await loadCampaignCenter(seat.brokerageId, supabase)
  let approved = 0
  const refusals: CampaignRefusal[] = []
  for (const it of data.items.filter((i) => i.play === play)) {
    const r = await approveCampaignItem(seat, it.channel, it.id, doors, supabase)
    if (r.ok) approved += 1
    else refusals.push({ channel: it.channel, id: it.id, title: it.title, reason: r.note || "No reason was given — nothing was approved." })
  }
  // Lane YN: a channel whose read was refused is not "nothing of this play there" — it is said, and counted as needing a step.
  for (const f of data.refused) refusals.push({ channel: f.channel, id: "", title: f.channel, reason: `couldn't load this channel (${f.reason}) — nothing in it was approved` })
  return { approved, needsAttention: refusals.length, refusals }
}
