"use server"
import { LISTING_PUBLIC_COLUMNS } from "@/lib/constants"
import { requireStaffCaller } from "@/lib/auth/require-caller"
/**
 * app/actions/email-campaigns.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * LAYER 9.7 — Email Campaign Engine Server Actions
 *
 * Full lifecycle: create → AI compose → preview → schedule/send → archive
 * Kernel gates: canAccessFeature('email_campaigns')
 * Kernel events: EMAIL_CAMPAIGN_CREATED, EMAIL_CAMPAIGN_SENT
 *
 * STORAGE: writes to `email_campaigns` table — distinct from `newsletter_campaigns`.
 *   - email_campaigns = one-off blasts, drip emails, transactional, segmented sends
 *   - newsletter_campaigns = recurring publication with sections + subscribers
 *
 * For newsletter creation see app/actions/ai-newsletter.ts and the Newsletter
 * Wizard. Do NOT write to newsletter_campaigns from this file.
 */

import { createClient } from "@/lib/supabase/server"
import { LIFETIME_CUSTOMER_SEGMENT } from "@/lib/contact-types"
import { revalidatePath } from "next/cache"
import { isValidUUID } from "@/lib/validations"
import { handleError } from "@/lib/errors"
import { mayUseFeature } from "@/lib/billing/billing-access"
import { applyBrandVoice } from "@/lib/kernel/brand-voice"
import { generateTextRouted as generateText } from "@/lib/ai/models"
import { generateEmail } from "@/app/actions/ai-content-generation"
import { VIEW_SIGNALS, SAVE_SIGNALS } from "@/lib/behavior-learning/signal-mapping"

// Previously most actions in this file trusted caller-supplied
// brokerageId / createdBy / actorUserId / agentId. canAccessFeature
// is a feature-gate check, not an identity check — it accepts whatever
// user_id you pass it. The fix: always resolve identity from the session.
async function requireCaller(): Promise<
  | { ok: true; userId: string; brokerageId: string }
  | { ok: false; error: string }
> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: "Unauthorized" }
  // supabase-js RESOLVES a refused read — destructure `error` or a blocked
  // lookup is indistinguishable from "user has no brokerage".
  const { data: u, error: userError } = await supabase
    .from("users")
    .select("brokerage_id")
    .eq("id", user.id)
    .maybeSingle()
  if (userError) return { ok: false, error: `Could not resolve your brokerage: ${userError.message}` }
  if (!u?.brokerage_id) return { ok: false, error: "No brokerage associated with your account." }
  return { ok: true, userId: user.id, brokerageId: u.brokerage_id }
}

// ─── TYPES ────────────────────────────────────────────────────────────────────

export interface CreateEmailCampaignParams {
  brokerageId: string
  agentId?: string
  campaignName: string
  subjectLine: string
  content?: string
  sendDate?: string
  createdBy: string
  /**
   * THE UMBRELLA THIS EMAIL BELONGS TO — marketing_campaigns.id.
   *
   * `email_campaigns.marketing_campaign_id` was read in two places and written
   * in none. lib/orchestrator/internal.ts:716 fans a finished video (and
   * :1088 a finished image) into every asset sharing the umbrella, so a
   * rendered video could never be embedded into the campaign email it was made
   * for; lib/marketing/campaign-measurer.ts rolls child-asset engagement up to
   * the parent campaign, so the ROI board scored every umbrella at zero email
   * engagement. Same defect and same fix as qr_codes.marketing_campaign_id
   * (lib/marketing/tracked-qr.ts:122) — an FK with no writer.
   *
   * Optional: an email campaign that belongs to no umbrella is normal, and NULL
   * says exactly that.
   */
  marketingCampaignId?: string
  /**
   * THE AUDIENCE — contact_segments.segment_id.
   *
   * `email_campaigns.audience_segment_id` is read by
   * lib/marketing/email-campaign-sender.ts:56 and drives PATH B of the sender:
   * recipients resolved from active segment memberships. Nothing ever wrote the
   * column, so Path B was unreachable — every campaign fell through to the
   * broadcast path and went to the whole subscriber list, no matter what
   * audience the agent had in mind. A segmented send was a feature the schema
   * described and the product could not perform.
   *
   * Optional: no segment means the broadcast path, which is what already
   * happened for every campaign ever created here.
   */
  audienceSegmentId?: string
}

/**
 * The segments this brokerage actually has, derived from the membership ledger.
 *
 * There is NO segment catalogue table in this schema — `contact_segments`
 * .segment_id carries no FK and nothing names a segment (the contact page's
 * badge list records the same finding and shows an id prefix for the same
 * reason). So the honest list of segments is the DISTINCT set of ids that have
 * live members in the caller's own tenant, with that member count beside them:
 * derived from real rows, inventing no catalogue and no label.
 *
 * ACTIVE MEMBERSHIPS ONLY — `removed_at IS NULL` — the same filter the sender
 * applies, so a segment whose members have all been removed does not appear as
 * a choice that would send to nobody.
 */
export async function listAudienceSegments() {
  try {
    const auth = await requireCaller()
    if (!auth.ok) return { success: false as const, error: auth.error, segments: [] }

    const supabase = await createClient()
    const { data, error } = await supabase
      .from("contact_segments")
      .select("segment_id")
      .eq("brokerage_id", auth.brokerageId)
      .is("removed_at", null)
      .limit(10_000)
    // A refused read must not render as "this brokerage has no segments" — that
    // reads as a clean empty picker and the agent silently broadcasts instead.
    if (error) return { success: false as const, error: error.message, segments: [] }

    const counts = new Map<string, number>()
    for (const row of (data ?? []) as Array<{ segment_id: string | null }>) {
      if (!row.segment_id) continue
      counts.set(row.segment_id, (counts.get(row.segment_id) ?? 0) + 1)
    }
    const segments = [...counts.entries()]
      .map(([segmentId, memberCount]) => ({ segmentId, memberCount }))
      .sort((a, b) => b.memberCount - a.memberCount)
    return { success: true as const, segments }
  } catch (error) {
    return handleError(error, "listAudienceSegments")
  }
}

export interface UpdateEmailCampaignParams {
  campaignName?: string
  subjectLine?: string
  content?: string
  /** email_campaigns.preview_text — the inbox preheader. */
  previewText?: string
  sendDate?: string
  /** Subset of the live email_campaigns_status_check vocabulary
   *  (draft|scheduled|sending|sent|paused|cancelled|failed). The send-state
   *  literals are owned by lib/marketing/email-campaign-sender and are
   *  deliberately NOT settable here. */
  status?: "draft" | "scheduled" | "sent" | "cancelled"
  approvalStatus?: "pending" | "approved" | "rejected"
  /** The campaign's `updated_at` as the person opened it — the version a compliance officer's approval decision is checked
   *  against (owner ruling OC-4: recorded, version-checked compliance writes). */
  expectedVersion?: string | null
  /** Why — recorded on the compliance officer's audit row. */
  reason?: string | null
}

export interface AiComposeEmailParams {
  brokerageId: string
  agentId?: string
  topic: string
  audience?: "buyers" | "sellers" | "investors" | typeof LIFETIME_CUSTOMER_SEGMENT | "all"
  tone?: "professional" | "friendly" | "urgent" | "informational"
  campaignId?: string
}

// ─── CREATE ───────────────────────────────────────────────────────────────────

