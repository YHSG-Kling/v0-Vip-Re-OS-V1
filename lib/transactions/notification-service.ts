import { createServiceClient } from "@/lib/supabase/service"
import { dispatchSms } from "@/lib/providers/dispatch"
import { sentinelWrite } from "@/lib/kernel/write-sentinel"

interface NotificationParams {
  /**
   * Target entity. Either transactionId is set (legacy convenience for the
   * transaction-stage / milestone notification callers), or entityType +
   * entityId are set for entities that aren't transactions (e.g. compliance
   * flags raised against an offer before it converts).
   */
  transactionId?: string
  entityType?:    "transaction" | "offer" | "listing" | "document" | "contact"
  entityId?:      string
  brokerageId:    string
  recipientIds:   string[]
  eventType:      string
  title:          string
  message:        string
  priority?:      "low" | "medium" | "high" | "urgent" | "critical"
  metadata?:      Record<string, any>
  /** Caller can pin a channel set; defaults to all channels the brokerage allows. */
  channels?:      Array<"in_app" | "email" | "sms" | "push">
}

type NotificationChannel = "in_app" | "email" | "sms" | "push"

export class NotificationService {
  private supabase = createServiceClient()

  /**
   * Send notifications via all enabled channels: in-app, email, SMS (if phone + consent), push (if global setting enabled)
   * Logs every send attempt to notification_log regardless of success/failure
   */
  async sendMultiChannelNotification(params: NotificationParams): Promise<void> {
    // Check global push setting
    const { data: settings } = await this.supabase
      .from("global_settings")
      .select("push_notifications_enabled, sms_notifications_enabled")
      .eq("brokerage_id", params.brokerageId)
      .maybeSingle()

    const pushEnabled = settings?.push_notifications_enabled ?? false
    const smsEnabled  = settings?.sms_notifications_enabled ?? true

    // Get recipient profiles for SMS eligibility (phone + consent)
    const { data: profiles } = await this.supabase
      .from("users")
      .select("id, email, first_name, last_name, phone, communication_preferences")
      .in("id", params.recipientIds)

    // Send in-app — log every attempt
    try {
      await this.sendInAppNotification(params)
      await this.logNotification(params, "in_app", true)
    } catch (err) {
      await this.logNotification(params, "in_app", false, err instanceof Error ? err.message : "Unknown error")
    }

    // Send email — log every attempt
    try {
      await this.sendEmailNotification(params, profiles ?? [])
      await this.logNotification(params, "email", true)
    } catch (err) {
      await this.logNotification(params, "email", false, err instanceof Error ? err.message : "Unknown error")
    }

    // Send SMS if enabled — uses existing provider path via dispatchSms
    // Log every send attempt regardless of success/failure
    if (smsEnabled && profiles) {
      for (const profile of profiles) {
        const hasPhone   = !!profile.phone
        const prefs      = (profile.communication_preferences ?? {}) as Record<string, any>
        const hasConsent = prefs.sms_consent === true || prefs.sms_opt_in === true

        if (hasPhone && hasConsent) {
          try {
            const result = await this.sendSmsNotification({
              ...params,
              recipientIds: [profile.id],
              phone: profile.phone!,
            })
            await this.logNotification(
              { ...params, recipientIds: [profile.id] },
              "sms",
              result.success,
              result.error
            )
          } catch (err) {
            await this.logNotification(
              { ...params, recipientIds: [profile.id] },
              "sms",
              false,
              err instanceof Error ? err.message : "Unknown error"
            )
          }
        }
      }
    }

    // Send push if global setting enabled — log every attempt
    if (pushEnabled) {
      try {
        await this.sendPushNotification(params)
        await this.logNotification(params, "push", true)
      } catch (err) {
        await this.logNotification(params, "push", false, err instanceof Error ? err.message : "Unknown error")
      }
    }
  }

  /**
   * Legacy dual notification method (in-app + email only) — kept for backwards compatibility
   */
  async sendDualNotification(params: NotificationParams): Promise<void> {
    await Promise.all([
      this.sendInAppNotification(params),
      this.sendEmailNotification(params)
    ])
    await this.logNotification(params, "in_app", true)
    await this.logNotification(params, "email", true)
  }

