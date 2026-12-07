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
  /** users.id of the person who composed / scheduled the campaign — the approval evidence the version record carries. */
  created_by: string | null
}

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
}

/** Send one campaign now (service-side). Callers own auth; the consent gate
 *  lives inside dispatchEmail. Safe against double-send via the 'sending'
 *  status claim. */
export async function sendCampaignNow(svc: Svc, campaignId: string): Promise<CampaignSendResult> {
  const { data: c, error: campaignReadErr } = await svc.from("email_campaigns")
    .select("id, brokerage_id, agent_id, subject_line, content, template_id, status, audience_segment_id, created_by")
    .eq("id", campaignId).maybeSingle()
  if (campaignReadErr) return { ok: false, sent: 0, failed: 0, recipients: 0, error: `Campaign read refused: ${campaignReadErr.message}` }
  const campaign = c as CampaignRow | null
  if (!campaign) return { ok: false, sent: 0, failed: 0, recipients: 0, error: "Campaign not found" }
  if (campaign.status === "sent" || campaign.status === "sending") {
    return { ok: false, sent: 0, failed: 0, recipients: 0, error: "Campaign already sent or sending" }
  }

  const html = await resolveCampaignHtml(svc, campaign)
  if (!html) return { ok: false, sent: 0, failed: 0, recipients: 0, error: "Campaign has no content (body or template)" }

  // THE ONE FINAL PHASE BEFORE THE SEND (wave 150, lane 150SZ — owner ruling R10, "every outward asset"). The same check every
  // publication door runs (checkDistributionPublication): the version staged by the final phase goes out as approved; anything
  // else is the person's own words and is re-checked for what no approval waives (a hard fair-housing finding, the tenant's
  // prohibited words, a lost disclosure). Read BEFORE the claim, so a refusal leaves the campaign exactly as it was. Fail closed:
  // a phase that cannot run refuses the send — "nobody checked" never goes out as "checked and fine".
  // 159E2: the phase also resolves WHO the campaign speaks as (campaignAgentUser — agents.id crossed to the person) and hands
  // that person back, so the brand it checks against and the send below name the same users.id.
  const preflight = await preflightCampaignCopy(svc, campaign, html)
  if (!preflight.ok) return { ok: false, sent: 0, failed: 0, recipients: 0, error: preflight.error }
  const agentUser = preflight.agentUser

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
  if (!fromEmail) {
    const sender = await resolveOutboundSender(svc, campaign.brokerage_id)
    fromEmail = sender ? formatSender(sender) : null
  }
  if (!fromEmail) {
    // Refuse before spending the tenant's quota to fail. The campaign returns
    // to its prior status so a human can configure a sender and re-run it.
    await sentinelWrite(svc, svc.from("email_campaigns").update({ status: campaign.status }).eq("id", campaignId), { table: "email_campaigns", flow: "email_campaign_status_restore", reason: "status restore on a refusal that is returned in the same step" })
    return { ok: false, sent: 0, failed: 0, recipients: 0, error: NO_SENDER_ERROR }
  }

  const { dispatchEmail } = await import("@/lib/providers/dispatch")
  let sent = 0, failed = 0, recipients = 0

  // Path A — queued per-contact sends (listing campaigns)
  const { data: queued } = await svc.from("email_sends")
    .select("id, contact_id").eq("campaign_id", campaignId).eq("status", "queued").limit(2000)
  const queuedRows = (queued ?? []) as Array<{ id: string; contact_id: string | null }>

  if (queuedRows.length > 0) {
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
    const seenEmails = new Set<string>()
    const segRecipients = ((segContacts ?? []) as Array<{ id: string; email: string | null }>)
      .filter((r) => r.email && !seenEmails.has(r.email) && seenEmails.add(r.email))
    if (segRecipients.length === 0) {
      await sentinelWrite(svc, svc.from("email_campaigns").update({ status: campaign.status }).eq("id", campaignId), { table: "email_campaigns", flow: "email_campaign_status_restore", reason: "status restore on a refusal that is returned in the same step" })
      return { ok: false, sent: 0, failed: 0, recipients: 0, error: "No segment contacts have an email address" }
    }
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

  const { error: campaignSentErr } = await svc.from("email_campaigns").update({
    status: "sent",
    sent_at: new Date().toISOString(),
    recipient_count: recipients,
    delivered_count: sent,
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
        approvedBy: campaign.created_by, approvedAt: null, via: "email_campaign_send", ref: null,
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
 * The pre-send half of the ONE final phase for a campaign (R10). The person who sends (sendEmailCampaign) or schedules
 * (runScheduledEmailCampaigns) the campaign IS its approval; the check refuses only what no approval waives. Never throws.
 */
async function preflightCampaignCopy(svc: Svc, campaign: CampaignRow, html: string): Promise<{ ok: true; agentUser: CampaignAgentUser } | { ok: false; error: string }> {
  try {
    const agentUser = await campaignAgentUser(svc, campaign)
    if (!agentUser.ok) return { ok: false, error: agentUser.error }
    const { checkDistributionPublication, resolveTenantBrandForFinal } = await import("@/lib/marketing/humanize-final")
    const brand = await resolveTenantBrandForFinal(svc, { brokerageId: campaign.brokerage_id, agentUserId: agentUser.userId })
    if (brand.error) console.warn(`[email-campaign-sender] campaign ${campaign.id}: ${brand.error}`)
    const check = await checkDistributionPublication(svc, {
      brokerageId: campaign.brokerage_id, assetKind: "email_campaign", assetTable: "email_campaigns", assetId: campaign.id, content: html,
      approval: { approved: true, by: campaign.created_by, at: null }, tenantBrand: brand.brand,
    })
    return check.ok ? { ok: true, agentUser } : { ok: false, error: `Not sent — ${check.reason}` }
  } catch (e) {
    return { ok: false, error: `Not sent — the final copy check could not run (${(e as Error)?.message ?? String(e)})` }
  }
}

/** Cron work: every scheduled campaign whose send_date has arrived goes out. */
export async function runScheduledEmailCampaigns(svc: Svc): Promise<{ campaignsSent: number; campaignErrors: number }> {
  const out = { campaignsSent: 0, campaignErrors: 0 }
  const { data: due } = await svc.from("email_campaigns")
    .select("id")
    .eq("status", "scheduled")
    .lte("send_date", new Date().toISOString())
    .limit(10)
  for (const row of ((due ?? []) as Array<{ id: string }>)) {
    const r = await sendCampaignNow(svc, row.id)
    if (r.ok) out.campaignsSent++
    else out.campaignErrors++
  }
  return out
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// THE COMPLIANCE OFFICER APPROVES, THEN SENDS (wave 159, lane 159K2 — canary 5; owner ruling OC-4: "Compliance officers may …
// approve and send campaigns … through recorded role-based writes with version checks"). The Content Command Center's two
// compliance buttons on an email campaign land HERE, beside the campaign's one sender, through the ONE recorded compliance write
// (lib/auth/agent-work-oversight.ts withComplianceWrite, lane 159A0): the seat must be a compliance officer; the campaign is read
// pinned to the SESSION tenant and placed inside the officer's CURRENT grant (its agent's office); the version the officer saw
// must be the row's current updated_at; an action-ledger row is claimed BEFORE the write (keyed on act, campaign and version —
// at most once) and settled with the outcome; the write is a compare-and-set on updated_at, and anything but one row is a
// conflict, never a success.
//   · approve — stamps approval_status = 'approved'.
//   · send    — requires that approval ON RECORD, bumps the version (the compare-and-set), then hands the campaign to
//               sendCampaignNow above: the same final copy check, 'sending' claim, consent-gated dispatchEmail and receipts as
//               every other send. A refused send settles the ledger row as failed; the campaign keeps its prior status (the
//               sender restores it) and a fresh version, so the officer reloads and sends again once the cause is fixed.
// Any other seat is refused by name (not_compliance_seat) before anything is read or written — no ungranted bypass (canary 6).
// The tenant and the seat come from the caller's SESSION (the door's getAgentContext), never from a request body.
export type ComplianceCampaignAct = "approve" | "send"
export interface ComplianceCampaignResult {
  ok: boolean
  /** the compliance write's refusal code (lib/auth/agent-work-oversight.ts ComplianceWriteRefusal), or null on success */
  code: string | null
  error: string | null
  act: ComplianceCampaignAct
  /** the campaign as READ BACK after the write — never the request's optimism */
  approvalStatus: string | null
  status: string | null
  version: string | null
  send: CampaignSendResult | null
}
type ComplianceCampaignRow = { id: string; brokerage_id: string; agent_id: string | null; created_by: string | null; approval_status: string | null; status: string | null; updated_at: string | null }

export async function complianceCampaignWrite(
  svc: Svc,
  viewer: { userId: string; brokerageId: string; userType?: string | null },
  input: { campaignId: string; act: ComplianceCampaignAct; expectedVersion: string | null | undefined; reason?: string | null },
  deps: { send?: (svc: Svc, campaignId: string) => Promise<CampaignSendResult>; now?: () => Date } = {},
): Promise<ComplianceCampaignResult> {
  const act: ComplianceCampaignAct = input?.act === "send" ? "send" : "approve"
  const out = (r: Partial<ComplianceCampaignResult>): ComplianceCampaignResult =>
    ({ ok: false, code: null, error: null, act, approvalStatus: null, status: null, version: null, send: null, ...r })
  if (!svc || !viewer?.userId || !viewer?.brokerageId || !input?.campaignId) return out({ code: "not_compliance_seat", error: "Your seat could not be confirmed." })
  const read = () => svc.from("email_campaigns").select("id, brokerage_id, agent_id, created_by, approval_status, status, updated_at")
    .eq("id", input.campaignId).eq("brokerage_id", viewer.brokerageId).maybeSingle()
  const first = await read()
  if (first.error) return out({ code: "unreadable", error: "The campaign could not be read — nothing was changed." })
  const row = first.data as ComplianceCampaignRow | null
  if (!row) return out({ code: "not_found", error: "That campaign is not in your brokerage." })
  // WHERE the campaign sits: its agent (an agents.id — crossed to a person inside the tenant by the compliance write), else the
  // person who composed it (a users.id), else the tenant itself (a tenant-wide grant is then required).
  const target = row.agent_id ? { kind: "agent_work" as const, owner: { agentId: row.agent_id } }
    : row.created_by ? { kind: "agent_work" as const, owner: row.created_by } : { kind: "tenant" as const }
  const { withComplianceWrite } = await import("@/lib/auth/agent-work-oversight")
  let sent: CampaignSendResult | null = null
  const res = await withComplianceWrite(
    svc, { userId: viewer.userId, brokerageId: viewer.brokerageId, userType: viewer.userType ?? null },
    { act: act === "send" ? "send_campaign" : "approve_campaign", target, record: { table: "email_campaigns", id: row.id },
      expectedVersion: input.expectedVersion, currentVersion: row.updated_at, reason: input.reason ?? null },
    async ({ expectedVersion }): Promise<{ rows: number; result: null } | { error: string }> => {
      if (row.status === "sent" || row.status === "sending" || row.status === "cancelled") return { error: `Nothing was changed — the campaign is already ${row.status === "cancelled" ? "cancelled" : row.status === "sent" ? "sent" : "sending"}.` }
      const next = (deps.now?.() ?? new Date()).toISOString()
      if (act === "approve") {
        if (row.approval_status === "approved") return { error: "Nothing was changed — the campaign is already approved." }
        const { data, error } = await svc.from("email_campaigns").update({ approval_status: "approved", updated_at: next })
          .eq("id", row.id).eq("brokerage_id", viewer.brokerageId).eq("updated_at", expectedVersion).select("id")
        if (error) return { error: `Not approved — the change was refused (${error.message}).` }
        return { rows: ((data ?? []) as unknown[]).length, result: null }
      }
      if (row.approval_status !== "approved") return { error: "Not sent — the campaign is not approved. Approve it first." }
      const { data, error } = await svc.from("email_campaigns").update({ updated_at: next })
        .eq("id", row.id).eq("brokerage_id", viewer.brokerageId).eq("updated_at", expectedVersion).eq("approval_status", "approved").select("id")
      if (error) return { error: `Not sent — the change was refused (${error.message}).` }
      const rows = ((data ?? []) as unknown[]).length
      if (rows !== 1) return { rows, result: null }
      sent = await (deps.send ?? sendCampaignNow)(svc, row.id)
      if (!sent.ok) return { error: sent.error ?? "Not sent." }
      return { rows: 1, result: null }
    },
  )
  // READBACK: what the officer sees next is the campaign's own row, re-read under the same tenant pin.
  const after = await read()
  const a = (after.error ? null : after.data) as ComplianceCampaignRow | null
  return out({ ok: res.ok, code: res.ok ? null : res.code, error: res.ok ? null : res.error, approvalStatus: a?.approval_status ?? null, status: a?.status ?? null, version: a?.updated_at ?? null, send: sent })
}
