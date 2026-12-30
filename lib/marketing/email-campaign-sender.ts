/**
 * lib/marketing/email-campaign-sender.ts
 *
 * THE EMAIL-CAMPAIGN SEND, made reachable — the loop audit found TWO dead
 * ends here: (1) scheduleEmailCampaign set status='scheduled' + send_date
 * but NOTHING ever consumed it (no cron read email_campaigns), and
 * (2) prepareListingEmailCampaign queued per-contact email_sends rows that
 * no worker drained — and its campaigns keep content in the linked
 * email_template, which the old action refused to send (it required
 * campaign.content). Scheduled campaigns simply never went out.
 *
 * ONE sender now serves both the manual action and the new
 * send-email-campaigns cron (keep-one):
 *   · html resolves campaign.content → email_templates.body fallback
 *   · recipients resolve from queued email_sends (listing campaigns,
 *     marked sent/failed per row) or newsletter_subscribers (broadcasts,
 *     deduped by email)
 *   · every message rides dispatchEmail — the ONE consent-gated egress
 *   · honest lifecycle: sending → sent with real counts; kernel event
 */
import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { KernelEvent } from "@/lib/kernel/events"
import { processKernelEvent } from "@/lib/kernel/notification-engine"
import {
  approvalFingerprint,
  decideScheduledSendAuthority,
  parseStandingAutomationPolicies,
  standingAutomationDigest,
  standingPolicySignerPermitted,
  STANDING_AUTOMATION_ACTIONS,
  STANDING_AUTOMATION_BROKERAGE_SENDER,
  SCHEDULED_SEND_HELD,
  type ScheduledSendDecision,
  type ScheduledSendFacts,
} from "@/lib/kernel/approval-authority"

type Svc = any

interface CampaignRow {
  id: string
  brokerage_id: string
  agent_id: string | null
  subject_line: string
  content: string | null
  template_id: string | null
  status: string
  audience_segment_id: string | null
  /** users.id of the person who composed the campaign. NOT the approver (159F5, R2D-02) — see resolveCampaignApprover. */
  created_by: string | null
  approval_status?: string | null
  preview_text?: string | null
  audience_filter?: unknown
  campaign_format?: string | null
}

const CAMPAIGN_COLUMNS = "id, brokerage_id, agent_id, subject_line, content, template_id, status, audience_segment_id, created_by, approval_status, preview_text, audience_filter, campaign_format"

/**
 * PURE (wave 159, lane Y10 — DG-08). The REVISION of an email campaign: the fields whose change makes it a different decision —
 * its claims (subject, preview, body, template), its recipients (segment, audience filter) and its sender (the campaign's agent)
 * and kind. An approval records the revision it approved (app/actions/email-campaigns.ts updateEmailCampaign); a scheduled send
 * goes out only when the revision now is the one approved, and every scheduled send cites the revision it sent.
 * @proofSeam scripts/wave159-y10-guard.ts and scripts/wave159-yrb-guard.ts compute the expected revision with it (review B2: the template body included); emailCampaignRevisionOf is its only product caller.
 */
export function emailCampaignRevision(row: Partial<Pick<CampaignRow, "subject_line" | "preview_text" | "content" | "template_id" | "audience_segment_id" | "audience_filter" | "agent_id" | "campaign_format">> & {
  /** Wave 159 round Y review (B2): the template's BODY as it reads now — what a campaign with no copy of its own actually sends.
   *  Load it with emailCampaignRevisionOf (never typed by hand); only counted while the campaign sends the template's words. */
  template_body?: string | null
}): string {
  return approvalFingerprint({
    subject_line: row.subject_line ?? null, preview_text: row.preview_text ?? null, content: row.content ?? null,
    template_id: row.template_id ?? null, audience_segment_id: row.audience_segment_id ?? null,
    audience_filter: row.audience_filter == null ? null : stableJson(row.audience_filter), agent_id: row.agent_id ?? null, campaign_format: row.campaign_format ?? null,
    // Wave 159 round Y review (B2): the revision hashed template_id but not the template's BODY, so editing the template after
    // approval sent the new words under the old approval. The body is part of the revision exactly when the campaign sends it
    // (resolveCampaignHtml: the campaign's own content wins; otherwise the template's body is the email).
    template_body: !row.content && row.template_id ? (row.template_body ?? null) : null,
  })
}

/** Never equals a real template body — a template that could not be read makes the revision differ from every approved one. */
const TEMPLATE_UNREADABLE = "\u0000template-unreadable"

/**
 * The campaign's revision WITH the template's current body read in (B2). The ONE way both sides compute it: the approval records
 * it (app/actions/email-campaigns.ts campaignRevisionAfter) and the scheduled send compares it (scheduledSendFacts). A refused
 * template read returns `ok: false` — the approval is not recorded, and the send's revision is the unreadable marker (held).
 */
export async function emailCampaignRevisionOf(svc: Svc, row: Parameters<typeof emailCampaignRevision>[0]): Promise<{ ok: true; revision: string } | { ok: false; error: string; revision: string }> {
  if (row.content || !row.template_id) return { ok: true, revision: emailCampaignRevision(row) }
  const { data, error } = await svc.from("email_templates").select("body").eq("id", row.template_id).maybeSingle()
  if (error) return { ok: false, error: error.message, revision: emailCampaignRevision({ ...row, template_body: TEMPLATE_UNREADABLE }) }
  return { ok: true, revision: emailCampaignRevision({ ...row, template_body: (data as { body: string | null } | null)?.body ?? null }) }
}
/** Key-sorted JSON at every depth — a jsonb audience filter reads the same however its keys were ordered. */
function stableJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(",")}]`
  if (v && typeof v === "object") return `{${Object.keys(v as object).sort().map((k) => `${JSON.stringify(k)}:${stableJson((v as Record<string, unknown>)[k])}`).join(",")}}`
  return JSON.stringify(v ?? null)
}

/** The cron's identity on every scheduled send it executes — recorded as the EXECUTOR, never as the approver (DG-08). */
export const SCHEDULED_SEND_EXECUTOR = "cron:send-email-campaigns" as const

async function resolveCampaignHtml(svc: Svc, campaign: CampaignRow): Promise<string | null> {
  if (campaign.content) return campaign.content
  if (!campaign.template_id) return null
  const { data: tpl } = await svc.from("email_templates")
    .select("body").eq("id", campaign.template_id).maybeSingle()
  return (tpl as { body: string | null } | null)?.body ?? null
}

/**
 * WAVE 159 (159E2, after 159A3's fix of the same defect in app/actions/email-campaigns.ts) — THE CAMPAIGN'S AGENT AS A PERSON.
 * email_campaigns.agent_id is an agents.id (FK → agents); the From address, the dispatcher's acting user (userId) and the brand
 * cascade's agentUserId all want a users.id. The two id spaces are DISJOINT (CLAUDE.md §3), so the old `users.id = agent_id` read
 * never matched a real campaign: the agent's own address was never used, and every send named an agents.id as its acting user.
 * Crossed here, ONCE, through agents.user_id, inside the campaign's own tenant. No agent on the campaign → no agent user (the
 * brokerage sends). An agent row that cannot be read, or is not on this brokerage's roster, REFUSES the send — a campaign does
 * not go out under a guessed identity (fail closed). The person's address is only the From preference: a refused read of it
 * falls back to the tenant's verified sender, as an unusable address always has.
 */
type CampaignAgentUser = { ok: true; userId: string | null; email: string | null }
async function campaignAgentUser(svc: Svc, campaign: CampaignRow): Promise<CampaignAgentUser | { ok: false; error: string }> {
  if (!campaign.agent_id) return { ok: true, userId: null, email: null }
  const { data: agent, error: agentErr } = await svc.from("agents")
    .select("user_id").eq("id", campaign.agent_id).eq("brokerage_id", campaign.brokerage_id).maybeSingle()
  if (agentErr) return { ok: false, error: `Not sent — we couldn't confirm whose campaign this is (${agentErr.message}). Try again in a moment.` }
  if (!agent) return { ok: false, error: "Not sent — the campaign's agent is not on this brokerage's roster. Choose one of your agents and send it again." }
  const userId = (agent as { user_id: string | null }).user_id ?? null
  if (!userId) return { ok: true, userId: null, email: null }
  const { data: u, error: userErr } = await svc.from("users").select("email").eq("id", userId).maybeSingle()
  if (userErr) console.error(`[email-campaign-sender] campaign ${campaign.id}: the agent's address could not be read (${userErr.message}) — the brokerage's sender is used`)
  return { ok: true, userId, email: (u as { email: string | null } | null)?.email ?? null }
}