  private async sendInAppNotification(params: NotificationParams): Promise<void> {
    // Resolve the entity link. Legacy callers pass transactionId; newer
    // callers (compliance flag, scanner) pass entityType + entityId for
    // non-transaction entities (offers, documents, listings).
    const entityType = params.entityType ?? (params.transactionId ? "transaction" : null)
    const entityId   = params.entityId   ?? params.transactionId ?? null

    // Live schema columns (no transaction_id / notification_type / message /
    // read / metadata — those were on an older version of this table).
    // notifications.priority CHECK allows: low | medium | high | critical.
    // Legacy callers pass "urgent" — map that to "critical" to match the
    // live constraint. Anything else passes through.
    const priorityValue =
      params.priority === "urgent" ? "critical" : (params.priority ?? "medium")

    const notifications = params.recipientIds.map(userId => ({
      user_id:      userId,
      brokerage_id: params.brokerageId,
      type:         params.eventType,
      title:        params.title,
      body:         params.message,
      entity_type:  entityType,
      entity_id:    entityId,
      priority:     priorityValue,
      channel:      "in_app",
      is_read:      false,
      created_at:   new Date().toISOString(),
    }))

    await sentinelWrite(this.supabase, this.supabase.from("notifications").insert(notifications), {
      table: "notifications",
      flow: "transaction_notification_in_app_fanout",
      brokerageId: params.brokerageId,
      reason:
        "in-app mirror of a multi-channel send; email/SMS/push on the same call are attempted independently and each logs its own outcome to notification_log, so a lost in-app row must still be observable rather than silently indistinguishable from 'nothing to send'",
    })
  }

  private async sendEmailNotification(
    params: NotificationParams,
    profiles?: Array<{ id: string; email: string; first_name: string | null; last_name: string | null }>
  ): Promise<void> {
    // Get recipient email addresses if not provided
    let recipientProfiles = profiles
    if (!recipientProfiles) {
      const { data } = await this.supabase
        .from("users")
        .select("id, email, first_name, last_name")
        .in("id", params.recipientIds)
      recipientProfiles = data ?? []
    }

    if (!recipientProfiles.length) return

    // Queue emails for each recipient
    for (const profile of recipientProfiles) {
      await sentinelWrite(
        this.supabase,
        this.supabase.from("email_queue").insert({
          to_email: profile.email,
          to_name: `${profile.first_name ?? ""} ${profile.last_name ?? ""}`.trim() || null,
          subject: params.title,
          body: this.formatEmailBody(params.message, params.metadata),
          template: "transaction_notification",
          brokerage_id: params.brokerageId,
          metadata: {
            transaction_id: params.transactionId,
            event_type: params.eventType,
            ...params.metadata
          },
          status: "pending",
          created_at: new Date().toISOString()
        }),
        {
          table: "email_queue",
          flow: "transaction_notification_email_enqueue",
          brokerageId: params.brokerageId,
          reason:
            "the SAME event is also delivered in-app above (checked) and, per the caller, may go by SMS/push too — a lost enqueue for one recipient's email is one missed channel on an event the recipient still sees in-app, not a lost event",
        },
      )
    }
  }

  /**
   * Send SMS via existing provider path (dispatchSms -> Twilio)
   * Returns result for logging success/failure
   */
  private async sendSmsNotification(params: NotificationParams & { phone: string }): Promise<{ success: boolean; error?: string }> {
    const smsMessage = `${params.title}\n${params.message}`

    // SMS sent through existing provider path: dispatchSms -> lib/providers/messaging -> Twilio
    const result = await dispatchSms({
      brokerageId: params.brokerageId,
      to: params.phone,
      message: smsMessage.slice(0, 1600), // SMS segment limit
      systemSource: "transaction_notification",
      channelPurpose: "transactional", // D11 (157R.1): a notice about the recipient's own deal
      metadata: {
        transaction_id: params.transactionId,
        event_type: params.eventType,
        ...params.metadata,
      },
      // ACTION LEDGER (wave 98, lane 98B): WHY + the unit of "once". One notice per
      // (transaction, event, milestone, recipient, UTC day) — the milestone sweeps re-run hourly.
      ...(params.transactionId ? {
        ledger: {
          reasonCode: /deadline|overdue|due/i.test(params.eventType) ? "TRANSACTION_DEADLINE" as const : "TRANSACTION_MILESTONE" as const,
          reasonDetail: params.eventType,
          subject: { type: "transaction" as const, id: params.transactionId },
          cycle: `${params.eventType}:${String((params.metadata as Record<string, unknown> | undefined)?.milestone_name ?? "")}:${params.recipientIds[0] ?? ""}:${new Date().toISOString().slice(0, 10)}`,
        },
      } : {}),
    })

    return { success: result.success, error: result.error }
  }