export async function createEmailCampaign(params: CreateEmailCampaignParams) {
  // TOMBSTONE (wave 85F, §1.1/§1.2). The umbrella + segment verification, the email_campaigns
  // insert, the usage counter and EMAIL_CAMPAIGN_CREATED MOVED to the one creator,
  // lib/kernel/content-creators.ts createEmailCampaign (no kernel half existed, so it was
  // BUILT). The voice webhook has no cookie session and was refused "Unauthorized" here. Two
  // defects closed in the move: `params.agentId` was written into agent_id UNVERIFIED (any
  // agents id, any tenant), and the insert was not counted. This door keeps the SESSION
  // check; the tenant is the session's and a foreign `brokerageId` is refused.
  try {
    const auth = await requireCaller()
    if (!auth.ok) return { success: false, error: auth.error }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const ledgered = async () => {
    if (!decideClaimedTenant({ actingBrokerageId: auth.brokerageId, claimedBrokerageId: params.brokerageId }).ok) { // The claimed-tenant rule is the ONE decision table (lane 93A, §6) — not a hand-rolled copy.
      return { success: false, error: "That brokerage is not yours — an email campaign is filed in your own brokerage." }
    }
    // IDENTITY CLASS (§3). The blog editor passes its USERS id as `agentId` (it wrote that into
    // agent_id, a FK to agents: 23503 on every save). The caller's own users id means "me", so
    // the creator crosses it to the caller's agents row; any other value must VERIFY as an
    // agents row in the session tenant or the campaign is refused.
    const namedAgentId = params.agentId && params.agentId !== auth.userId ? params.agentId : undefined
    const { createEmailCampaign: fileEmailCampaign } = await import("@/lib/kernel/content-creators")
    const result = await fileEmailCampaign({
      ctx: { userId: auth.userId, brokerageId: auth.brokerageId, agentId: namedAgentId },
      campaignName: params.campaignName,
      subjectLine: params.subjectLine,
      content: params.content,
      sendDate: params.sendDate,
      marketingCampaignId: params.marketingCampaignId,
      audienceSegmentId: params.audienceSegmentId,
    })
    if (!result.success) return result
    revalidatePath("/dashboard/marketing/studio")
    revalidatePath("/newsletters")
    return { success: true, campaign: result.campaign }
  }
  return await ledgerSessionAction({ brokerageId: auth.brokerageId, action: "email.campaign.create", actor: { type: "user", userId: auth.userId }, subject: { type: "email_campaign", id: null }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, ledgered).then((r) => r as Awaited<ReturnType<typeof ledgered>>)
  } catch (error) {
    return handleError(error, "createEmailCampaign")
  }
}

// ─── LIST ─────────────────────────────────────────────────────────────────────
// ─── LIST ─────────────────────────────────────────────────────────────────────

export async function getEmailCampaigns(_brokerageId?: string, agentId?: string) {
  try {
    const auth = await requireCaller()
    if (!auth.ok) return { success: false, error: auth.error }

    const supabase = await createClient()

    let query = supabase
      .from("email_campaigns")
      .select("*")
      .eq("brokerage_id", auth.brokerageId)
      .order("created_at", { ascending: false })

    if (agentId) {
      query = query.eq("agent_id", agentId)
    }

    const { data, error } = await query

    if (error) throw error

    return { success: true, campaigns: data || [] }
  } catch (error) {
    return handleError(error, "getEmailCampaigns")
  }
}

// ─── GET ONE ──────────────────────────────────────────────────────────────────

export async function getEmailCampaign(campaignId: string) {
  try {
    if (!isValidUUID(campaignId)) {
      return { success: false, error: "Invalid campaign ID" }
    }

    const auth = await requireCaller()
    if (!auth.ok) return { success: false, error: auth.error }

    const supabase = await createClient()

    const { data, error } = await supabase
      .from("email_campaigns")
      .select("*")
      .eq("id", campaignId)
      .eq("brokerage_id", auth.brokerageId)
      .maybeSingle()

    if (error) throw error
    if (!data) return { success: false, error: "Campaign not found" }

    return { success: true, campaign: data }
  } catch (error) {
    return handleError(error, "getEmailCampaign")
  }
}

// ─── WHO MAY CHANGE, APPROVE OR SEND ONE CAMPAIGN (wave 159 resume, lane 159A3) ──────────────────────────────────────
//
// Three separate authorities, each asked of an existing rule (no new resolver):
//   · WORK (change the copy, send it): the campaign's author (created_by), its agent (agent_id is an agents.id — crossed
//     through agents.user_id by lib/auth/agent-work-oversight.ts, never compared to a users.id), or a roster seat with REACH
//     over that agent (assertOverseesAgentWork: led teams, the office scope, the tenant).
//   · APPROVAL DECISION (approval_status): the C5 tiers and grants — lib/kernel/approval-authority.ts approverFor (asset kind
//     "publication", the campaign's agent) narrowed by permittedApproversInReach (the roster only inside the offices / teams the
//     approver's hierarchy covers; role GRANTS count, user_type alone never does). Owner ruling OC-4 / the 159A3 question
//     "agent-type approver override": approval authority comes from the role tiers and grants, never from the approver's agent
//     type alone. Before this wave ANY seat of the tenant could set approval_status on ANY campaign (an ungranted bypass).
//   · THE COMPLIANCE OFFICER (owner ruling OC-4, 2026-12-07: "may inspect, correct, approve and send campaigns … within their
//     granted tenant/office/deal scope, through recorded role-based writes with version checks, immutable audit"): an approval
//     decision and a send go through lib/auth/agent-work-oversight.ts withComplianceWrite (act approve_campaign / send_campaign)
//     — the current grant checked against THIS campaign at the moment of the write, the version the officer saw compared and
//     then compare-and-set, one audit row claimed before the write. A send needs an APPROVED campaign ("an authorized
//     campaign"). The copy itself is changed by its agent or their broker: the compliance write vocabulary names no copy
//     correction for a campaign (owner-held — see the 159A3 report).

type CampaignAuthorityRow = { id: string; status: string | null; brokerage_id: string | null; created_by: string | null; agent_id: string | null; approval_status?: string | null; updated_at?: string | null }
type CampaignViewer = { userId: string; brokerageId: string; userType: string }

/** The SESSION seat's user_type, read fresh (error read — CLAUDE.md §3), and whether it is the compliance officer seat. */
async function readCampaignSeat(
  supabase: Awaited<ReturnType<typeof createClient>>,
  auth: { userId: string; brokerageId: string },
): Promise<{ ok: true; viewer: CampaignViewer; compliance: boolean } | { ok: false; error: string }> {
  const { data: seat, error: seatError } = await supabase.from("users").select("user_type").eq("id", auth.userId).maybeSingle()
  if (seatError) return { ok: false, error: `Could not verify your role: ${seatError.message}` }
  const userType = String((seat as { user_type?: string | null } | null)?.user_type ?? "")
  const { toCanonicalRole } = await import("@/lib/security/types")
  return { ok: true, viewer: { userId: auth.userId, brokerageId: auth.brokerageId, userType }, compliance: toCanonicalRole(userType) === "compliance_officer" }
}

/** WORK authority over the campaign (see above). `own` = the author or the agent themself. Fail closed on a blind read. */
async function campaignWorkReach(viewer: CampaignViewer, campaign: CampaignAuthorityRow, verb: "change" | "send" | "schedule" | "delete"): Promise<{ ok: true; own: boolean } | { ok: false; error: string }> {
  if (campaign.created_by === viewer.userId) return { ok: true, own: true }
  const { createServiceClient } = await import("@/lib/supabase/service")
  const { assertOverseesAgentWork } = await import("@/lib/auth/agent-work-oversight")
  const reach = await assertOverseesAgentWork(createServiceClient() as never, viewer, { agentId: campaign.agent_id ?? null }, "campaign")
  if (!reach.ok) {
    return { ok: false, error: reach.unreadable ? "We couldn't confirm who this campaign belongs to. Try again in a moment." : `Only the campaign's author, its agent, or a brokerage admin who oversees that agent can ${verb} it.` }
  }
  if (reach.basis === "own work") return { ok: true, own: true }
  const { TENANT_ADMIN_USER_TYPES } = await import("@/lib/auth/resolve-user-role")
  if (!TENANT_ADMIN_USER_TYPES.has(viewer.userType)) return { ok: false, error: `Only the campaign's author, its agent, or a brokerage admin can ${verb} it.` }
  return { ok: true, own: false }
}

/** APPROVAL authority over the campaign (C5 tiers and grants, narrowed to reach — see above). Never the seat's type alone. */
async function campaignApprovalAuthority(viewer: CampaignViewer, campaign: CampaignAuthorityRow): Promise<{ ok: true; tier: string } | { ok: false; error: string }> {
  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc = createServiceClient()
  const { approverFor, permittedApproversInReach } = await import("@/lib/kernel/approval-authority")
  const scope = campaign.agent_id ? { agentId: campaign.agent_id } : {}
  const decision = await approverFor({ brokerageId: viewer.brokerageId, assetKind: "publication", scope, client: svc as never })
  if (!decision.ok) return { ok: false, error: `This campaign's approver could not be decided: ${decision.reason}` }
  const inReach = await permittedApproversInReach(svc as never, viewer.brokerageId, decision, scope)
  if (!inReach.includes(viewer.userId)) return { ok: false, error: `You are not an approver of this campaign — ${decision.reason}.` }
  return { ok: true, tier: decision.tier }
}

/** The compliance write's target: the campaign's agent's work, or (no agent) the tenant. */
const complianceTargetOf = (campaign: CampaignAuthorityRow) =>
  campaign.agent_id ? ({ kind: "agent_work", owner: { agentId: campaign.agent_id } } as const) : ({ kind: "tenant" } as const)

// ─── UPDATE ───────────────────────────────────────────────────────────────────

export async function updateEmailCampaign(
  campaignId: string,
  _actorUserId: string,  // ignored — derived from session
  updates: UpdateEmailCampaignParams
) {
  try {
    if (!isValidUUID(campaignId)) {
      return { success: false, error: "Invalid campaign ID" }
    }

    // wave 159 (159F6 pass 2): the staff-seat floor — a client or vendor seat is refused before any read, write, send or spend
    const seat = await requireStaffCaller()
    if (!seat.ok) return { success: false, error: seat.error }
    const auth = await requireCaller()
    if (!auth.ok) return { success: false, error: auth.error }
    // WAVE 159 (lane Y10 — DG-08, G159-N22): AN APPROVAL RECORDS THE REVISION IT APPROVED. The scheduled send goes out on a
    // person's approval only while the campaign is still that revision (lib/marketing/email-campaign-sender.ts
    // emailCampaignRevision); the revision rides the same receipt as the decision (detail.revision). Unreadable → not recorded.
    let approvedRevision: string | null = null
    // Wave 159 round Y review (B6): the row version the revision was computed from — the non-compliance approve below is a
    // compare-and-set on it, so an approval can only land on the content its revision describes.
    let revisionReadVersion: string | null = null
    if (updates.approvalStatus === "approved") {
      const rv = await campaignRevisionAfter(campaignId, auth.brokerageId, updates)
      if (!rv.ok) return { success: false, error: rv.error }
      approvedRevision = rv.revision
      revisionReadVersion = rv.version
    }
  const decisionDetail = updates.approvalStatus !== undefined ? { approval_decision: updates.approvalStatus, ...(approvedRevision ? { revision: approvedRevision } : {}) } : null
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const ledgered = async () => {

    const supabase = await createClient()

    const { data: existing, error: existingError } = await supabase
      .from("email_campaigns")
      .select("id, status, brokerage_id, created_by, agent_id, approval_status, updated_at")
      .eq("id", campaignId)
      .maybeSingle()

    if (existingError) throw existingError
    if (!existing) return { success: false, error: "Campaign not found" }
    if (existing.brokerage_id !== auth.brokerageId) {
      return { success: false, error: "Forbidden" }
    }
    if (existing.status === "sent") {
      return { success: false, error: "Cannot update a sent campaign" }
    }
    // The sender owns the row once it is in flight — don't race it.
    if (existing.status === "sending") {
      return { success: false, error: "Campaign is currently sending" }
    }

    // WAVE 159 resume (lane 159A3, OC-4): WHO may make this change — see "WHO MAY CHANGE, APPROVE OR SEND ONE CAMPAIGN" above.
    // Before this, the tenant check was the only gate: any seat of the tenant edited any agent's campaign and set its
    // approval_status (an ungranted approval bypass).
    const campaignRow = existing as CampaignAuthorityRow
    const seat = await readCampaignSeat(supabase, auth)
    if (!seat.ok) return { success: false, error: seat.error }
    const decides = updates.approvalStatus !== undefined
    const changesWork = (["campaignName", "subjectLine", "content", "previewText", "sendDate", "status"] as const).some((k) => updates[k] !== undefined)
    if (seat.compliance) {
      if (changesWork) return { success: false, error: "A compliance officer records the approval decision on a campaign; its copy and schedule are changed by its agent or their broker." }
      if (!decides) return { success: false, error: "Nothing to change." }
      const { createServiceClient } = await import("@/lib/supabase/service")
      const { withComplianceWrite } = await import("@/lib/auth/agent-work-oversight")
      const svc = createServiceClient()
      const decided = await withComplianceWrite(svc as never, seat.viewer, {
        act: "approve_campaign", target: complianceTargetOf(campaignRow), record: { table: "email_campaigns", id: campaignId },
        expectedVersion: updates.expectedVersion ?? null, currentVersion: campaignRow.updated_at ?? null, reason: updates.reason ?? null,
        // 159F5 (R2D-02): the decision itself rides the audit row — the sender reads WHO approved from here (resolveCampaignApprover).
        // Y10 (DG-08): with the revision it approved — a scheduled send checks the campaign is still that revision.
        detail: decisionDetail ?? { approval_decision: updates.approvalStatus },
      }, async ({ expectedVersion }) => {
        // Compare-and-set on the version the officer saw; the row count is the answer (0 rows = it changed since).
        const { data: rows, error: casError } = await svc.from("email_campaigns")
          .update({ approval_status: updates.approvalStatus, updated_at: new Date().toISOString() })
          .eq("id", campaignId).eq("brokerage_id", auth.brokerageId).eq("updated_at", expectedVersion)
          .select("id, approval_status, updated_at")
        if (casError) return { error: `The decision was not saved: ${casError.message}` }
        const list = (rows ?? []) as Array<Record<string, unknown>>
        return { rows: list.length, result: list[0] ?? null }
      })
      if (!decided.ok) return { success: false, error: decided.error }
      revalidatePath("/dashboard/marketing/studio")
      return { success: true, campaign: decided.result }
    }
    if (changesWork) {
      const work = await campaignWorkReach(seat.viewer, campaignRow, "change")
      if (!work.ok) return { success: false, error: work.error }
    }
    if (decides) {
      const approver = await campaignApprovalAuthority(seat.viewer, campaignRow)
      if (!approver.ok) return { success: false, error: approver.error }
    }

    const payload: Record<string, unknown> = {}
    if (updates.campaignName !== undefined) payload.campaign_name = updates.campaignName
    if (updates.subjectLine !== undefined) payload.subject_line = updates.subjectLine
    if (updates.content !== undefined) payload.content = updates.content
    if (updates.previewText !== undefined) payload.preview_text = updates.previewText
    if (updates.sendDate !== undefined) payload.send_date = updates.sendDate
    if (updates.status !== undefined) payload.status = updates.status
    if (updates.approvalStatus !== undefined) payload.approval_status = updates.approvalStatus
    // 159F5 (R2D-P2b): AN EDIT AFTER APPROVAL RESETS APPROVAL. The approver approved THESE words; changed words are not approved.
    // Before this, an approved campaign's subject or body could be rewritten and then sent (or sent by a compliance officer) as
    // approved. A request that both edits and decides is an approver deciding on the words they are saving, and stands.
    const changesCopy = (["campaignName", "subjectLine", "content", "previewText"] as const).some((k) => updates[k] !== undefined)
    const approvalReset = changesCopy && !decides && campaignRow.approval_status === "approved"
    if (approvalReset) payload.approval_status = "pending"

    // Wave 159 round Y review (B6): an APPROVAL by a non-compliance approver is a compare-and-set. It lands only on the version
    // the reviewer opened (expectedVersion, when they sent it) AND the version its recorded revision was computed from — the
    // row count is the answer, so an approval can never attach to copy that changed after it was read. A miss refuses honestly.
    const approving = updates.approvalStatus === "approved"
    if (approving) {
      const opened = updates.expectedVersion ?? null
      if (opened !== null && (opened !== campaignRow.updated_at || opened !== revisionReadVersion)) {
        return { success: false, error: "This campaign changed after you opened it. Reload it, review the new copy, and approve again. Nothing was approved." }
      }
      if (!revisionReadVersion) return { success: false, error: "The campaign's version could not be confirmed, so the approval was not recorded." }
    }
    let q = supabase
      .from("email_campaigns")
      .update(payload)
      .eq("id", campaignId)
      .eq("brokerage_id", auth.brokerageId)
    if (approving) q = q.eq("updated_at", revisionReadVersion as string)
    const { data, error } = await q
      .select()
      .maybeSingle()

    if (error) throw error
    // Wave 159 round Y review (B6): an approval that lost the compare-and-set on updated_at says so (the row exists, it moved).
    if (!data && approving) return { success: false, error: "This campaign changed while you were approving it, so the approval was not recorded. Reload it, review the new copy, and approve again." }
    if (!data) return { success: false, error: "Update was refused — campaign not found in your brokerage" }

    revalidatePath("/dashboard/marketing/studio")
    revalidatePath("/newsletters")
    return approvalReset
      ? { success: true, campaign: data, approvalReset: true, notice: "Saved. The copy changed after it was approved, so the campaign needs approval again before a compliance officer can send it." }
      : { success: true, campaign: data }
  }
  // 159F5 (R2D-02): the approval decision rides this receipt (detail.approval_decision) — the sender reads the approver from it.
  return await ledgerSessionAction({ brokerageId: auth.brokerageId, action: "email.campaign.update", actor: { type: "user", userId: auth.userId }, subject: { type: "email_campaign", id: campaignId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", ...(decisionDetail ? { detail: decisionDetail } : {}) }, ledgered).then((r) => r as Awaited<ReturnType<typeof ledgered>>)
  } catch (error) {
    return handleError(error, "updateEmailCampaign")
  }
}

/** The campaign's revision AS IT WILL BE after this update (its stored fields with the update's copy laid over them). Read with
 *  the session's client; a refused read refuses the approval (fail closed). A row that is absent or another tenant's yields NO
 *  revision — the door's own checks below refuse it in their own words (and a decision recorded without a revision never
 *  releases a scheduled send: the sender holds it). Not exported. */
async function campaignRevisionAfter(campaignId: string, brokerageId: string, updates: UpdateEmailCampaignParams): Promise<{ ok: true; revision: string | null; version: string | null } | { ok: false; error: string }> {
  const supabase = await createClient()
  const { data, error } = await supabase.from("email_campaigns")
    .select("brokerage_id, updated_at, subject_line, preview_text, content, template_id, audience_segment_id, audience_filter, agent_id, campaign_format")
    .eq("id", campaignId).maybeSingle()
  if (error) return { ok: false, error: `The approval was not recorded — the campaign could not be read (${error.message}).` }
  if (!data || (data as { brokerage_id?: string | null }).brokerage_id !== brokerageId) return { ok: true, revision: null, version: null }
  const { brokerage_id: _tenant, updated_at: readVersion, ...row } = data as Record<string, unknown>
  const after = {
    ...row,
    ...(updates.subjectLine !== undefined ? { subject_line: updates.subjectLine } : {}),
    ...(updates.content !== undefined ? { content: updates.content } : {}),
    ...(updates.previewText !== undefined ? { preview_text: updates.previewText } : {}),
  }
  // Wave 159 round Y review (B2): the revision includes the template's body (read with the service client — the SAME read the
  // scheduled send makes, so the two sides cannot disagree on what the template says). A refused read refuses the approval.
  const { emailCampaignRevisionOf } = await import("@/lib/marketing/email-campaign-sender")
  const { createServiceClient } = await import("@/lib/supabase/service")
  const rv = await emailCampaignRevisionOf(createServiceClient() as never, after as Parameters<typeof emailCampaignRevisionOf>[1])
  if (!rv.ok) return { ok: false, error: `The approval was not recorded — the campaign's template could not be read (${rv.error}).` }
  return { ok: true, revision: rv.revision, version: typeof readVersion === "string" ? readVersion : null }
}

// ─── STANDING AUTOMATION POLICY (wave 159, lane Y10 — DG-08, G159-N22) ──────────
// A brokerage signer (a roster seat — broker, broker admin, owner, admin — or a role grant of one pinned to this tenant:
// lib/kernel/approval-authority.ts standingPolicySignerPermitted; owner ruling OI-P9-7, lane YF: never a compliance officer, who
// reviews pieces and does not commit the brokerage to automated sending) may authorize an EXACT class of low-risk scheduled email sends:
// channel, purpose, audience, templates (never free-written copy), senders, a recipient ceiling, a start and an expiry. The
// policy is stored under publication_approval.standing_automation (the ONE settings writer, versioned as tenant policy), signed
// with a SHA-256 digest and receipted on the action ledger under the signer's session. Revoking it is a separate receipted act.
// Consent and suppression stay per recipient at send time (dispatchEmail); no policy can waive them.

export async function recordStandingEmailAutomationPolicy(input: {
  purposes: string[]
  segmentIds?: string[]
  subscriberList?: boolean
  templateIds: string[]
  senders: string[]
  maxRecipients: number
  effectiveFrom: string
  expiresAt: string
}): Promise<{ success: true; policyId: string; digest: string } | { success: false; error: string }> {
  try {
    const seat = await requireStaffCaller()
    if (!seat.ok) return { success: false, error: seat.error }
    const auth = await requireCaller()
    if (!auth.ok) return { success: false, error: auth.error }
    const { createServiceClient } = await import("@/lib/supabase/service")
    const svc = createServiceClient()
    const authority = await import("@/lib/kernel/approval-authority")
    // Gate first (CLAUDE.md §4): the SESSION's person must hold a brokerage approver seat in the SESSION's tenant.
    const signer = await authority.standingPolicySignerPermitted(svc, auth.brokerageId, auth.userId)
    if (!signer.ok) return { success: false, error: `Not recorded — ${signer.reason}.` }
    const now = new Date()
    const v = authority.validateStandingAutomationClass({
      channel: "email", purposes: input?.purposes, audience: { segment_ids: input?.segmentIds ?? [], subscriber_list: input?.subscriberList === true },
      template_ids: input?.templateIds, senders: input?.senders, max_recipients: input?.maxRecipients,
      effective_from: input?.effectiveFrom, expires_at: input?.expiresAt,
    }, now)
    if (!v.ok) return { success: false, error: `Not recorded — ${v.errors.join("; ")}.` }
    const { data: u, error: uErr } = await svc.from("users").select("user_type").eq("id", auth.userId).maybeSingle()
    if (uErr) return { success: false, error: `Not recorded — your seat could not be read (${uErr.message}).` }
    const body = {
      id: crypto.randomUUID(), ...v.value, consent_rule: authority.STANDING_AUTOMATION_CONSENT_RULE,
      signed_by: auth.userId, signer_user_type: String((u as { user_type?: string | null } | null)?.user_type ?? ""), signed_at: now.toISOString(),
    }
    const digest = await authority.standingAutomationDigest(body)
    const policy = { ...body, digest }
    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
    const recorded = async (): Promise<{ success: true; policyId: string; digest: string } | { success: false; error: string }> => {
      const { mergeBrokerageSettings } = await import("@/lib/settings/brokerage-settings-merge")
      const key = authority.PUBLICATION_APPROVAL_POLICY_KEY
      const w = await mergeBrokerageSettings(svc, auth.brokerageId, (cur) => {
        const pa = cur[key] && typeof cur[key] === "object" && !Array.isArray(cur[key]) ? (cur[key] as Record<string, unknown>) : {}
        const list = Array.isArray(pa[authority.STANDING_AUTOMATION_KEY]) ? (pa[authority.STANDING_AUTOMATION_KEY] as unknown[]) : []
        return { [key]: { ...pa, [authority.STANDING_AUTOMATION_KEY]: [...list, policy] } }
      }, { policy: { type: "user", userId: auth.userId, reason: "standing automation policy recorded (DG-08)" } })
      if (!w.ok) return { success: false, error: `Not recorded — ${w.error}` }
      return { success: true, policyId: policy.id, digest }
    }
    const out = await ledgerSessionAction({
      brokerageId: auth.brokerageId, action: "marketing.standing_automation.record", actor: { type: "user", userId: auth.userId },
      subject: { type: "brokerage", id: auth.brokerageId }, riskClass: "COMMUNICATION", reasonCode: "HUMAN_REQUESTED",
      detail: { policy_id: policy.id, digest, class: v.value },
    }, recorded)
    if ("success" in out && out.success) revalidatePath("/dashboard/marketing/studio")
    return out as { success: true; policyId: string; digest: string } | { success: false; error: string }
  } catch (error) {
    return handleError(error, "recordStandingEmailAutomationPolicy") as { success: false; error: string }
  }
}

/** WAVE 159 (lane Y11, gate N27): the READER of what the two doors below write — the studio's "Standing automation" panel
 *  (app/dashboard/marketing/studio/marketing-studio-client.tsx StandingAutomationPanel) lists the tenant's policies with their
 *  signer, window and revocation, and the tenant's own templates a policy may name. A refused read is reported, never "none". */
export async function listStandingEmailAutomationPolicies(): Promise<
  | { success: true; policies: Array<{ id: string; purposes: string[]; templateIds: string[]; maxRecipients: number; effectiveFrom: string; expiresAt: string; signedAt: string; revokedAt: string | null }>; templates: Array<{ id: string; name: string }> }
  | { success: false; error: string }
> {
  try {
    const auth = await requireCaller()
    if (!auth.ok) return { success: false, error: auth.error }
    const supabase = await createClient()
    const { data: st, error: stErr } = await supabase.from("brokerage_settings").select("settings").eq("brokerage_id", auth.brokerageId).maybeSingle()
    if (stErr) return { success: false, error: `The standing policies could not be read (${stErr.message}).` }
    const { parseStandingAutomationPolicies } = await import("@/lib/kernel/approval-authority")
    const { data: tpl, error: tplErr } = await supabase.from("email_templates").select("id, name").eq("brokerage_id", auth.brokerageId).limit(200)
    if (tplErr) return { success: false, error: `Your email templates could not be read (${tplErr.message}).` }
    const policies = parseStandingAutomationPolicies((st as { settings?: unknown } | null)?.settings).map((p) => ({
      id: p.id, purposes: p.purposes, templateIds: p.template_ids, maxRecipients: p.max_recipients, effectiveFrom: p.effective_from, expiresAt: p.expires_at, signedAt: p.signed_at, revokedAt: p.revoked_at ?? null,
    }))
    return { success: true, policies, templates: ((tpl ?? []) as Array<{ id: string; name: string | null }>).map((t) => ({ id: t.id, name: t.name ?? t.id })) }
  } catch (error) {
    return handleError(error, "listStandingEmailAutomationPolicies") as { success: false; error: string }
  }
}

export async function revokeStandingEmailAutomationPolicy(policyId: string, reason: string): Promise<{ success: true } | { success: false; error: string }> {
  try {
    if (!isValidUUID(policyId)) return { success: false, error: "Invalid policy" }
    const why = String(reason ?? "").trim()
    if (!why) return { success: false, error: "Say why the policy is revoked." }
    const seat = await requireStaffCaller()
    if (!seat.ok) return { success: false, error: seat.error }
    const auth = await requireCaller()
    if (!auth.ok) return { success: false, error: auth.error }
    const { createServiceClient } = await import("@/lib/supabase/service")
    const svc = createServiceClient()
    const authority = await import("@/lib/kernel/approval-authority")
    const signer = await authority.standingPolicySignerPermitted(svc, auth.brokerageId, auth.userId, "revoke")
    if (!signer.ok) return { success: false, error: `Not revoked — ${signer.reason}.` }
    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
    const revoked = async (): Promise<{ success: true } | { success: false; error: string }> => {
      const { mergeBrokerageSettings } = await import("@/lib/settings/brokerage-settings-merge")
      const key = authority.PUBLICATION_APPROVAL_POLICY_KEY
      let found = false
      const w = await mergeBrokerageSettings(svc, auth.brokerageId, (cur) => {
        const pa = cur[key] && typeof cur[key] === "object" && !Array.isArray(cur[key]) ? (cur[key] as Record<string, unknown>) : {}
        const list = Array.isArray(pa[authority.STANDING_AUTOMATION_KEY]) ? (pa[authority.STANDING_AUTOMATION_KEY] as Array<Record<string, unknown>>) : []
        found = list.some((p) => p?.id === policyId)
        const next = list.map((p) => (p?.id === policyId && !p.revoked_at ? { ...p, revoked_at: new Date().toISOString(), revoked_by: auth.userId, revoke_reason: why.slice(0, 500) } : p))
        return { [key]: { ...pa, [authority.STANDING_AUTOMATION_KEY]: next } }
      }, { policy: { type: "user", userId: auth.userId, reason: `standing automation policy revoked: ${why.slice(0, 200)}` } })
      if (!w.ok) return { success: false, error: `Not revoked — ${w.error}` }
      if (!found) return { success: false, error: "No such standing policy in your brokerage." }
      return { success: true }
    }
    const out = await ledgerSessionAction({
      brokerageId: auth.brokerageId, action: "marketing.standing_automation.revoke", actor: { type: "user", userId: auth.userId },
      subject: { type: "brokerage", id: auth.brokerageId }, riskClass: "COMMUNICATION", reasonCode: "HUMAN_REQUESTED",
      detail: { policy_id: policyId, reason: why.slice(0, 500) },
    }, revoked)
    if ("success" in out && out.success) revalidatePath("/dashboard/marketing/studio")
    return out as { success: true } | { success: false; error: string }
  } catch (error) {
    return handleError(error, "revokeStandingEmailAutomationPolicy") as { success: false; error: string }
  }
}

// ─── DELETE / ARCHIVE ─────────────────────────────────────────────────────────

export async function deleteEmailCampaign(campaignId: string) {
  try {
    if (!isValidUUID(campaignId)) {
      return { success: false, error: "Invalid campaign ID" }
    }

    const auth = await requireCaller()
    if (!auth.ok) return { success: false, error: auth.error }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const ledgered = async () => {

    const supabase = await createClient()

    const { data: existing, error: existingError } = await supabase
      .from("email_campaigns")
      .select("id, status, brokerage_id, created_by, agent_id, approval_status, updated_at")
      .eq("id", campaignId)
      .maybeSingle()

    if (existingError) throw existingError
    if (!existing) return { success: false, error: "Campaign not found" }
    if (existing.brokerage_id !== auth.brokerageId) {
      return { success: false, error: "Forbidden" }
    }
    if (existing.status === "sent") {
      return { success: false, error: "Cannot delete a sent campaign" }
    }
    if (existing.status === "sending") return { success: false, error: "This campaign is sending right now and cannot be deleted." }

    // 159F5 (R2D-02): WHO may delete — the same WORK authority as a change (campaignWorkReach: the author, the campaign's agent, or
    // a tenant admin who oversees that agent). Before this the tenant check was the only gate, so any seat deleted any agent's
    // campaign. A compliance officer approves and sends; deleting an agent's work is not in that seat's write vocabulary.
    const seat = await readCampaignSeat(supabase, auth)
    if (!seat.ok) return { success: false, error: seat.error }
    if (seat.compliance) return { success: false, error: "A compliance officer approves and sends campaigns but does not delete them — the campaign's agent or their broker can. Nothing was deleted." }
    const work = await campaignWorkReach(seat.viewer, existing as CampaignAuthorityRow, "delete")
    if (!work.ok) return { success: false, error: work.error }

    // COUNTED (CLAUDE.md §3): a delete that matches nothing resolves exactly like one that worked.
    const { data: removed, error } = await supabase
      .from("email_campaigns")
      .delete()
      .eq("id", campaignId)
      .eq("brokerage_id", auth.brokerageId)
      .neq("status", "sending").neq("status", "sent")
      .select("id")

    if (error) throw error
    if (((removed ?? []) as unknown[]).length !== 1) return { success: false, error: "The campaign was not deleted — it changed or was already gone. Reload and try again." }

    revalidatePath("/dashboard/marketing/studio")
    revalidatePath("/newsletters")
    return { success: true }
  }
  return await ledgerSessionAction({ brokerageId: auth.brokerageId, action: "email.campaign.delete", actor: { type: "user", userId: auth.userId }, subject: { type: "email_campaign", id: campaignId }, riskClass: "IRREVERSIBLE", reasonCode: "HUMAN_REQUESTED" }, ledgered).then((r) => r as Awaited<ReturnType<typeof ledgered>>)
  } catch (error) {
    return handleError(error, "deleteEmailCampaign")
  }
}

// ─── AI COMPOSE ───────────────────────────────────────────────────────────────

export async function aiComposeEmail(params: AiComposeEmailParams) {
  try {
    // wave 159 (159F6 pass 2): the staff-seat floor — a client or vendor seat is refused before any read, write, send or spend
    const seat = await requireStaffCaller()
    if (!seat.ok) return { success: false, error: seat.error }
    const auth = await requireCaller()
    if (!auth.ok) return { success: false, error: auth.error }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const ledgered = async () => {

    // Apply brand voice — uses session brokerage, not params
    const brandVoice = await applyBrandVoice({
      brokerageId: auth.brokerageId,
      actorUserId: auth.userId,
      actorRole: "agent",
      journeyType: "seller",
      persona: "seller",
      messageType: "email",
      content: "",
    })

    const toneFromBrandVoice = brandVoice.notes?.find(n => n.toLowerCase().startsWith("target tone:"))?.replace(/^target tone:\s*/i, "").trim()
    const tone = params.tone ?? toneFromBrandVoice ?? "professional"
    const audience = params.audience ?? "all"

    // WAVE 151 (lane 151I): THE sender's versioned voice brief LEADS the system prompt — the first draft is written in the
    // signed-in agent's words, tagline and tone (the brand-voice NOTES above still bind). Unreadable = written without it (logged).
    let senderVoiceBlock = ""
    try {
      const { loadSenderVoiceBrief, renderSenderVoiceBrief } = await import("@/lib/kernel/brand-voice")
      const brief = await loadSenderVoiceBrief((await createClient()) as never, { brokerageId: auth.brokerageId, agentUserId: auth.userId })
      senderVoiceBlock = renderSenderVoiceBrief(brief)
    } catch (e) {
      console.error("[aiComposeEmail] sender-voice brief unavailable — the email is written without it:", e instanceof Error ? e.message : String(e))
    }
    const systemPrompt = `${senderVoiceBlock ? `${senderVoiceBlock}\n\n` : ""}You are a real estate email marketing expert writing AS the sender above. Write in a ${tone} tone.
Target audience: ${audience}.`

    const userPrompt = `Write a professional real estate email campaign about: "${params.topic}".
Return ONLY valid JSON with NO markdown:
{
  "subject": "Compelling subject line (under 60 chars)",
  "preheader": "Preview text (under 90 chars)",
  "body": "Full email body in HTML with proper headings, paragraphs, and a clear CTA"
}`

    const { text } = await generateText({
      feature: "email_generation",
      system: systemPrompt,
      prompt: userPrompt,
      temperature: 0.7,
      brokerageId: auth.brokerageId,
    })

    const cleaned = text.replace(/```json\n?|\n?```/g, "").trim()
    const result = JSON.parse(cleaned) as {
      subject: string
      preheader: string
      body: string
    }

    return { success: true, subject: result.subject, preheader: result.preheader, body: result.body }
  }
  return await ledgerSessionAction({ brokerageId: auth.brokerageId, action: "email.campaign.compose", actor: { type: "user", userId: auth.userId }, subject: { type: "brokerage", id: auth.brokerageId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, ledgered).then((r) => r as Awaited<ReturnType<typeof ledgered>>)
  } catch (error) {
    console.error("[aiComposeEmail] failed:", error)
    return { success: false, error: "Failed to compose email" }
  }
}

// ─── SEND ─────────────────────────────────────────────────────────────────────

/**
 * THE MANUAL EMAIL-CAMPAIGN SEND (wave 157, lane 157O.3 — owner D26: WIRED). Called by the Studio's email-campaign list
 * (EmailCampaignSendButton, app/dashboard/marketing/studio/marketing-studio-client.tsx) — the manual counterpart of the send-email-campaigns cron,
 * through the SAME sender (lib/marketing/email-campaign-sender.ts sendCampaignNow: the final copy check, the 'sending' claim, the
 * consent-gated dispatchEmail per recipient, the per-recipient rows, the version record, EMAIL_CAMPAIGN_SENT).
 *   · WHO (D16 — send is its own authorization): the campaign's own composer (created_by) or agent (agent_id), or a tenant admin
 *     (TENANT_ADMIN_USER_TYPES). Another agent in the same brokerage is refused. Tenant from the SESSION; the campaign must be its.
 *   · AT MOST ONCE: the campaign's own status transition is the lock, not a replay key. This door refuses a 'sent' / 'sending'
 *     campaign before anything runs, and the sender CLAIMS the campaign (draft/scheduled → 'sending', pinned with
 *     .neq('sending').neq('sent'), the claimed row read back) before the first message — a second click, or two clicks racing,
 *     finds the claim taken and dispatches nothing (test:wave157-o3 drives both).
 *   · RECEIPT: an agent_action_ledger row per request (`email.campaign.send`) with NO idempotency key: it is a person's request,
 *     and a key would replay the first attempt's refusal (no sender configured, an empty audience) to a second, legitimate
 *     one after the cause is fixed (test:ledger-receipts-marketing1; the same ruling as vendor.invoice.submit, c4ad52bd5).
 *   · RECOVERY: a refusal BEFORE the claim (no sender configured, an empty audience, the copy check) leaves the campaign in its
 *     prior status and the receipt `failed`, so the person fixes the cause and presses Send again; a campaign left 'sending' is
 *     reported as in flight and is never re-sent from here.
 */
export async function sendEmailCampaign(
  campaignId: string,
  _actorUserId?: string,
  _brokerageId?: string,
  /** The campaign's `updated_at` as the person saw it — a compliance officer's send is checked against it (OC-4). */
  opts?: { expectedVersion?: string | null; reason?: string | null },
) {
  try {
    if (!isValidUUID(campaignId)) {
      return { success: false, error: "Invalid campaign ID" }
    }

    // wave 159 (159F6 pass 2): the staff-seat floor — a client or vendor seat is refused before any read, write, send or spend
    const seat = await requireStaffCaller()
    if (!seat.ok) return { success: false, error: seat.error }
    const auth = await requireCaller()
    if (!auth.ok) return { success: false, error: auth.error }

    const access = await mayUseFeature(auth.userId, "email_campaigns")
    if (!access.allowed) {
      return { success: false, error: access.reason ?? "Email campaigns feature not available" }
    }

    const actorUserId = auth.userId
    const brokerageId = auth.brokerageId

    const supabase = await createClient()

    const { data: campaign, error: campaignError } = await supabase
      .from("email_campaigns")
      .select("id, status, brokerage_id, created_by, agent_id, approval_status, updated_at")
      .eq("id", campaignId)
      .maybeSingle()

    if (campaignError) throw campaignError
    if (!campaign) return { success: false, error: "Campaign not found" }
    if (campaign.brokerage_id !== brokerageId) {
      return { success: false, error: "Forbidden" }
    }
    if (campaign.status === "sent") return { success: false, error: "This campaign has already been sent." }
    if (campaign.status === "sending") return { success: false, error: "This campaign is already sending — its outcome is being recorded; it will not be sent again." }

    // SEND AUTHORITY (D16): the campaign's own people, or the tenant's admin roster. Fail closed on an unreadable seat.
    // WAVE 159 (lane 159A3, §7.2 sendEmailCampaign): `campaign.agent_id === actorUserId` compared an agents.id with a users.id —
    // disjoint id spaces (CLAUDE.md §3) — so the campaign's own agent was never recognised; and the roster TITLE alone let a team
    // lead or an office broker send another team's or office's campaign to its whole audience. Now the campaign's agent is
    // crossed through agents.user_id, and anyone else needs the roster seat AND reach over that agent
    // (lib/auth/agent-work-oversight.ts assertOverseesAgentWork — a campaign with no agent is a tenant-wide seat's to send).
    const { createServiceClient } = await import("@/lib/supabase/service")
    const { sendCampaignNow } = await import("@/lib/marketing/email-campaign-sender")
    let ownCampaign = campaign.created_by === actorUserId
    if (!ownCampaign) {
      // WAVE 159 resume (lane 159A3, OC-4): WORK authority (campaignWorkReach above) — or the compliance officer's RECORDED send.
      const seat = await readCampaignSeat(supabase, { userId: actorUserId, brokerageId })
      if (!seat.ok) return { success: false, error: seat.error }
      if (seat.compliance) {
        // The compliance officer sends an AUTHORIZED (approved) campaign, inside their CURRENT grant, at the version they saw:
        // withComplianceWrite checks the grant against this campaign now, claims one audit row (compliance.campaign.send,
        // keyed on the version — at most once), compare-and-sets the version, and only then hands the campaign to the ONE
        // sender (whose own 'sending' claim still makes it at most once). Nothing is sent on any refusal.
        const row = campaign as CampaignAuthorityRow
        if (row.approval_status !== "approved") return { success: false, error: "This campaign has not been approved yet — approve it before sending it." }
        const svc = createServiceClient()
        const { withComplianceWrite } = await import("@/lib/auth/agent-work-oversight")
        type Sent = { recipientCount?: number; sent?: number; failed?: number }
        const sentOut = await withComplianceWrite<Sent>(svc as never, seat.viewer, {
          act: "send_campaign", target: complianceTargetOf(row), record: { table: "email_campaigns", id: campaignId },
          expectedVersion: opts?.expectedVersion ?? null, currentVersion: row.updated_at ?? null, reason: opts?.reason ?? null,
        }, async ({ expectedVersion }) => {
          const { data: rows, error: casError } = await svc.from("email_campaigns")
            .update({ updated_at: new Date().toISOString() })
            .eq("id", campaignId).eq("brokerage_id", brokerageId).eq("updated_at", expectedVersion)
            .neq("status", "sending").neq("status", "sent")
            .select("id")
          if (casError) return { error: `The campaign was not sent: ${casError.message}` }
          const claimed = ((rows ?? []) as unknown[]).length
          if (claimed !== 1) return { rows: claimed, result: {} }
          const result = await sendCampaignNow(svc, campaignId, { sentBy: actorUserId })
          if (!result.ok) return { error: result.error ?? "Send failed" }
          return { rows: 1, result: { recipientCount: result.recipients, sent: result.sent, failed: result.failed } }
        })
        revalidatePath("/dashboard/marketing/studio")
        revalidatePath("/newsletters")
        return sentOut.ok ? { success: true, ...sentOut.result } : { success: false, error: sentOut.error }
      }
      const work = await campaignWorkReach(seat.viewer, campaign as CampaignAuthorityRow, "send")
      if (!work.ok) return { success: false, error: work.error }
      ownCampaign = work.own
    }

    // ONE sender (lib/marketing/email-campaign-sender) serves this manual
    // action AND the send-email-campaigns cron — auth here, egress there
    // (every message rides the consent-gated dispatchEmail). It resolves
    // content from the campaign body OR the linked template (listing
    // campaigns keep their content in email_templates) and drains queued
    // email_sends rows when they exist.
    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
    type SendOutcome = { success: boolean; error?: string; recipientCount?: number; sent?: number; failed?: number }
    const out = (await ledgerSessionAction({
      brokerageId, action: "email.campaign.send", actor: { type: "user", userId: actorUserId },
      subject: { type: "email_campaign", id: campaignId },
      riskClass: "COMMUNICATION", reasonCode: "HUMAN_REQUESTED", channel: "email", detail: { own_campaign: ownCampaign },
    }, async (): Promise<SendOutcome> => {
      const result = await sendCampaignNow(createServiceClient(), campaignId, { sentBy: actorUserId })
      if (!result.ok) return { success: false, error: result.error ?? "Send failed" }
      return { success: true, recipientCount: result.recipients, sent: result.sent, failed: result.failed }
    })) as SendOutcome

    revalidatePath("/dashboard/marketing/studio")
    revalidatePath("/newsletters")
    return out
  } catch (error) {
    return handleError(error, "sendEmailCampaign")
  }
}

// ─── SCHEDULE ─────────────────────────────────────────────────────────────────
//
// WHY scheduleEmailCampaign AND deleteEmailCampaign HAVE NO CALLERS (read this
// before "cleaning them up", and before wiring them to anything).
//
// Their only caller used to be app/newsletters/newsletters-client.tsx, which
// passed a `newsletter_campaigns` id into actions that query `email_campaigns`.
// Different table, different id space — so the list's Schedule and Delete
// buttons answered "Campaign not found" on every click, exactly as its Send
// button did before it was repointed. All three now call the newsletter lane
// (scheduleExistingNewsletter / deleteNewsletterCampaign / sendNewsletter).
//
// That leaves these two correct but unwired, and they must NOT be deleted:
//   · They are not duplicates of the newsletter actions. `email_campaigns` is a
//     separate, live table with its own drain — the send-email-campaigns cron
//     every 15 min — which consumes exactly the status='scheduled' + send_date
//     that scheduleEmailCampaign writes.
//   · They are the same shape of orphan as sendEmailCampaign: the manual
//     counterpart to a live autonomous lane, waiting on an email-campaign
//     management surface that has not been built yet.
//
// The work to finish is that surface. Do not satisfy the orphan count by
// pointing these at newsletters again — that is the defect this comment exists
// to stop from coming back.

export async function scheduleEmailCampaign(
  campaignId: string,
  _actorUserId?: string,  // ignored — derived from session
  scheduledDate?: string
) {
  try {
    if (!isValidUUID(campaignId)) {
      return { success: false, error: "Invalid campaign ID" }
    }
    if (!scheduledDate) {
      return { success: false, error: "scheduledDate is required" }
    }

    const auth = await requireCaller()
    if (!auth.ok) return { success: false, error: auth.error }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const ledgered = async () => {

    const supabase = await createClient()

    const { data: existing, error: existingError } = await supabase
      .from("email_campaigns")
      .select("id, status, content, subject_line, brokerage_id, created_by, agent_id, approval_status, updated_at")
      .eq("id", campaignId)
      .maybeSingle()

    if (existingError) throw existingError
    if (!existing) return { success: false, error: "Campaign not found" }
    if (existing.brokerage_id !== auth.brokerageId) {
      return { success: false, error: "Forbidden" }
    }
    if (existing.status === "sent") return { success: false, error: "Cannot schedule a sent campaign" }
    if (existing.status === "sending") return { success: false, error: "This campaign is sending right now — it cannot be rescheduled." }
    if (!existing.content) return { success: false, error: "Add content before scheduling" }
    if (!existing.subject_line) return { success: false, error: "Add a subject line before scheduling" }

    // 159F5 (R2D-02): a schedule is a DEFERRED SEND — the send-email-campaigns cron mails the agent's audience at send_date — so
    // it takes the send's own WORK authority (campaignWorkReach: the author, the campaign's agent, or a tenant admin who oversees
    // that agent). Before this the tenant check was the only gate: any seat scheduled any agent's campaign to its audience. A
    // compliance officer sends an approved campaign NOW through the recorded compliance send; the schedule is the agent's or
    // their broker's (the same split updateEmailCampaign already holds for send_date).
    const seat = await readCampaignSeat(supabase, auth)
    if (!seat.ok) return { success: false, error: seat.error }
    if (seat.compliance) return { success: false, error: "A compliance officer sends an approved campaign now; the schedule is set by its agent or their broker. Nothing was scheduled." }
    const work = await campaignWorkReach(seat.viewer, existing as CampaignAuthorityRow, "schedule")
    if (!work.ok) return { success: false, error: work.error }

    const { data, error } = await supabase
      .from("email_campaigns")
      .update({
        status: "scheduled",
        send_date: scheduledDate,
      })
      .eq("id", campaignId)
      .eq("brokerage_id", auth.brokerageId)
      .neq("status", "sending").neq("status", "sent")
      .select()
      .maybeSingle()

    if (error) throw error
    if (!data) return { success: false, error: "The campaign was not scheduled — it changed since you opened it. Reload and try again." }

    revalidatePath("/dashboard/marketing/studio")
    revalidatePath("/newsletters")
    // Y10 (DG-08): scheduling is not approving. Say so now, not at send time.
    return existing.approval_status === "approved"
      ? { success: true, campaign: data }
      : { success: true, campaign: data, notice: "Scheduled. It is not approved yet — unless an approver approves this version (or a standing automation policy covers it) before the send time, it will be held, not sent, and the approvers will be told." }
  }
  return await ledgerSessionAction({ brokerageId: auth.brokerageId, action: "email.campaign.schedule", actor: { type: "user", userId: auth.userId }, subject: { type: "email_campaign", id: campaignId }, riskClass: "COMMUNICATION", reasonCode: "HUMAN_REQUESTED", detail: { scheduled_for: scheduledDate } }, ledgered).then((r) => r as Awaited<ReturnType<typeof ledgered>>)
  } catch (error) {
    return handleError(error, "scheduleEmailCampaign")
  }
}

// ─── STATS ────────────────────────────────────────────────────────────────────

export async function getEmailCampaignStats(_brokerageId?: string) {
  try {
    const auth = await requireCaller()
    if (!auth.ok) return { success: false, error: auth.error }

    const supabase = await createClient()

    const [campaignsResult, subscribersResult] = await Promise.all([
      supabase
        .from("email_campaigns")
        .select("id, status, open_rate, click_rate")
        .eq("brokerage_id", auth.brokerageId),
      supabase
        .from("newsletter_subscribers")
        .select("id", { count: "exact", head: true })
        .eq("brokerage_id", auth.brokerageId)
        .eq("status", "subscribed"),
    ])

    // Both legs are reads that can be REFUSED; `|| []` on data alone reports a
    // blocked query as "you have zero campaigns / zero subscribers".
    if (campaignsResult.error) throw campaignsResult.error
    if (subscribersResult.error) throw subscribersResult.error

    const campaigns = campaignsResult.data || []
    const activeCampaigns = campaigns.filter((c) => c.status === "scheduled").length
    const sentCampaigns = campaigns.filter((c) => c.status === "sent")
    const avgOpenRate =
      sentCampaigns.length > 0
        ? sentCampaigns.reduce((sum, c) => sum + (c.open_rate ?? 0), 0) / sentCampaigns.length
        : null

    return {
      success: true,
      stats: {
        totalCampaigns: campaigns.length,
        activeCampaigns,
        totalSubscribers: subscribersResult.count ?? 0,
        avgOpenRate,
      },
    }
  } catch (error) {
    return handleError(error, "getEmailCampaignStats")
  }
}

// ─── LISTING-SPECIFIC EMAIL CAMPAIGNS (migrated from email-campaign-automation.ts) ───

/** Subject prefix per listing-campaign type when the AGENT supplies the body (there is no generator subject to use). */
const LISTING_CAMPAIGN_SUBJECT: Record<"coming_soon" | "launch" | "open_house" | "price_drop" | "sold", string> = {
  coming_soon: "Coming Soon",
  launch: "Just Listed",
  open_house: "Open House",
  price_drop: "Price Improvement",
  sold: "Just Sold",
}

/** Agent-typed plain text → HTML paragraphs with line breaks, escaped (the template body is HTML). */
function plainTextToEmailHtml(text: string): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  return text
    .split(/\n{2,}/)
    .map((p) => `<p>${esc(p.trim()).replace(/\n/g, "<br/>")}</p>`)
    .join("")
}

export async function prepareListingEmailCampaign(params: {
  transactionId: string
  campaignType: "coming_soon" | "launch" | "open_house" | "price_drop" | "sold"
  /**
   * Wave 142 (lane 142H): the Coming-Soon card shows the AI teaser as an editable textarea ("edit before
   * sending") and then called this action WITHOUT the edit — the campaign generated its own body and the
   * agent's review went nowhere. A reviewed body is what ships (no second LLM call).
   */
  bodyOverride?: string
}) {
  if (!isValidUUID(params.transactionId)) {
    return { success: false, error: "Invalid transaction ID" }
  }

  const supabase = await createClient()

  try {
    // Auth + feature gate — must match the pattern used by createEmailCampaign / sendEmailCampaign
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) {
      return { success: false, error: "Unauthorized" }
    }
    const access = await mayUseFeature(user.id, "email_campaigns")
    if (!access.allowed) {
      return { success: false, error: access.reason ?? "Email campaigns feature not available" }
    }

    // NOTE: this used to embed `listing_photos(*)` off `transactions`. There is
    // no FK from transactions to that table, so PostgREST rejected the whole
    // select and this action threw before it ever sent. Photos are read
    // separately below, from the listing they actually hang off.
    const { data: transaction, error: transactionError } = await supabase
      .from("transactions")
      .select(`*, listings(${LISTING_PUBLIC_COLUMNS})`)
      .eq("id", params.transactionId)
      .maybeSingle()

    if (transactionError) throw transactionError
    if (!transaction || !transaction.listings) {
      return { success: false, error: "Transaction not found" }
    }

    const listing = transaction.listings

    // OWNER RULING 1 (wave 145, lane 145Z — lane 145B Outside-lane 4): a Coming Soon campaign prints only the line the
    // address rule allows — subject, hero alt text and body. A person's reviewed body is checked in REFUSE mode; the
    // generated body and subject are scrubbed in REDACT mode. Fail closed inside the rule.
    const csListing = listing as { id: string; brokerage_id: string; address: string | null; city: string | null; state: string | null; zip: string | null }
    const { resolveComingSoonCreativeAddress, guardComingSoonCreativeText } = await import("@/lib/marketing/listing-public-address")
    const { createServiceClient } = await import("@/lib/supabase/service")
    const comingSoon = params.campaignType === "coming_soon"
      ? await resolveComingSoonCreativeAddress({ policyClient: createServiceClient() as any, termsClient: createServiceClient() as any, listing: csListing })
      : null
    if (comingSoon && params.bodyOverride?.trim()) {
      const g = guardComingSoonCreativeText(params.bodyOverride, csListing, comingSoon, "refuse")
      if (!g.ok) return { success: false, error: g.findings.join(" ") }
    }
    const publicAddress: string = comingSoon ? comingSoon.addressLine : String(listing.address ?? "")

    // MEDIA PAIRING (owner rule: nothing ships bare) — a listing email
    // without the listing's photo is a text blast. Hero (is_primary first,
    // else primary_photo_url, else the first photo by MLS order) rides at the
    // top of the template body.
    //
    // media_type is pinned to 'photo': listing_media also holds video,
    // floorplan, virtual_tour and document rows, and emailing a PDF's URL as an
    // <img src> ships a broken image to every recipient.
    const { data: photoRowsRaw, error: photoError } = await supabase
      .from("listing_media")
      .select("file_url, is_primary")
      .eq("listing_id", listing.id)
      .eq("media_type", "photo")
      .order("sort_order", { ascending: true })
    if (photoError) {
      console.error("[email-campaigns] listing photo read failed:", photoError.message)
    }
    const photoRows = (photoRowsRaw ?? []) as Array<{ file_url: string | null; is_primary: boolean | null }>
    const heroUrl =
      photoRows.find((p) => p.is_primary && p.file_url)?.file_url ??
      (listing as any).primary_photo_url ??
      photoRows.find((p) => p.file_url)?.file_url ?? null
    const heroHtml = heroUrl
      ? `<img src="${heroUrl}" alt="${String(publicAddress || "Listing").replace(/"/g, "&quot;")}" style="width:100%;max-width:640px;border-radius:8px;display:block;margin:0 auto 16px;" />`
      : ""

    const reviewedBody = params.bodyOverride?.trim()
    let generatedSubject: string | undefined
    let generatedBody: string | undefined
    if (reviewedBody) {
      generatedSubject = `${LISTING_CAMPAIGN_SUBJECT[params.campaignType]}: ${publicAddress}`
      generatedBody = plainTextToEmailHtml(reviewedBody)
    } else {
      const emailContent = await generateEmail({
        agentId: transaction.agent_id,
        emailType: params.campaignType as any,
        propertyIds: [listing.id],
      })

      if (!emailContent.success) {
        return { success: false, error: "Failed to generate email content" }
      }
      generatedSubject = emailContent.data?.subject
      generatedBody = emailContent.data?.generated_content
      if (comingSoon) {
        generatedSubject = generatedSubject ? guardComingSoonCreativeText(generatedSubject, csListing, comingSoon, "redact").text : generatedSubject
        generatedBody = generatedBody ? guardComingSoonCreativeText(generatedBody, csListing, comingSoon, "redact").text : generatedBody
      }
    }

    const recipients = await getListingCampaignRecipients(params.transactionId, params.campaignType, listing)

    const brokerageId = (listing as any).brokerage_id ?? transaction.brokerage_id ?? null
    if (!brokerageId) {
      return { success: false, error: "Could not resolve brokerage for campaign" }
    }
    const emailSubject = generatedSubject || `New Listing: ${publicAddress}`

    // email_campaigns: subject_line NOT NULL; campaign_format (CHECK one_off|drip|...) replaces
    // phantom campaign_type; audience_filter jsonb replaces phantom target_segment.
    const { data: campaign, error } = await supabase
      .from("email_campaigns")
      .insert({
        brokerage_id: brokerageId,
        agent_id: transaction.agent_id,
        campaign_name: `${params.campaignType} - ${listing.address}`,
        subject_line: emailSubject,
        campaign_format: "one_off",
        audience_filter: { segment: determineListingSegment(params.campaignType) },
        status: "draft",
      })
      .select()
      .single()

    if (error) throw error

    if (!generatedBody) {
      return { success: false, error: "AI failed to generate email content" }
    }

    // email_templates canonical columns: name/slug(NOT NULL)/subject/body/template_type(CHECK).
    const TEMPLATE_TYPE_MAP: Record<string, string> = {
      coming_soon: "offer",
      launch: "offer",
      open_house: "reminder",
      price_drop: "offer",
      sold: "closing",
    }
    const { data: template, error: templateError } = await supabase
      .from("email_templates")
      .insert({
        brokerage_id: brokerageId,
        name: `${params.campaignType} - ${listing.address}`,
        slug: `${params.campaignType}-${listing.id}-${Date.now()}`,
        template_type: TEMPLATE_TYPE_MAP[params.campaignType] ?? "followup",
        subject: emailSubject,
        body: `${heroHtml}${generatedBody}`,
        variables: {
          property_address: listing.address,
          property_city: listing.city,
          property_price: listing.price,
          property_bedrooms: listing.bedrooms,
          property_bathrooms: listing.bathrooms,
        },
      })
      .select()
      .single()

    if (templateError) throw templateError
    if (template) {
      const { error: linkError } = await supabase
        .from("email_campaigns")
        .update({ template_id: template.id })
        .eq("id", campaign.id)
      if (linkError) throw linkError
    }

    // A refused email_sends insert used to vanish: the campaign reported N
    // recipients while the queue the sender drains stayed empty.
    //
    // brokerage_id is stamped explicitly from `brokerageId` above — resolved
    // from the listing/transaction this session was allowed to READ (both
    // tables' SELECT policies are strictly tenant-scoped with no NULL escape),
    // so it is session-authorized, not inherited from params.transactionId.
    // Migration 052 installs a BEFORE INSERT trigger that would denormalize it
    // off email_campaigns, but it only fires when the column is NULL and runs
    // with the caller's rights; an email_sends row names a real contact and the
    // campaign that targeted them — recipient-targeting data — and the SELECT
    // policy's `brokerage_id IS NULL` branch publishes an unstamped row to every
    // signed-in user of every other brokerage. That guarantee should not rest on
    // a trigger.
    const uniqueRecipients = [...new Set(recipients.filter(Boolean))]
    let queued = 0
    for (const contactId of uniqueRecipients) {
      const { error: queueError } = await supabase.from("email_sends").insert({
        brokerage_id: brokerageId,
        campaign_id: campaign.id,
        contact_id: contactId,
        status: "queued",
      })
      if (queueError) {
        console.error("[prepareListingEmailCampaign] could not queue recipient:", queueError.message)
        continue
      }
      queued++
    }

    revalidatePath("/dashboard/listings")
    return {
      success: true,
      campaign_id: campaign.id,
      recipients: queued,
      recipientsRequested: uniqueRecipients.length,
      subject: emailSubject,
    }
  } catch (error) {
    console.error("Prepare listing email campaign error:", error)
    return { success: false, error: "Failed to prepare campaign" }
  }
}

/**
 * `transactionId` WAS ACCEPTED HERE AND READ BY NOTHING until 2026-08-24 — and it is
 * the only thing that knows WHO IS ALREADY ON THIS DEAL.
 *
 * Every branch below builds a marketing blast about one listing, and none of them
 * excluded that listing's own parties. So the seller of the home received the
 * "coming soon" and "price drop" campaigns about their own house, and the buyer under
 * contract received the launch blast for the property they are in escrow on. Those
 * are not cold prospects; they are clients mid-transaction, and a price-drop email is
 * the worst possible way for either of them to hear it.
 *
 * The deal's parties are resolved once and removed from whatever each branch returns.
 * The transaction read is TENANT-SCOPED on the listing's own brokerage (§4) — the
 * caller hands in a transaction id, and an id from another brokerage must resolve to
 * nothing rather than to that brokerage's contacts.
 *
 * The interest-signal reads below (open_house / price_drop) carry the same tenant
 * predicate: `buyer_behavior_log` has `brokerage_id` (scripts/schema-snapshot.ts)
 * and a listing/mls key alone would leak another tenant's viewers into the blast.
 */
async function getListingCampaignRecipients(
  transactionId: string,
  campaignType: string,
  listing: any,
): Promise<string[]> {
  const supabase = await createClient()

  const excluded = new Set<string>()
  if (transactionId) {
    const { data: deal, error: dealError } = await supabase
      .from("transactions")
      .select("contact_id, buyer_contact_id, seller_contact_id")
      .eq("id", transactionId)
      .eq("brokerage_id", listing.brokerage_id)
      .maybeSingle()
    // supabase-js RESOLVES refusals (§3): a swallowed error here would silently put
    // the deal's own parties back on the blast list.
    if (dealError) throw dealError
    for (const id of [deal?.contact_id, deal?.buyer_contact_id, deal?.seller_contact_id]) {
      if (id) excluded.add(id as string)
    }
  }
  const withoutDealParties = (ids: (string | null | undefined)[]) =>
    ids.filter((id): id is string => !!id && !excluded.has(id))

  if (campaignType === "coming_soon" || campaignType === "launch") {
    const { data: contacts, error: contactsError } = await supabase
      .from("contacts")
      .select("id")
      .eq("brokerage_id", listing.brokerage_id)
      .eq("status", "active")
      .gte("budget_max", (listing.price || 0) * 0.9)
      .lte("budget_min", (listing.price || 0) * 1.1)
    if (contactsError) throw contactsError
    return withoutDealParties((contacts ?? []).map((c) => c.id))
  }

  // ── TOMBSTONE (§1.1, 2026-09-01): the open_house and price_drop audiences read
  // `property_interactions` here. That table has ZERO writers anywhere in the tree
  // (its only trigger is BEFORE INSERT, which never fires because nothing inserts),
  // so both audiences were structurally empty forever. SURVIVOR:
  // `buyer_behavior_log` — the live twin, written by the preference learner and the
  // portal/CRM telemetry — which both reads below now query.
  //
  // The six other readers were repointed in wave 23 and the table was DROPPED
  // (m598, applied 2026-09-01) — buyer_behavior_log is the only home now.
  if (campaignType === "open_house" || campaignType === "price_drop") {
    const isOpenHouse = campaignType === "open_house"

    // Signal families come from the vocabulary owner (§6):
    //   price_drop  → VIEW only — "previous viewers" who should hear the new price;
    //   open_house  → VIEW ∪ SAVE — anyone who showed interest gets the invite.
    const signalTypes = isOpenHouse ? [...VIEW_SIGNALS, ...SAVE_SIGNALS] : [...VIEW_SIGNALS]

    // Recency floor: a price-drop nudge is only relevant to people whose interest is
    // CURRENT (30d — a viewer from last quarter has moved on, and "the price dropped
    // on a house you looked at in June" reads as surveillance). An open-house invite
    // tolerates a longer memory (90d — an event invitation to a past saver is a
    // welcome re-engagement, not a claim about their current search).
    const sinceDays = isOpenHouse ? 90 : 30
    const since = new Date(Date.now() - sinceDays * 86_400_000).toISOString()

    // DUAL KEY: buyer_behavior_log rows carry listing_id for our own inventory and
    // mls_number for external/IDX properties — a buyer who viewed this listing
    // through an IDX surface has mls_number stamped and listing_id null. The .or()
    // is built CONDITIONALLY: mls_number is IDX free text, and PostgREST .or()
    // grammar is string-parsed, so an unvalidated value is a filter-injection
    // surface (precedent: app/api/track/identify/route.ts:47-52). Only a value
    // matching the strict key shape may enter the grammar.
    const orKeys = [`listing_id.eq.${listing.id}`]
    const mls = typeof listing.mls_number === "string" ? listing.mls_number.trim() : ""
    if (mls && /^[A-Za-z0-9-]{1,32}$/.test(mls)) {
      orKeys.push(`mls_number.eq.${mls}`)
    }

    const { data: signals, error: signalsError } = await supabase
      .from("buyer_behavior_log")
      .select("contact_id")
      .eq("brokerage_id", listing.brokerage_id)
      .in("signal_type", signalTypes)
      .gte("created_at", since)
      .or(orKeys.join(","))
    if (signalsError) throw signalsError

    // A buyer who viewed five times is ONE recipient: dedupe locally before the
    // deal-party filter so the returned array carries no repeats.
    const unique = new Set<string>()
    for (const s of signals ?? []) {
      if (s.contact_id) unique.add(s.contact_id as string)
    }
    return withoutDealParties([...unique])
  }

  const { data: allContacts, error: allContactsError } = await supabase.from("contacts").select("id")
    .eq("brokerage_id", listing.brokerage_id).eq("status", "active").limit(100)
  if (allContactsError) throw allContactsError
  return withoutDealParties((allContacts ?? []).map((c) => c.id))
}

function determineListingSegment(campaignType: string): string {
  const segments: Record<string, string> = {
    coming_soon: "matching_buyers",
    launch: "all_database",
    open_house: "interested_buyers",
    price_drop: "previous_viewers",
    sold: "sphere",
  }
  return segments[campaignType] || "all_database"
}

// Imported at the foot (lane 93A) so the file:line references other files hold into this one stay true (ES imports hoist).
import { decideClaimedTenant } from "@/lib/platform/acting-context"