export interface CampaignSendResult {
  ok: boolean
  sent: number
  failed: number
  recipients: number
  error: string | null
  /** DG-08: the scheduled send was HELD_UNAPPROVED (status paused, approval pending, approvers notified, owner task raised). */
  held?: boolean
  /** The standing policy's recipient ceiling was exceeded (the send stopped before any message). */
  overCeiling?: { recipients: number; ceiling: number }
}

/** Send one campaign now (service-side). Callers own auth; the consent gate
 *  lives inside dispatchEmail. Safe against double-send via the 'sending'
 *  status claim.
 *
 *  WAVE 159 (lane Y10 — DG-08, G159-N22): `executor` marks a SCHEDULED send (the cron). It goes out only on a recorded
 *  authority — a person's approval of the current revision, or a standing automation policy covering this exact class —
 *  decided by lib/kernel/approval-authority.ts decideScheduledSendAuthority; otherwise it is HELD_UNAPPROVED. The cron is
 *  recorded as the executor, and the person named on the send is the approver (or the policy's signer), never the cron. */
export async function sendCampaignNow(svc: Svc, campaignId: string, opts?: { sentBy?: string | null; executor?: typeof SCHEDULED_SEND_EXECUTOR; now?: Date }): Promise<CampaignSendResult> {
  const { data: c, error: campaignReadErr } = await svc.from("email_campaigns")
    .select(CAMPAIGN_COLUMNS)
    .eq("id", campaignId).maybeSingle()
  if (campaignReadErr) return { ok: false, sent: 0, failed: 0, recipients: 0, error: `Campaign read refused: ${campaignReadErr.message}` }
  const campaign = c as CampaignRow | null
  if (!campaign) return { ok: false, sent: 0, failed: 0, recipients: 0, error: "Campaign not found" }
  if (campaign.status === "sent" || campaign.status === "sending") {
    return { ok: false, sent: 0, failed: 0, recipients: 0, error: "Campaign already sent or sending" }
  }

  const html = await resolveCampaignHtml(svc, campaign)
  if (!html) return { ok: false, sent: 0, failed: 0, recipients: 0, error: "Campaign has no content (body or template)" }

  if (opts?.executor) return sendScheduledCampaign(svc, campaign, html, opts.executor, opts.now ?? new Date())

  // 159F5 (R2D-02): WHO approved what goes out — the recorded approver, else the person releasing it — never created_by.
  const approver = await resolveCampaignApprover(svc, campaign, opts?.sentBy ?? null)
  return deliverCampaign(svc, campaign, html, approver, { maxRecipients: null })
}

/**
 * The send itself, once WHO may release it is settled (the manual door's person, or the scheduled send's authority). The
 * standing policy's recipient ceiling (`maxRecipients`) is enforced on the resolved audience before the first message.
 */