  private async sendPushNotification(params: NotificationParams): Promise<void> {
    // Push notifications via existing push_notification_queue table
    // Only sends if push_notifications_enabled is true (checked by caller)
    const pushPayloads = params.recipientIds.map(userId => ({
      user_id: userId,
      brokerage_id: params.brokerageId,
      title: params.title,
      body: params.message,
      data: {
        transaction_id: params.transactionId,
        event_type: params.eventType,
        ...params.metadata,
      },
      status: "pending",
      created_at: new Date().toISOString(),
    }))

    await sentinelWrite(
      this.supabase,
      this.supabase.from("push_notification_queue").insert(pushPayloads),
      {
        table: "push_notification_queue",
        flow: "transaction_notification_push_enqueue",
        brokerageId: params.brokerageId,
        reason:
          "the caller already gated on the brokerage's push_notifications_enabled setting; a lost enqueue means this one push never reaches app/api/cron/queue-drain's push rail, but the SAME event already landed in-app and by email above, so the alert itself is not lost",
      },
    )
  }

  /**
   * Log every notification send attempt to notification_log for audit and analytics
   * Uses existing notification_log table (brokerage_id, delivery_channel, status, response)
   */
  private async logNotification(
    params: NotificationParams,
    channel: NotificationChannel,
    success: boolean,
    errorMessage?: string
  ): Promise<void> {
    // notification_log schema: brokerage_id, delivery_channel, status, response, created_at
    const logEntries = params.recipientIds.map(() => ({
      brokerage_id: params.brokerageId,
      delivery_channel: channel,
      status: success ? "sent" : "failed",
      response: {
        transaction_id: params.transactionId,
        event_type: params.eventType,
        title: params.title,
        message: params.message,
        priority: params.priority || "medium",
        error_message: errorMessage ?? null,
        metadata: params.metadata ?? null,
      },
      created_at: new Date().toISOString(),
    }))

    await sentinelWrite(this.supabase, this.supabase.from("notification_log").insert(logEntries), {
      table: "notification_log",
      flow: "transaction_notification_delivery_log",
      brokerageId: params.brokerageId,
      reason:
        "the send attempt this logs has already happened (success or failure) by the time this runs; losing the audit row must not re-throw and block the notification pipeline, but escalateFailedNotificationDeliveries above depends on this table, so the loss itself must be ledgered rather than silently dropped",
    })
  }

  /**
   * READER — the transaction workspace's delivery-status panel
   * (notification-delivery-section.tsx). `notification_log` has no
   * `transaction_id` column, so the filter runs against the jsonb `response`
   * this class already stamps with `transaction_id` on every write above.
   * TENANT-SCOPED FROM THE CALLER'S ALREADY-RESOLVED brokerageId (§4) — never
   * a request body — and explicit column selects only (no `select("*")`).
   */
  async getDeliveryLogForTransaction(
    transactionId: string,
    brokerageId: string,
    limit = 50
  ): Promise<Array<{ id: string; delivery_channel: string; status: string; response: Record<string, any> | null; created_at: string }>> {
    const { data, error } = await this.supabase
      .from("notification_log")
      .select("id, delivery_channel, status, response, created_at")
      .eq("brokerage_id", brokerageId)
      .eq("response->>transaction_id", transactionId)
      .order("created_at", { ascending: false })
      .limit(limit)

    if (error) {
      console.error("[NotificationService] getDeliveryLogForTransaction refused:", error.message)
      return []
    }
    return data ?? []
  }

  private formatEmailBody(message: string, metadata?: Record<string, any>): string {
    let body = message

    if (metadata?.transaction_address) {
      body = `Property: ${metadata.transaction_address}\n\n${body}`
    }

    if (metadata?.action_required) {
      body += `\n\nAction Required: ${metadata.action_required}`
    }

    if (metadata?.deadline) {
      body += `\n\nDeadline: ${metadata.deadline}`
    }

    return body
  }