async function deliverCampaign(svc: Svc, campaign: CampaignRow, html: string, approver: string | null, limits: { maxRecipients: number | null }): Promise<CampaignSendResult> {
  const campaignId = campaign.id
  // DG-08: a standing policy's ceiling — over it, the claim is released (the campaign returns to its prior status) and NOTHING
  // is sent; the scheduled-send door then holds it for a person's decision.
  const overCeiling = async (n: number): Promise<CampaignSendResult | null> => {
    if (limits.maxRecipients == null || n <= limits.maxRecipients) return null
    await sentinelWrite(svc, svc.from("email_campaigns").update({ status: campaign.status }).eq("id", campaignId), { table: "email_campaigns", flow: "email_campaign_status_restore", reason: "status restore on a refusal that is returned in the same step" })
    return { ok: false, sent: 0, failed: 0, recipients: 0, error: `Not sent — it would reach ${n} people, above the standing policy's ceiling of ${limits.maxRecipients}`, overCeiling: { recipients: n, ceiling: limits.maxRecipients } }
  }

  // THE ONE FINAL PHASE BEFORE THE SEND (wave 150, lane 150SZ — owner ruling R10, "every outward asset"). The same check every
  // publication door runs (checkDistributionPublication): the version staged by the final phase goes out as approved; anything
  // else is the person's own words and is re-checked for what no approval waives (a hard fair-housing finding, the tenant's
  // prohibited words, a lost disclosure). Read BEFORE the claim, so a refusal leaves the campaign exactly as it was. Fail closed:
  // a phase that cannot run refuses the send — "nobody checked" never goes out as "checked and fine".
  // 159E2: the phase also resolves WHO the campaign speaks as (campaignAgentUser — agents.id crossed to the person) and hands
  // that person back, so the brand it checks against and the send below name the same users.id.
  const preflight = await preflightCampaignCopy(svc, campaign, html, approver)
  if (!preflight.ok) return { ok: false, sent: 0, failed: 0, recipients: 0, error: preflight.error }
  const agentUser = preflight.agentUser

  // LV-COMMS G10 — AN AGENT'S CAMPAIGN STAYS WITHIN THE AGENT'S REACH: a campaign sent as an agent goes only to the contacts that
  // seat works (resolveAgentWorkListScope, the one oversight resolver). A tenant-wide seat keeps the tenant; a reach that cannot
  // be read sends nothing.
  let reach: Set<string> | null = null
  if (campaign.agent_id) {
    const held = async (error: string): Promise<CampaignSendResult> => {
      await sentinelWrite(svc, svc.from("email_campaigns").update({ status: campaign.status }).eq("id", campaignId), { table: "email_campaigns", flow: "email_campaign_status_restore", reason: "status restore on a refusal that is returned in the same step" })
      return { ok: false, sent: 0, failed: 0, recipients: 0, error }
    }
    if (!agentUser.userId) return held("Not sent — the agent this campaign is sent as could not be identified.")
    const who = await svc.from("users").select("user_type").eq("id", agentUser.userId).eq("brokerage_id", campaign.brokerage_id).maybeSingle()
    if (who.error || !who.data) return held("Not sent — the sending agent's seat could not be read.")
    const { resolveAgentWorkListScope } = await import("@/lib/auth/agent-work-oversight")
    const scope = await resolveAgentWorkListScope(svc as never, { userId: agentUser.userId, brokerageId: campaign.brokerage_id, userType: (who.data as { user_type?: string | null }).user_type })
    if (!scope.ok) return held(`Not sent — ${scope.error}`)
    if (scope.scope.kind !== "tenant") reach = new Set([campaign.agent_id, ...scope.scope.agentIds])
  }
  /** The contact ids of `ids` this campaign may reach; null when that could not be read. */
  const withinReach = async (ids: string[]): Promise<Set<string> | null> => {
    if (!reach) return new Set(ids)
    const out = new Set<string>()
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await svc.from("contacts").select("id").eq("brokerage_id", campaign.brokerage_id).in("agent_id", [...reach]).in("id", ids.slice(i, i + 200))
      if (error) return null
      for (const r of (data ?? []) as Array<{ id: string }>) out.add(r.id)
    }
    return out
  }
  const unread = async (): Promise<CampaignSendResult> => {
    await sentinelWrite(svc, svc.from("email_campaigns").update({ status: campaign.status }).eq("id", campaignId), { table: "email_campaigns", flow: "email_campaign_status_restore", reason: "status restore on a refusal that is returned in the same step" })
    return { ok: false, sent: 0, failed: 0, recipients: 0, error: "Not sent — whose contacts these are could not be checked." }
  }

  // Claim before the loop so a concurrent tick can't double-send.
  const { data: claimed, error: claimErr } = await svc.from("email_campaigns")
    .update({ status: "sending" })
    .eq("id", campaignId).neq("status", "sending").neq("status", "sent")
    .select("id").maybeSingle()
  if (claimErr) return { ok: false, sent: 0, failed: 0, recipients: 0, error: `Campaign claim refused: ${claimErr.message}` }
  if (!claimed) return { ok: false, sent: 0, failed: 0, recipients: 0, error: "Campaign claimed by another worker" }

  // From: the campaign agent's real address, else the tenant's configured
  // sender. NEVER a placeholder — this used to fall back to
  // "noreply@example.com", which SendGrid rejects as an unverified sender
  // identity AND which OVERRODE the brokerage's real configured from-address,
  // because sendEmail resolves `params.from || SENDGRID_FROM_EMAIL`. A tenant
  // with SendGrid fully set up still had every campaign fail at the provider.
  const { resolveOutboundSender, formatSender, isUsableSender, NO_SENDER_ERROR } =
    await import("@/lib/providers/outbound-sender")
  let fromEmail: string | null = isUsableSender(agentUser.email) ? agentUser.email : null
  let unreadable: string | null = null
  if (!fromEmail) {
    try {
      const sender = await resolveOutboundSender(svc, campaign.brokerage_id)
      fromEmail = sender ? formatSender(sender) : null
    } catch (err) {
      unreadable = err instanceof Error ? err.message : "sender_unreadable: nothing was sent."
    }
  }
  if (!fromEmail) {
    // Refuse before spending the tenant's quota to fail. The campaign returns
    // to its prior status so a human can configure a sender and re-run it.
    await sentinelWrite(svc, svc.from("email_campaigns").update({ status: campaign.status }).eq("id", campaignId), { table: "email_campaigns", flow: "email_campaign_status_restore", reason: "status restore on a refusal that is returned in the same step" })
    return { ok: false, sent: 0, failed: 0, recipients: 0, error: unreadable ?? NO_SENDER_ERROR }
  }

  const { dispatchEmail } = await import("@/lib/providers/dispatch")
  let sent = 0, failed = 0, recipients = 0

  // Path A — queued per-contact sends (listing campaigns)
  const { data: queued } = await svc.from("email_sends")
    .select("id, contact_id").eq("campaign_id", campaignId).eq("status", "queued").limit(2000)
  let queuedRows = (queued ?? []) as Array<{ id: string; contact_id: string | null }>
  if (reach && queuedRows.length > 0) {
    const mine = await withinReach(queuedRows.map((r) => r.contact_id).filter(Boolean) as string[])
    if (!mine) return unread()
    queuedRows = queuedRows.filter((r) => r.contact_id && mine.has(r.contact_id))
    if (queuedRows.length === 0) return unread()
  }

  if (queuedRows.length > 0) {
    const ceilingA = await overCeiling(queuedRows.length)
    if (ceilingA) return ceilingA
    for (const row of queuedRows) {
      let email: string | null = null
      if (row.contact_id) {
        const { data: contact } = await svc.from("contacts")
          .select("email").eq("id", row.contact_id).maybeSingle()
        email = (contact as { email: string | null } | null)?.email ?? null
      }
      if (!email) {
        await sentinelWrite(svc, svc.from("email_sends").update({ status: "failed" }).eq("id", row.id), { table: "email_sends", flow: "email_send_row", reason: "per-recipient failure row; counted as failed" })
        failed++
        continue
      }
      recipients++
      const result = await dispatchEmail({
        brokerageId: campaign.brokerage_id,
        userId: agentUser.userId ?? undefined,
        from: fromEmail,
        to: email,
        subject: campaign.subject_line,
        html,
        contactId: row.contact_id ?? undefined,
        channelPurpose: "campaign",
        systemSource: "email_campaign",
        metadata: { campaign_id: campaignId, email_send_id: row.id },
      })
      // THE PROVIDER ID IS THE ONLY THING THAT CAN CORRELATE AN OPEN BACK HERE.
      // dispatchEmail has returned it since the email branch stopped dropping it
      // on the floor, and this row is the one place it belongs — but nothing
      // wrote it, so email_sends.provider_message_id was NULL on every row.
      // Consequence, not theory: the bundle-attribution rollup
      // (app/api/cron/bundle-attribution-rollup/route.ts:147) looks the row up
      // BY this column to reach email_tracking, so the email leg of every
      // dispatch it has ever measured counted zero engagement, and the SendGrid
      // webhook had no id to stamp email_tracking.email_send_id with.
      //
      // `failed_at` and `error_message` are deliberately NOT written here. They
      // exist on the table and nothing in the tree reads either one, so filling
      // them would trade one orphan for two — a write with no reader is the
      // same defect as a read with no writer (CLAUDE.md §1), and the failure is
      // already on the record as status='failed'. Build the reader first.
      const { error: sendRowErr } = await svc.from("email_sends").update({
        status: result.success ? "sent" : "failed",
        ...(result.success && { sent_at: new Date().toISOString() }),
        provider_message_id: result.messageId ?? null,
      }).eq("id", row.id)
      if (sendRowErr) console.error(`[email-campaign-sender] per-recipient send outcome NOT recorded: ${sendRowErr.message}`)
      if (result.success) sent++; else failed++
    }
  } else if (campaign.audience_segment_id) {
    // Path B — segment-targeted send: recipients resolve from contact_segments.
    // Memberships are opened and closed by lib/marketing/segment-membership.ts —
    // reached from the workflow add_to_segment / remove_from_segment steps
    // (lib/workflow/adapters/segment-ops.ts) and from the agent-facing door on
    // the contact page (app/actions/contacts/segment-membership.ts).
    //
    // ACTIVE MEMBERS ONLY. `removed_at IS NULL` is the whole point of the
    // column: it used to be read here and written NOWHERE, so a contact added
    // to a segment received its campaigns forever. It is an AUDIENCE filter,
    // not a consent one — consent is checked per recipient inside dispatchEmail
    // (lib/kernel/compliance/check-suppression.ts), which is the last word and
    // which no segment membership can talk over.
    const { data: members, error: memberError } = await svc.from("contact_segments")
      .select("contact_id")
      .eq("segment_id", campaign.audience_segment_id)
      .eq("brokerage_id", campaign.brokerage_id)
      .is("removed_at", null)
      .limit(2000)
    if (memberError) {
      await sentinelWrite(svc, svc.from("email_campaigns").update({ status: campaign.status }).eq("id", campaignId), { table: "email_campaigns", flow: "email_campaign_status_restore", reason: "status restore on a refusal that is returned in the same step" })
      return { ok: false, sent: 0, failed: 0, recipients: 0, error: `Segment resolution failed: ${memberError.message}` }
    }
    const memberIds = [...new Set(((members ?? []) as Array<{ contact_id: string | null }>)
      .map((m) => m.contact_id).filter(Boolean))] as string[]
    if (memberIds.length === 0) {
      await sentinelWrite(svc, svc.from("email_campaigns").update({ status: campaign.status }).eq("id", campaignId), { table: "email_campaigns", flow: "email_campaign_status_restore", reason: "status restore on a refusal that is returned in the same step" })
      return { ok: false, sent: 0, failed: 0, recipients: 0, error: "No contacts in the target segment" }
    }
    const { data: segContacts, error: segContactsError } = await svc.from("contacts")
      .select("id, email")
      .in("id", memberIds)
      .eq("brokerage_id", campaign.brokerage_id)
    if (segContactsError) {
      await sentinelWrite(svc, svc.from("email_campaigns").update({ status: campaign.status }).eq("id", campaignId), { table: "email_campaigns", flow: "email_campaign_status_restore", reason: "status restore on a refusal that is returned in the same step" })
      return { ok: false, sent: 0, failed: 0, recipients: 0, error: `Segment contact lookup failed: ${segContactsError.message}` }
    }
    const inReach = await withinReach(((segContacts ?? []) as Array<{ id: string }>).map((r) => r.id))
    if (!inReach) return unread()
    const seenEmails = new Set<string>()
    const segRecipients = ((segContacts ?? []) as Array<{ id: string; email: string | null }>).filter((r) => inReach.has(r.id))
      .filter((r) => r.email && !seenEmails.has(r.email) && seenEmails.add(r.email))
    if (segRecipients.length === 0) {
      await sentinelWrite(svc, svc.from("email_campaigns").update({ status: campaign.status }).eq("id", campaignId), { table: "email_campaigns", flow: "email_campaign_status_restore", reason: "status restore on a refusal that is returned in the same step" })
      return { ok: false, sent: 0, failed: 0, recipients: 0, error: "No segment contacts have an email address" }
    }
    const ceilingB = await overCeiling(segRecipients.length)
    if (ceilingB) return ceilingB
    for (const contact of segRecipients) {
      recipients++
      const result = await dispatchEmail({
        brokerageId: campaign.brokerage_id,
        userId: agentUser.userId ?? undefined,
        from: fromEmail,
        to: contact.email as string,
        subject: campaign.subject_line,
        html,
        contactId: contact.id,
        channelPurpose: "campaign",
        systemSource: "email_campaign",
        metadata: { campaign_id: campaignId, segment_id: campaign.audience_segment_id },
      })
      if (result.success) sent++; else failed++
    }
  } else {
    // Path C — broadcast to the subscriber list (deduped by email)
    let subscriberQuery = svc.from("newsletter_subscribers")
      .select("id, email, contact_id")
      .eq("brokerage_id", campaign.brokerage_id)
      .eq("status", "subscribed")
    if (campaign.agent_id) subscriberQuery = subscriberQuery.eq("agent_id", campaign.agent_id)
    const { data: subs } = await subscriberQuery
    const seen = new Set<string>()
    const uniqueSubs = ((subs ?? []) as Array<{ id: string; email: string; contact_id: string | null }>)
      .filter((s) => s.email && !seen.has(s.email) && seen.add(s.email))
    if (uniqueSubs.length === 0) {
      await sentinelWrite(svc, svc.from("email_campaigns").update({ status: campaign.status }).eq("id", campaignId), { table: "email_campaigns", flow: "email_campaign_status_restore", reason: "status restore on a refusal that is returned in the same step" })
      return { ok: false, sent: 0, failed: 0, recipients: 0, error: "No subscribed recipients" }
    }
    const ceilingC = await overCeiling(uniqueSubs.length)
    if (ceilingC) return ceilingC
    for (const sub of uniqueSubs) {
      recipients++
      const result = await dispatchEmail({
        brokerageId: campaign.brokerage_id,
        userId: agentUser.userId ?? undefined,
        from: fromEmail,
        to: sub.email,
        subject: campaign.subject_line,
        html,
        contactId: sub.contact_id ?? undefined,
        channelPurpose: "campaign",
        systemSource: "email_campaign",
        metadata: { campaign_id: campaignId, subscriber_id: sub.id },
      })
      if (sub.contact_id) {
        // `subject` is NOT copied onto the send row (wave 26, §1 duplicate):
        // it is email_campaigns.subject_line, read at :57 and dispatched at
        // :238 above — campaign_id is the join, the campaign is the survivor.
        await sentinelWrite(svc, svc.from("newsletter_sends").insert({
          brokerage_id: campaign.brokerage_id,
          contact_id: sub.contact_id,
          campaign_id: campaignId,
          status: result.success ? "sent" : "failed",
          // Same reason as the email_sends update above, and the same column
          // publish-newsletters already fills: without the provider id, the
          // SendGrid webhook cannot find this row when the recipient opens it,
          // so opened_at/clicked_at stayed NULL and every rate derived from
          // them was a permanent zero.
          provider_message_id: result.messageId ?? null,
          sent_at: result.success ? new Date().toISOString() : null,
        }), { table: "newsletter_sends", flow: "newsletter_send_row", reason: "per-recipient send row after the dispatch already happened" })
      }
      if (result.success) sent++; else failed++
    }
  }

  // WHAT THE SENDER KNOWS, AND NOTHING MORE (wave 159, lane 159K2 follow-up 2). `sent` is the number of messages the mail
  // provider ACCEPTED — a hand-over, not a delivery. It used to be written into delivered_count, and the Command Center read
  // `delivered_count > 0` as "Delivered". delivered_count is now written ONLY from the provider's own delivery events
  // (lib/outcomes/provider-event-fanout.ts rollUpEmailCampaignDelivery, reached from app/api/webhooks/sendgrid-events). The
  // accepted number has no column (OWNER SQL PACKET supabase/migrations/m1360, NOT APPLIED): this send returns it to its caller as
  // `sent`, and afterwards it is DERIVED from the outcome ledger — every claim dispatchEmail opened for this campaign
  // (lib/outcomes/reconciliation.ts emailClaimEntity). It is never folded into delivered_count.
  const { error: campaignSentErr } = await svc.from("email_campaigns").update({
    status: "sent",
    sent_at: new Date().toISOString(),
    recipient_count: recipients,
  }).eq("id", campaignId)
  if (campaignSentErr) console.error(`[email-campaign-sender] campaign sent but NOT marked sent (it stays 'sending'): ${campaignSentErr.message}`)

  // THE ONE FINAL PHASE'S PUBLICATION RECORD (wave 150, lane 150SZ — R10 "every outward asset"; `email_campaign` was the one
  // asset kind of lib/marketing/humanize-final.ts HUMANIZE_ASSET_KINDS with no door). The version that actually went out is
  // recorded through the SAME door the newsletter send uses (recordDoorPublication → recordDistributionPublication): a staged
  // humanized final that matches is marked published; anything else becomes its own human-approved version. Never undoes a send.
  if (sent > 0) {
    try {
      const { recordDoorPublication } = await import("@/lib/marketing/humanize-final")
      const rec = await recordDoorPublication(svc, {
        brokerageId: campaign.brokerage_id, assetKind: "email_campaign", assetTable: "email_campaigns", assetId: campaignId, content: html,
        approvedBy: approver, approvedAt: null, via: "email_campaign_send", ref: null,
      })
      if (!rec.ok) console.error(`[email-campaign-sender] campaign ${campaignId} sent, but the version that went out was NOT recorded: ${rec.error}`)
    } catch (e) {
      console.error(`[email-campaign-sender] campaign ${campaignId}: version record threw: ${(e as Error)?.message ?? e}`)
    }
  }

  await processKernelEvent({
    event: KernelEvent.EMAIL_CAMPAIGN_SENT,
    brokerageId: campaign.brokerage_id,
    entityType: "newsletter_campaign",
    entityId: campaignId,
  }).catch(() => { /* non-blocking */ })

  return { ok: true, sent, failed, recipients, error: null }
}