  async notifyStageChange(params: {
    transactionId: string
    brokerageId: string
    agentId: string
    tcId?: string
    newStage: string
    propertyAddress: string
  }): Promise<void> {
    const recipients = [params.agentId]
    if (params.tcId) recipients.push(params.tcId)

    await this.sendMultiChannelNotification({
      transactionId: params.transactionId,
      brokerageId: params.brokerageId,
      recipientIds: recipients,
      eventType: "transaction.stage.changed",
      title: `Transaction Stage Updated: ${params.newStage}`,
      message: `Transaction for ${params.propertyAddress} has moved to ${params.newStage}`,
      priority: "medium",
      metadata: { transaction_address: params.propertyAddress, new_stage: params.newStage }
    })
  }

  /**
   * A milestone is past its date — told to the DEAL's people, resolved here from the deal (resolveDealNoticeRecipients below).
   *
   * WHAT THIS REPLACED: the caller passed `agentId: txn.agent_id` and that id went straight into recipientIds. It is an
   * agents.id; recipientIds are users.id (notifications.user_id FKs users), and the two classes are DISJOINT (CLAUDE.md §3), so
   * the notice reached nobody. `propertyAddress` was the deal's uuid ("address resolved downstream" — nothing did), and `tcId`
   * was never passed, so the coordinator was never told. All three now come from the deal itself, inside the tenant; no caller
   * hands this an id it could get wrong. `brokerUserId` is an explicit users.id for a CRITICAL milestone — no caller passes one
   * today (unresolved: which broker that is).
   * Returns how many people were addressed; 0 with `error` when the deal could not be read.
   */
  async notifyMilestoneOverdue(params: {
    transactionId: string
    brokerageId: string
    milestoneName: string
    isCritical: boolean
    brokerUserId?: string
  }): Promise<{ notified: number; error?: string }> {
    const people = await this.dealPeopleFor("milestone overdue notice", params.brokerageId, params.transactionId)
    if (!people.ok) return { notified: 0, error: people.error }
    const recipients = [...people.recipientUserIds]
    if (params.isCritical && params.brokerUserId && !recipients.includes(params.brokerUserId)) recipients.push(params.brokerUserId)
    if (recipients.length === 0) {
      console.warn(`[NotificationService] milestone overdue notice for transaction ${params.transactionId} not sent — the deal has no agent or coordinator with a login`)
      return { notified: 0 }
    }
    const where = people.propertyAddress ?? "this transaction"

    await this.sendMultiChannelNotification({
      transactionId: params.transactionId,
      brokerageId: params.brokerageId,
      recipientIds: recipients,
      eventType: "transaction.milestone.overdue",
      title: `${params.isCritical ? "CRITICAL " : ""}Milestone Overdue`,
      message: `Milestone "${params.milestoneName}" is overdue for ${where}`,
      priority: params.isCritical ? "urgent" : "high",
      metadata: { 
        transaction_address: people.propertyAddress,
        milestone_name: params.milestoneName,
        is_critical: params.isCritical
      }
    })
    return { notified: recipients.length }
  }

  /** A milestone is due soon — told to the DEAL's people, exactly as notifyMilestoneOverdue above (same defect, same repair). */
  async notifyMilestoneWarning(params: {
    transactionId: string
    brokerageId: string
    milestoneName: string
    dueDate: string
    hoursUntilDue: number
  }): Promise<{ notified: number; error?: string }> {
    const people = await this.dealPeopleFor("milestone warning", params.brokerageId, params.transactionId)
    if (!people.ok) return { notified: 0, error: people.error }
    const recipients = people.recipientUserIds
    if (recipients.length === 0) {
      console.warn(`[NotificationService] milestone warning for transaction ${params.transactionId} not sent — the deal has no agent or coordinator with a login`)
      return { notified: 0 }
    }

    await this.sendMultiChannelNotification({
      transactionId: params.transactionId,
      brokerageId: params.brokerageId,
      recipientIds: recipients,
      eventType: "transaction.milestone.warning",
      title: "Milestone Due Soon",
      message: `Milestone "${params.milestoneName}" is due in ${params.hoursUntilDue} hours for ${people.propertyAddress ?? "this transaction"}`,
      priority: "high",
      metadata: { 
        transaction_address: people.propertyAddress,
        milestone_name: params.milestoneName,
        due_date: params.dueDate
      }
    })
    return { notified: recipients.length }
  }