/**
 * The pre-send half of the ONE final phase for a campaign (R10). The person who sends (sendEmailCampaign) IS its approval; a
 * SCHEDULED send arrives here only with the person its recorded authority names (sendScheduledCampaign — the approver of this
 * revision, or the standing policy's signer; never the cron). The check refuses only what no approval waives. Never throws.
 */
async function preflightCampaignCopy(svc: Svc, campaign: CampaignRow, html: string, approver: string | null): Promise<{ ok: true; agentUser: CampaignAgentUser } | { ok: false; error: string }> {
  try {
    const agentUser = await campaignAgentUser(svc, campaign)
    if (!agentUser.ok) return { ok: false, error: agentUser.error }
    const { checkDistributionPublication, resolveTenantBrandForFinal } = await import("@/lib/marketing/humanize-final")
    const brand = await resolveTenantBrandForFinal(svc, { brokerageId: campaign.brokerage_id, agentUserId: agentUser.userId })
    if (brand.error) console.warn(`[email-campaign-sender] campaign ${campaign.id}: ${brand.error}`)
    const check = await checkDistributionPublication(svc, {
      brokerageId: campaign.brokerage_id, assetKind: "email_campaign", assetTable: "email_campaigns", assetId: campaign.id, content: html,
      approval: { approved: true, by: approver, at: null }, tenantBrand: brand.brand,
    })
    return check.ok ? { ok: true, agentUser } : { ok: false, error: `Not sent — ${check.reason}` }
  } catch (e) {
    return { ok: false, error: `Not sent — the final copy check could not run (${(e as Error)?.message ?? String(e)})` }
  }
}