  /** The deal's people for one notice, with every person who could not be resolved logged by name (never silently dropped). */
  private async dealPeopleFor(notice: string, brokerageId: string, transactionId: string): Promise<DealNoticeRecipients> {
    const people = await resolveDealNoticeRecipients(this.supabase, brokerageId, transactionId)
    if (!people.ok) console.error(`[NotificationService] ${notice} for transaction ${transactionId} not sent — ${people.error}`)
    else for (const who of people.unresolved) console.error(`[NotificationService] ${notice} for transaction ${transactionId}: ${who} — not told`)
    return people
  }
}

type DealNoticeRecipients =
  | { ok: true; agentUserId: string | null; coordinatorUserIds: string[]; recipientUserIds: string[]; propertyAddress: string | null; unresolved: string[] }
  | { ok: false; error: string }

/**
 * WHO IS TOLD ABOUT A DEAL — its agent and its ACTIVE coordinators, as users.id, inside the tenant. The one place a deal's
 * notices find their people; every deal notice in this module asks it.
 *
 * Three id classes, two crossings (CLAUDE.md §3 — none of the three is another):
 *   · transactions.agent_id is an agents.id → lib/kernel/agent-identity.ts resolveUserIdsForAgentRecords (agents.user_id);
 *   · the deal's coordinator is a transaction_coordinators row (transactions.coordinator_id, or a transaction_assignments row)
 *     → lib/auth/agent-work-oversight.ts resolveDealCoordinatorUserIds (transaction_coordinators.user_id, ACTIVE rows only).
 * FAIL CLOSED: a deal that cannot be read, or is not this tenant's, is { ok: false } — nobody is told. A PERSON whose crossing
 * cannot be read is left out and named in `unresolved`; the others are still told. An id of another class is never used.
 */
async function resolveDealNoticeRecipients(
  svc: { from: (table: string) => any },
  brokerageId: string,
  transactionId: string,
): Promise<DealNoticeRecipients> {
  if (!brokerageId || !transactionId) return { ok: false, error: "no deal named (a tenant and a transaction are both required)" }
  const { data: txn, error } = await svc
    .from("transactions")
    .select("id, agent_id, property_address")
    .eq("id", transactionId)
    .eq("brokerage_id", brokerageId)
    .maybeSingle()
  if (error) return { ok: false, error: `the deal could not be read: ${error.message}` }
  if (!txn) return { ok: false, error: `transaction ${transactionId} is not in brokerage ${brokerageId}` }
  const { resolveUserIdsForAgentRecords } = await import("@/lib/kernel/agent-identity")
  const { resolveDealCoordinatorUserIds } = await import("@/lib/auth/agent-work-oversight")
  const agentRecordId = ((txn as { agent_id?: string | null }).agent_id as string | null) ?? null
  const [agents, coordinators] = await Promise.all([
    resolveUserIdsForAgentRecords(svc, brokerageId, agentRecordId ? [agentRecordId] : []),
    resolveDealCoordinatorUserIds(svc, brokerageId, [transactionId]),
  ])
  const unresolved: string[] = []
  if (!agents.ok) unresolved.push(`the deal's agent could not be resolved (${agents.error})`)
  if (!coordinators.ok) unresolved.push(`the deal's coordinator could not be resolved (${coordinators.error})`)
  const agentUserId = agents.ok && agentRecordId ? agents.userIdByAgentId.get(agentRecordId) ?? null : null
  const coordinatorUserIds = coordinators.ok ? coordinators.userIdsByDeal.get(transactionId) ?? [] : []
  const recipientUserIds = Array.from(new Set([agentUserId, ...coordinatorUserIds].filter((id): id is string => !!id)))
  const propertyAddress = ((txn as { property_address?: string | null }).property_address as string | null) ?? null
  return { ok: true, agentUserId, coordinatorUserIds, recipientUserIds, propertyAddress, unresolved }
}

/**
 * READER — delivery outcome reconciliation for the deal_coordinator's
 * autonomous loop (app/api/cron/notification-delivery-escalation/route.ts).
 *
 * `notification_log.status` / `.response` were written by `logNotification`
 * above on every send attempt and never read by anything (readerless-write-
 * census). A single failed send is normal (a bounced number, a transient SMTP
 * refusal) and the next event will just try again — RETRYING blind here would
 * need a recipient to retarget, and `notification_log` carries none (only
 * `response.transaction_id` / `event_type`, no user id), so a synthetic retry
 * would either resend to nobody or to every past recipient. What the data DOES
 * support, honestly: noticing a CHANNEL that keeps failing for the SAME deal
 * and putting a human in the loop — which is what "or escalate" means here.
 *
 * Scoped to a bounded recent window (not the whole table) so this stays a
 * cheap periodic scan, not a full-table read every run.
 */
export async function escalateFailedNotificationDeliveries(
  windowHours = 2,
  failureThreshold = 2
): Promise<{ scanned: number; escalated: number }> {
  const supabase = createServiceClient()
  const since = new Date(Date.now() - windowHours * 60 * 60 * 1000).toISOString()

  const { data: failed, error } = await supabase
    .from("notification_log")
    .select("id, brokerage_id, delivery_channel, status, response, created_at")
    .eq("status", "failed")
    .gte("created_at", since)
    .order("created_at", { ascending: true })

  if (error) {
    console.error("[NotificationService] escalation scan refused:", error.message)
    return { scanned: 0, escalated: 0 }
  }
  if (!failed || failed.length === 0) return { scanned: 0, escalated: 0 }

  // Group repeat failures by (brokerage, transaction, channel) — response is
  // the same jsonb payload logNotification stamped with transaction_id.
  type Group = { brokerageId: string; transactionId: string; channel: string; count: number; lastError: string | null }
  const groups = new Map<string, Group>()
  for (const row of failed) {
    const txnId = (row.response as Record<string, any> | null)?.transaction_id
    if (!txnId || !row.brokerage_id) continue // only transaction-scoped sends escalate here
    const key = `${row.brokerage_id}::${txnId}::${row.delivery_channel}`
    const g = groups.get(key) ?? { brokerageId: row.brokerage_id, transactionId: txnId, channel: row.delivery_channel, count: 0, lastError: null }
    g.count++
    g.lastError = (row.response as Record<string, any> | null)?.error_message ?? g.lastError
    groups.set(key, g)
  }

  const service = new NotificationService()
  let escalated = 0
  for (const g of groups.values()) {
    if (g.count < failureThreshold) continue

    // WHO — people, not rows (CLAUDE.md §3), inside the failing rows' own tenant (§4): the deal's agent and its active
    // coordinators as users.id, through the one deal-recipient resolver above (resolveDealNoticeRecipients). This used to push
    // transactions.agent_id (an agents.id) and transactions.coordinator_id (a transaction_coordinators.id) straight into the
    // recipient list, so the alert was addressed to nobody. FAIL CLOSED: an unreadable deal alerts nobody and says so.
    const people = await resolveDealNoticeRecipients(supabase, g.brokerageId, g.transactionId)
    if (!people.ok) {
      console.error(`[NotificationService] escalation for transaction ${g.transactionId} skipped — ${people.error}`)
      continue
    }
    for (const who of people.unresolved) console.error(`[NotificationService] escalation for transaction ${g.transactionId}: ${who} — not alerted`)
    const recipients = people.recipientUserIds
    if (recipients.length === 0) {
      console.warn(`[NotificationService] escalation for transaction ${g.transactionId} skipped — no agent or coordinator with a login to alert`)
      continue
    }

    await service.sendMultiChannelNotification({
      transactionId: g.transactionId,
      brokerageId: g.brokerageId,
      recipientIds: recipients,
      eventType: "transaction.notification.delivery_failed",
      title: "Client notification delivery failing",
      message: `${g.count} ${g.channel} notifications for ${people.propertyAddress ?? "this transaction"} failed to deliver. Contact the client directly.`,
      priority: "high",
      metadata: { failed_channel: g.channel, failure_count: g.count, last_error: g.lastError },
    })
    escalated++
  }

  return { scanned: failed.length, escalated }
}