/**
 * WHO APPROVED THIS CAMPAIGN (wave 159, lane 159F5 — R2D-02). The version record and the final phase used to name
 * `created_by` — the COMPOSER — as the approver, so a campaign nobody approved went on record as approved by whoever typed it.
 * email_campaigns has no approved_by column (adding one is a migration, and the table's write policies are OWNER-HELD with lane
 * 159B2), so the approver is READ from the receipts the approval doors already write (agent_action_ledger, executed rows on this
 * campaign in its own tenant):
 *   · approval_status 'approved' → the actor of the latest approval decision — compliance.campaign.approve (withComplianceWrite)
 *     or email.campaign.update — whose detail.approval_decision is 'approved';
 *   · otherwise → the person releasing it now (`sentBy`, the manual send), else the person who scheduled it
 *     (email.campaign.schedule) for the cron;
 *   · nothing recorded → null: "no approver on record" is said as null, never guessed as the composer.
 * A ledger that cannot be read is logged and treated as nothing recorded (the send's gates are upstream; this names a person).
 * Exported for the driven guard (scripts/wave159-f5-guard.ts) and any caller that must show the approver.
 */
export async function resolveCampaignApprover(svc: Svc, campaign: { id: string; brokerage_id: string; approval_status?: string | null }, sentBy: string | null): Promise<string | null> {
  type LedgerRow = { action: string; actor_user_id: string | null; detail: Record<string, unknown> | null; created_at: string | null }
  const { data, error } = await svc.from("agent_action_ledger")
    .select("action, actor_user_id, detail, created_at")
    .eq("brokerage_id", campaign.brokerage_id).eq("subject_id", campaign.id).eq("status", "executed")
    .in("action", ["compliance.campaign.approve", "email.campaign.update", "email.campaign.schedule"])
    .order("created_at", { ascending: false }).limit(50)
  if (error) console.error(`[email-campaign-sender] campaign ${campaign.id}: approval receipts unreadable (${error.message}) — no recorded approver`)
  const rows: LedgerRow[] = error ? [] : ((data ?? []) as LedgerRow[])
  if (campaign.approval_status === "approved") {
    const decision = rows.find((r) => r.action !== "email.campaign.schedule" && (r.detail as { approval_decision?: unknown } | null)?.approval_decision === "approved")
    if (decision?.actor_user_id) return decision.actor_user_id
  }
  if (sentBy) return sentBy
  return rows.find((r) => r.action === "email.campaign.schedule")?.actor_user_id ?? null
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// A SCHEDULER IS NOT AN APPROVER (wave 159, lane Y10 — owner ruling DG-08, gate G159-N22)
//
// Before this, the cron called sendCampaignNow with nobody releasing it, and resolveCampaignApprover fell back to whoever
// SCHEDULED the campaign — or to null, which the final copy check took as `approved: true, by: null`: a send nobody approved
// went out as approved. Now a scheduled send:
//   1. gathers its facts — the campaign's current revision (emailCampaignRevision), the latest PERSON's approval decision on
//      the ledger with the revision it approved and whether that person may STILL approve it (the C5 tiers narrowed to reach,
//      or the compliance officer's seat), and every standing automation policy with its digest, signing receipt, revocation
//      and whether its signer still holds a brokerage approver seat;
//   2. asks lib/kernel/approval-authority.ts decideScheduledSendAuthority;
//   3. HELD_UNAPPROVED → status 'paused' + approval_status 'pending' (the existing vocabulary — the campaign now sits in the
//      unified approvals queue, `em:`), an in-app notification to each approver in reach, and a task for the campaign's agent;
//      an `email.campaign.scheduled_hold` ledger row records it with every reason. Nothing is sent;
//   4. otherwise the send runs under ONE ledger row (`email.campaign.scheduled_send`): actor = system, systemSource = the cron
//      (EXECUTOR ONLY), detail.authorized_by = the person or the standing policy (id, digest, signer), detail.revision = the
//      revision sent. The final copy check and the version record name the approver (or the policy's signer), never the cron.
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════

/** May this person STILL approve this campaign? The same tests the approval doors run, at send time (permission changes). */
async function approverStillPermitted(svc: Svc, campaign: CampaignRow, userId: string, action: string): Promise<{ ok: boolean; note: string | null }> {
  try {
    if (action === "compliance.campaign.approve") {
      const { data: u, error } = await svc.from("users").select("user_type, brokerage_id").eq("id", userId).maybeSingle()
      if (error) return { ok: false, note: `their seat could not be read (${error.message})` }
      const { toCanonicalRole } = await import("@/lib/security/types")
      const row = u as { user_type: string | null; brokerage_id: string | null } | null
      if (!row || row.brokerage_id !== campaign.brokerage_id) return { ok: false, note: "they are no longer in this brokerage" }
      return toCanonicalRole(String(row.user_type ?? "")) === "compliance_officer" ? { ok: true, note: null } : { ok: false, note: "they no longer hold the compliance officer seat" }
    }
    const { approverFor, permittedApproversInReach } = await import("@/lib/kernel/approval-authority")
    const scope = campaign.agent_id ? { agentId: campaign.agent_id } : {}
    const decision = await approverFor({ brokerageId: campaign.brokerage_id, assetKind: "publication", scope, client: svc })
    if (!decision.ok) return { ok: false, note: decision.reason }
    const inReach = await permittedApproversInReach(svc, campaign.brokerage_id, decision, scope)
    return inReach.includes(userId) ? { ok: true, note: null } : { ok: false, note: "they are no longer an approver of this campaign" }
  } catch (e) {
    return { ok: false, note: `their authority could not be checked (${(e as Error)?.message ?? String(e)})` }
  }
}

/** The facts decideScheduledSendAuthority judges — each READ here, fail closed (a refused read authorizes nothing). */
async function scheduledSendFacts(svc: Svc, campaign: CampaignRow, now: Date): Promise<ScheduledSendFacts & { readProblems: string[] }> {
  const readProblems: string[] = []
  // B2: the revision includes the template's body, so a template edited after approval is a different revision (held).
  const rev = await emailCampaignRevisionOf(svc, campaign)
  if (!rev.ok) readProblems.push(`its template could not be read (${rev.error})`)
  const revision = rev.revision

  // ── a person's approval (the latest decision on the ledger, with the revision it approved) ──
  let humanApproval: ScheduledSendFacts["humanApproval"] = null
  if (campaign.approval_status === "approved") {
    const { data, error } = await svc.from("agent_action_ledger")
      .select("action, actor_type, actor_user_id, detail, created_at")
      .eq("brokerage_id", campaign.brokerage_id).eq("subject_id", campaign.id).eq("status", "executed")
      .in("action", ["compliance.campaign.approve", "email.campaign.update"])
      .order("created_at", { ascending: false }).limit(50)
    if (error) readProblems.push(`its approval record could not be read (${error.message})`)
    type Row = { action: string; actor_type: string | null; actor_user_id: string | null; detail: Record<string, unknown> | null }
    const latest = (error ? [] : ((data ?? []) as Row[])).find((r) => typeof r.detail?.approval_decision === "string")
    if (latest && latest.detail?.approval_decision === "approved") {
      const who = latest.actor_user_id && latest.actor_type === "user"
        ? await approverStillPermitted(svc, campaign, latest.actor_user_id, latest.action)
        : { ok: false, note: null }
      const approvedRevision = latest.detail?.revision
      humanApproval = {
        approverUserId: latest.actor_user_id, actorType: latest.actor_type,
        revision: typeof approvedRevision === "string" ? approvedRevision : null,
        stillPermitted: who.ok, permissionNote: who.note,
      }
    }
  }

  // ── the standing policies, their signatures and revocations ──
  const policies: ScheduledSendFacts["policies"] = []
  const { data: st, error: stErr } = await svc.from("brokerage_settings").select("settings").eq("brokerage_id", campaign.brokerage_id).maybeSingle()
  if (stErr) readProblems.push(`the standing automation policies could not be read (${stErr.message})`)
  const stored = stErr ? [] : parseStandingAutomationPolicies((st as { settings?: unknown } | null)?.settings)
  if (stored.length > 0) {
    const { data: rc, error: rcErr } = await svc.from("agent_action_ledger")
      .select("action, actor_type, actor_user_id, detail")
      .eq("brokerage_id", campaign.brokerage_id).eq("status", "executed")
      .in("action", [STANDING_AUTOMATION_ACTIONS.record, STANDING_AUTOMATION_ACTIONS.revoke]).limit(500)
    if (rcErr) readProblems.push(`the standing policies' signing records could not be read (${rcErr.message})`)
    type Receipt = { action: string; actor_type: string | null; actor_user_id: string | null; detail: Record<string, unknown> | null }
    const receipts = rcErr ? [] : ((rc ?? []) as Receipt[])
    for (const p of stored) {
      const { digest: _d, revoked_at: _ra, revoked_by: _rb, revoke_reason: _rr, ...body } = p
      const recomputed = await standingAutomationDigest(body)
      const signer = await standingPolicySignerPermitted(svc, campaign.brokerage_id, p.signed_by)
      policies.push({
        policy: p,
        digestMatches: recomputed === p.digest,
        receiptMatches: receipts.some((r) => r.action === STANDING_AUTOMATION_ACTIONS.record && r.actor_type === "user" && r.actor_user_id === p.signed_by && r.detail?.policy_id === p.id && r.detail?.digest === p.digest),
        revokedOnLedger: receipts.some((r) => r.action === STANDING_AUTOMATION_ACTIONS.revoke && r.detail?.policy_id === p.id),
        signerStillPermitted: signer.ok,
      })
    }
  }

  // ── the class of this send: audience, template (is the copy the template's own?), sender ──
  const { data: q, error: qErr } = await svc.from("email_sends").select("id").eq("campaign_id", campaign.id).eq("status", "queued").limit(1)
  if (qErr) readProblems.push(`its recipient queue could not be read (${qErr.message})`)
  const handPicked = qErr ? true : ((q ?? []) as unknown[]).length > 0
  let copyFromTemplate = false
  if (campaign.template_id) {
    if (!campaign.content) copyFromTemplate = true
    else {
      const { data: tpl } = await svc.from("email_templates").select("body").eq("id", campaign.template_id).maybeSingle()
      copyFromTemplate = (tpl as { body: string | null } | null)?.body === campaign.content
    }
  }
  return {
    now, channel: "email", purpose: campaign.campaign_format ?? null, revision,
    audience: { segmentId: campaign.audience_segment_id ?? null, subscriberList: !campaign.audience_segment_id && !handPicked, handPicked },
    templateId: campaign.template_id ?? null, copyFromTemplate,
    sender: campaign.agent_id ?? STANDING_AUTOMATION_BROKERAGE_SENDER,
    humanApproval, policies, readProblems,
  }
}

/** Gather, decide — a refused read is a HOLD (fail closed), never a pass. */
async function authorizeScheduledCampaignSend(svc: Svc, campaign: CampaignRow, now: Date): Promise<ScheduledSendDecision> {
  const facts = await scheduledSendFacts(svc, campaign, now)
  const decision = decideScheduledSendAuthority(facts)
  if (decision.decision !== SCHEDULED_SEND_HELD && facts.readProblems.length > 0 && decision.basis === "standing_policy") {
    // A policy cannot authorize a send whose class could not be read in full.
    return { decision: SCHEDULED_SEND_HELD, revision: facts.revision, reasons: [...facts.readProblems] }
  }
  return decision.decision === SCHEDULED_SEND_HELD ? { ...decision, reasons: [...facts.readProblems, ...decision.reasons] } : decision
}

/**
 * HELD_UNAPPROVED (DG-08): the campaign stops (scheduled → paused, approval pending — counted), each approver in reach gets an
 * in-app notification, the campaign's agent gets a task, and one ledger row records the hold with its reasons. Nothing is sent.
 */
async function holdScheduledCampaign(svc: Svc, campaign: CampaignRow, held: { revision: string; reasons: string[] }, executor: string, now: Date): Promise<CampaignSendResult> {
  const nowIso = now.toISOString()
  const reasonText = held.reasons.length ? held.reasons.join("; ") : "no recorded approval"
  const subject = (campaign.subject_line ?? "").trim() || "Untitled campaign"
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  type Hold = { held: number; notified: number; taskId: string | null; problems: string[] }
  const out = await withActionLedger<Hold>(
    {
      brokerageId: campaign.brokerage_id, action: "email.campaign.scheduled_hold", actor: { type: "system" },
      subject: { type: "email_campaign", id: campaign.id }, reasonCode: "SCHEDULED_CONTENT_PUBLISH", systemSource: executor,
      riskClass: "COMMUNICATION", channel: "email", reasonDetail: `${SCHEDULED_SEND_HELD}: ${reasonText}`.slice(0, 500),
      cycle: `scheduled_send_held:${campaign.id}:${held.revision}`,
      detail: { decision: SCHEDULED_SEND_HELD, executor, executor_role: "executor_only", revision: held.revision, reasons: held.reasons },
    },
    async (): Promise<Hold> => {
      const problems: string[] = []
      // 1 · stop it: the existing vocabulary — paused, awaiting a person's decision (counted; only the scheduled row moves).
      const { data: rows, error: holdErr } = await svc.from("email_campaigns")
        .update({ status: "paused", approval_status: "pending", updated_at: nowIso })
        .eq("id", campaign.id).eq("brokerage_id", campaign.brokerage_id).eq("status", "scheduled")
        .select("id")
      if (holdErr) problems.push(`the hold was not saved (${holdErr.message})`)
      const heldRows = holdErr ? 0 : ((rows ?? []) as unknown[]).length
      // 2 · tell the people who can approve it.
      let notified = 0
      try {
        const { approverFor, permittedApproversInReach } = await import("@/lib/kernel/approval-authority")
        const scope = campaign.agent_id ? { agentId: campaign.agent_id } : {}
        const decision = await approverFor({ brokerageId: campaign.brokerage_id, assetKind: "publication", scope, client: svc })
        const to = decision.ok ? (await permittedApproversInReach(svc, campaign.brokerage_id, decision, scope)).slice(0, 10) : []
        if (!decision.ok) problems.push(`its approvers could not be found (${decision.reason})`)
        if (to.length > 0) {
          const { data: n, error: nErr } = await svc.from("notifications").insert(to.map((user_id) => ({
            user_id, brokerage_id: campaign.brokerage_id, type: "scheduled_campaign_held",
            title: "A scheduled email was held — it needs approval",
            body: `"${subject}" was due to send, but it has no recorded approval of this version, so nothing was sent. Why: ${reasonText}. Approve it in Approvals, then schedule it again.`.slice(0, 1000),
            entity_type: "email_campaign", entity_id: campaign.id, channel: "in_app", priority: "high",
          }))).select("id")
          if (nErr) problems.push(`the approvers were not notified (${nErr.message})`)
          notified = nErr ? 0 : ((n ?? []) as unknown[]).length
        }
      } catch (e) {
        problems.push(`the approvers were not notified (${(e as Error)?.message ?? String(e)})`)
      }
      // 3 · the owner's task (the campaign's agent). A brokerage campaign's task is its approvals-queue item (approval pending).
      let taskId: string | null = null
      if (campaign.agent_id) {
        const tag = `email_campaign:${campaign.id}`
        const { data: open, error: openErr } = await svc.from("tasks").select("id").eq("brokerage_id", campaign.brokerage_id)
          .eq("source", "scheduled_send_held").eq("status", "pending").contains("tags", [tag]).limit(1)
        if (openErr) problems.push(`open tasks could not be checked (${openErr.message})`)
        const existing = ((open ?? []) as Array<{ id: string }>)[0]
        if (existing) taskId = existing.id
        else if (!openErr) {
          const { data: t, error: tErr } = await svc.from("tasks").insert({
            brokerage_id: campaign.brokerage_id, assigned_to_agent_id: campaign.agent_id, assignee_type: "agent",
            title: `Get "${subject}" approved — its scheduled send was held`.slice(0, 200),
            description: `The scheduled send did not go out: ${reasonText}. Ask an approver to approve this version in Approvals, then schedule it again.`.slice(0, 1000),
            priority: "high", status: "pending", source: "scheduled_send_held", auto_generated: true, tags: [SCHEDULED_SEND_HELD.toLowerCase(), tag],
          }).select("id").maybeSingle()
          if (tErr) problems.push(`the owner's task was not created (${tErr.message})`)
          taskId = ((t as { id?: string } | null)?.id) ?? null
        }
      }
      return { held: heldRows, notified, taskId, problems }
    },
    {
      settle: (h) => ({ status: "skipped", outcome: SCHEDULED_SEND_HELD, error: h.problems.length ? h.problems.join("; ") : null }),
      // A hold that cannot be recorded still sends NOTHING (fail closed); the campaign stays scheduled and is judged again next run.
      replay: (claim) => ({ held: 0, notified: 0, taskId: null, problems: [claim.kind === "refused" ? `the hold could not be recorded (${claim.error}) — nothing was sent, and it is judged again at the next run` : "this hold is already being recorded"] }),
    },
    { client: svc },
  )
  return { ok: false, sent: 0, failed: 0, recipients: 0, held: true, error: `${SCHEDULED_SEND_HELD} — not sent: ${reasonText}${out.problems.length ? ` (also: ${out.problems.join("; ")})` : ""}` }
}

/** The scheduled send: authorized (and cited) or held. The cron is the executor, never the approver. */
async function sendScheduledCampaign(svc: Svc, campaign: CampaignRow, html: string, executor: string, now: Date): Promise<CampaignSendResult> {
  const auth = await authorizeScheduledCampaignSend(svc, campaign, now)
  if (auth.decision === SCHEDULED_SEND_HELD) return holdScheduledCampaign(svc, campaign, auth, executor, now)
  const approver = auth.basis === "human_approval" ? auth.approverUserId : auth.signerUserId
  const authorizedBy = auth.basis === "human_approval"
    ? { basis: "human_approval", approver_user_id: auth.approverUserId }
    : { basis: "standing_policy", policy_id: auth.policyId, policy_digest: auth.policyDigest, signed_by: auth.signerUserId, signed_at: auth.signedAt, max_recipients: auth.maxRecipients }
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  const r = await withActionLedger<CampaignSendResult>(
    {
      brokerageId: campaign.brokerage_id, action: "email.campaign.scheduled_send", actor: { type: "system" },
      subject: { type: "email_campaign", id: campaign.id }, reasonCode: "SCHEDULED_CONTENT_PUBLISH", systemSource: executor,
      riskClass: "COMMUNICATION", channel: "email", approvalBasis: auth.basis === "human_approval" ? "human_approval" : "standing_authority",
      reasonDetail: auth.basis === "human_approval" ? `scheduled send of revision ${auth.revision}, approved by a person` : `scheduled send of revision ${auth.revision} under standing policy ${auth.policyId}`,
      cycle: `scheduled_send:${campaign.id}:${auth.revision}`,
      detail: { executor, executor_role: "executor_only", authorized_by: authorizedBy, revision: auth.revision },
    },
    () => deliverCampaign(svc, campaign, html, approver, { maxRecipients: auth.maxRecipients }),
    {
      settle: (x) => (x.ok ? { status: "executed", outcome: "scheduled_campaign_sent", error: null } : { status: "failed", outcome: x.overCeiling ? "over_standing_ceiling" : "scheduled_campaign_not_sent", error: x.error }),
      replay: (claim) => ({ ok: false, sent: 0, failed: 0, recipients: 0, error: claim.kind === "refused" ? `Not sent — the send could not be recorded on the action ledger (${claim.error})` : "Not sent — this version's scheduled send is already recorded (never sent twice)" }),
    },
    { client: svc },
  )
  if (r.overCeiling) {
    return holdScheduledCampaign(svc, campaign, { revision: auth.revision, reasons: [`it would reach ${r.overCeiling.recipients} people, above the standing policy's ceiling of ${r.overCeiling.ceiling} — a person must approve a send that large`] }, executor, now)
  }
  return r
}

/** Cron work: every scheduled campaign whose send_date has arrived goes out — on a recorded authority, or it is held (DG-08). */
export async function runScheduledEmailCampaigns(svc: Svc, opts?: { now?: Date }): Promise<{ campaignsSent: number; campaignErrors: number; campaignsHeld: number }> {
  const out = { campaignsSent: 0, campaignErrors: 0, campaignsHeld: 0 }
  const now = opts?.now ?? new Date()
  const { data: due, error: dueErr } = await svc.from("email_campaigns")
    .select("id")
    .eq("status", "scheduled")
    .lte("send_date", now.toISOString())
    .limit(10)
  if (dueErr) {
    console.error(`[email-campaign-sender] due campaigns could not be read: ${dueErr.message}`)
    out.campaignErrors++
    return out
  }
  for (const row of ((due ?? []) as Array<{ id: string }>)) {
    const r = await sendCampaignNow(svc, row.id, { executor: SCHEDULED_SEND_EXECUTOR, now })
    if (r.ok) out.campaignsSent++
    else if (r.held) out.campaignsHeld++
    else out.campaignErrors++
  }
  return out
}
