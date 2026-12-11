// lib/kernel/notification-engine.ts
//
// LAYER 0 — kernel-level notification processing engine.
// Takes a KernelEvent, loads rules from the database, resolves recipients,
// and creates notifications.
//
// Kernel defines meaning. Database configures delivery.
//
// Rules:
// - This file ONLY reads notification_rules and writes notifications — plus, since wave 155
//   (lane 155R20), the ONE decision (the autonomy gate's halts) and the ONE agent_action_ledger
//   receipt per reaction (processKernelEvent, below).
// - No other side effects of its own (the reactor it dispatches into has its own).
// - resolveRecipients failures are caught by the processKernelEvent caller.
// - TypeScript strict mode throughout.

import { KernelEvent } from "./events"
import { currentCausation, withCausationFrom, withOriginTrust } from "./causation"
import { createServiceClient } from "@/lib/supabase/service"
import { TENANT_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"
import {
  momentForType,
  resolveMomentDealKeys,
  findMomentAlert,
  alreadyAlerted,
  MOMENT_TITLES,
  MOMENT_BODIES,
} from "@/lib/notifications/notification-moments"

// ─── PUBLIC API ───────────────────────────────────────────────────────────────

export async function processKernelEvent(params: {
  event: KernelEvent
  brokerageId: string
  entityType: string
  entityId: string
  lifecycleEventId?: string
  complianceEventId?: string
  activityId?: string
  // Optional client-side context — forwarded to the reactor for portal + sequence fan-out.
  // Present when called via fanOutKernelEvent; absent for direct staff-notification callers.
  contactId?: string
  buyerContactId?: string
  sellerContactId?: string
  transactionId?: string
  listingId?: string
  agentUserId?: string
  metadata?: Record<string, unknown> | null
  /** Set by the sequence engine's own emits so its events don't re-trigger enrollment (feedback loop). */
  suppressEnrollment?: boolean
  /** WAVE 159 (OI-Y11-2): set ONLY by the replay sweep (lib/kernel/kernel-reaction-replay.ts) to the lifecycle event's time —
   *  a person who already holds this event's notification for this entity since then is not rung twice. */
  replaySince?: string
}): Promise<void> {

  // CAUSATION (wave 97): everything this event sets off — child events (emitKernelEvent) and
  // external sends (the action ledger at lib/providers/dispatch.ts) — runs with THIS event as its
  // cause. Re-enters itself once inside the scope; the guard makes the second pass a no-op here.
  if (currentCausation().originTrust?.boundary !== "kernel_event_processor") return withOriginTrust("verified_first_party", "kernel_event_processor", () => processKernelEvent(params)); if (params.lifecycleEventId && currentCausation().causationId !== params.lifecycleEventId) { // 156M: a reaction rests on a RECORDED platform event (origin trust, lib/kernel/causation.ts)
    return withCausationFrom(params.lifecycleEventId, () => processKernelEvent(params))
  }

  // WAVE 159 (OI-Y11-2): a reaction that throws BEFORE its receipt is claimed (a refused import, a halt read) used to leave no
  // row at all, so nothing could ever replay it. It now records a FAILED receipt under the SAME key the claim would take
  // (recordFailedAction — a 23505 there means the claim happened and was settled already), then rethrows exactly as before.
  try {
    await reactWithReceipt(params)
  } catch (e) {
    if (params.lifecycleEventId) {
      const { recordFailedAction } = await import("@/lib/kernel/action-ledger")
      const { reactionEnvelope } = await import("@/lib/kernel/kernel-reaction-replay")
      const r = await recordFailedAction({
        brokerageId: params.brokerageId,
        action: `kernel.reaction.${params.event}`,
        actor: { type: "manager", managerKey: KERNEL_REACTION_MANAGER },
        subject: { type: params.entityType, id: params.entityId },
        cycle: params.lifecycleEventId,
        riskClass: "COMMUNICATION",
        systemSource: "event_reactor",
        detail: { event: params.event, lifecycle_event_id: params.lifecycleEventId, replay_envelope: reactionEnvelope(params) },
      }, (e as Error)?.message ?? String(e))
      if (r.error && !r.duplicate) console.error(`[NotificationEngine] ${params.event}: the failed reaction could not be recorded for replay: ${r.error}`)
    }
    throw e
  }
}

/** The reaction under its ONE receipt (private — processKernelEvent above is the only door). */
async function reactWithReceipt(params: Parameters<typeof processKernelEvent>[0]): Promise<void> {
  const supabase = createServiceClient()

  // ─── THE REACTION'S DECISION AND ITS ONE RECEIPT (wave 155, lane 155R20, G04) ───────────────
  // This function is THE fan-out every typed kernel event passes (emitKernelEvent, the lifecycle
  // logger, the ~20 direct callers): the staff bell below, then the agentic reactor. Each reaction
  // used to write and send with no decision and no evidence of its own (the census had credited it
  // with the reactor's receipts — a false credit, withdrawn). Survivor pattern of lane 155R17
  // (lib/kernel/event-reactor.ts, the Deal Coordinator spawn): the EXISTING autonomy gate
  // (lib/managers/autonomy-gate.ts autonomyDecision) over its two halts — the platform's god switch
  // and platform staff's per-tenant pause, both cached reads — decides, and ONE withActionLedger
  // receipt (`kernel.reaction.<event>`) records what happened. No model is asked: a routine permitted
  // reaction stops at the first rung. A HELD decision holds the AUTONOMOUS reaction (the reactor: enrollment,
  // client cards, copies, spawns); the in-app bell to the tenant's own staff still rings — under a halt the
  // humans are the fallback, and the bell is how they learn (owner decision, default stated in the lane notes).
  // Keyed by the lifecycle event when there is one: a replay of the SAME event adds nothing. A refusing ledger
  // changes nothing (the reaction runs exactly as before).
  const { autonomyDecision, loadTenantAutonomyHalt } = await import("@/lib/managers/autonomy-gate")
  const { loadPlatformHalt } = await import("@/lib/platform/platform-controls")
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  const decision = autonomyDecision({
    managerKey: KERNEL_REACTION_MANAGER,
    effective: null,
    platformHalt: await loadPlatformHalt(supabase as never),
    tenantHalt: await loadTenantAutonomyHalt(params.brokerageId, supabase as never),
  })
  let reaction: KernelReaction | null = null
  const react = async (): Promise<void> => { reaction = await reactToKernelEvent(supabase, params, decision.allow) }
  // replay_envelope (OI-Y11-2): the routing the lifecycle row does not keep, so a failed receipt can be re-driven as it ran.
  const { reactionEnvelope, reactsOnNonActingClaim } = await import("@/lib/kernel/kernel-reaction-replay")
  const detail = { event: params.event, lifecycle_event_id: params.lifecycleEventId ?? null, autonomy: decision.allow ? "allow" : "held", replay_envelope: reactionEnvelope(params) }
  await withActionLedger<void>({
    brokerageId: params.brokerageId,
    action: `kernel.reaction.${params.event}`,
    actor: { type: "manager", managerKey: KERNEL_REACTION_MANAGER },
    subject: { type: params.entityType, id: params.entityId },
    cycle: params.lifecycleEventId ?? null,
    riskClass: "COMMUNICATION",
    systemSource: "event_reactor",
    detail,
  }, react, {
    settle: () => settleKernelReaction(decision, reaction, detail),
    // A refused claim the ledger could not make still reacts (a refusing ledger changes nothing); a LOOP-STOPPED key never does,
    // and neither does a REPLAY (it already ran once; only a made re-claim may run it again).
    replay: (claim) => (reactsOnNonActingClaim(claim as { kind: string; error?: string }, { replaying: !!params.replaySince }) ? react() : undefined),
  }, { client: supabase as never })
}

/** The registered manager accountable for the kernel bus's reaction receipt (the receipt contract's steward). */
const KERNEL_REACTION_MANAGER = "data_steward"

interface KernelReaction { notified: number; reactor: "dispatched" | "held" | "failed"; error: string | null }

/** PURE — what the one reaction receipt settles to. Held → `skipped / autonomy_held` (the refusal row). */
function settleKernelReaction(
  decision: { allow: boolean; reason: string | null },
  reaction: KernelReaction | null,
  detail: Record<string, unknown>,
): { status: "executed" | "skipped" | "failed"; outcome: string; error?: string | null; detail?: Record<string, unknown> } {
  const full = { ...detail, notified: reaction?.notified ?? 0, reactor: reaction?.reactor ?? null }
  if (!decision.allow) return { status: "skipped", outcome: "autonomy_held", error: decision.reason, detail: full }
  if (reaction?.reactor === "failed") return { status: "failed", outcome: "reactor_failed", error: reaction.error, detail: full }
  return { status: "executed", outcome: "reacted", detail: full }
}

/** The reaction itself: the staff bell, then (when the decision allows) the agentic reactor. Private, every parameter required. */
async function reactToKernelEvent(
  supabase: ReturnType<typeof createServiceClient>,
  params: Parameters<typeof processKernelEvent>[0],
  reactorAllowed: boolean,
): Promise<KernelReaction> {
  let notifiedCount = 0

  // 1. Load rules from database.
  // Query uses trigger_event (string) which matches KernelEvent enum value exactly.
  const { data: rules, error } = await supabase
    .from("notification_rules")
    .select("*")
    .eq("brokerage_id", params.brokerageId)
    .eq("trigger_event", params.event)
    .eq("is_active", true)

  if (error) {
    console.error("[NotificationEngine] Error loading rules:", error)
    throw error
  }

  // Per-brokerage rules take precedence; otherwise fall back to sensible
  // defaults so notifications deliver out-of-the-box (no brokerage has seeded
  // notification_rules yet — without this, no event ever notifies anyone).
  const effectiveRules: Array<{ recipient_role: string }> =
    rules && rules.length > 0 ? rules : defaultRulesForEvent(params.event)
  // A silent event (DEFAULT_SILENT_EVENTS) or one with no rule notifies nobody — skip the
  // recipient and subject-name reads, which cost two to four queries per event for no row
  // (seen in the wave-93c walk on every CONTACT_ENRICHMENT_QUEUED / CONTACT_AGENT_NOTIFIED).
  // NOT an early return: the agentic reactor below still receives the event.
  const anyRule = effectiveRules.length > 0

  // 2. Resolve recipients based on entity type and assignment.
  const recipients = anyRule ? await resolveRecipients(params) : []
  console.log(`[NotificationEngine] Resolved ${recipients.length} recipients`)

  // The words a person reads, computed ONCE per event (lane 93D2). The body used to
  // fall back to the raw `${entityType}: ${event}` ("contact: contact_created",
  // "listing_stage_machine: contract_signed") for every event without a hand-written
  // line, and a new contact's alert carried no name at all — which is why
  // lib/kernel/crm.ts wrote a SECOND, human-worded alert for the same contact.
  const subjectName = anyRule ? await subjectDisplayName(supabase, params) : null
  // ONE ALERT PER PERSON PER DEAL MOMENT (wave 94). Accepting an offer and closing a
  // deal each emit several kernel events (lib/notifications/notification-moments.ts
  // names them); each still reaches the reactor below, but a person who already holds
  // an alert for that moment of that deal is not alerted again. The moment's words
  // are one per moment, so the surviving alert reads the same whichever event landed
  // first.
  const moment = anyRule ? momentForType(params.event) : null
  const dealKeys = moment ? await resolveMomentDealKeys(supabase, params) : []
  const title = moment ? MOMENT_TITLES[moment] : generateTitle(params.event)
  const body  = moment ? MOMENT_BODIES[moment] : generateBody(params.event, params.entityType, subjectName)
  // ONE alert per person per event: a user who matches two rules (e.g. a broker
  // who is also the assigned agent) is told once.
  const notified = new Set<string>()

  // 3. For each rule, filter recipients by role and create notifications.
  for (const rule of effectiveRules) {
    const matchingRecipients = recipients.filter(r => r.role === rule.recipient_role)

    if (matchingRecipients.length === 0) {
      console.log(`[NotificationEngine] No recipients matched role ${rule.recipient_role}`)
      continue
    }

    for (const recipient of matchingRecipients) {
      if (notified.has(recipient.user_id)) continue
      notified.add(recipient.user_id)
      // A REPLAY (OI-Y11-2) never rings a bell twice: a person who already holds this event's notification for this entity
      // since the event is skipped. A refused read skips them too — a missed echo is recoverable, a doubled one is noise.
      if (params.replaySince) {
        const { data: had, error: hadErr } = await supabase.from("notifications").select("id")
          .eq("user_id", recipient.user_id).eq("type", params.event).eq("entity_id", params.entityId)
          .gte("created_at", params.replaySince).limit(1)
        if (hadErr) { console.error(`[NotificationEngine] replay of ${params.event}: prior bell for ${recipient.user_id} unreadable — skipped: ${hadErr.message}`); continue }
        if (Array.isArray(had) && had.length > 0) continue
      }
      if (moment) {
        const prior = await findMomentAlert(supabase, {
          brokerageId: params.brokerageId, moment, dealKeys, recipient: { userId: recipient.user_id },
        })
        if (alreadyAlerted(prior)) {
          console.log(`[NotificationEngine] ${params.event}: user ${recipient.user_id} already holds the ${moment} alert (${prior.type}) — not alerted twice`)
          continue
        }
      }
      try {
        // supabase-js RESOLVES a rejected write — an FK violation on
        // notifications.user_id comes back as `{ error }`, it does NOT throw. The
        // try/catch below therefore never fired, and the success line printed for
        // every row the database had refused. That is how the id-class defect
        // above stayed invisible: the log said "Created notification" while the
        // bell stayed empty. Destructure the error and say which of the two
        // actually happened.
        const { error: insertError } = await supabase.from("notifications").insert({
          user_id:     recipient.user_id,
          brokerage_id: params.brokerageId,
          type:        params.event,
          entity_type: params.entityType,
          entity_id:   params.entityId,
          title,
          body,
          is_read:     false,
        })

        if (insertError) {
          // NOT rethrown, deliberately. processKernelEvent sits on the emit path
          // of every lifecycle action in the product; throwing here would turn a
          // failed bell into a failed offer/transaction write for the human who
          // triggered it. The notification is the echo, never the deal.
          console.error(
            `[NotificationEngine] notification NOT created for user ${recipient.user_id} (role ${recipient.role}, event ${params.event}): ${insertError.message}`,
          )
          continue
        }

        console.log(`[NotificationEngine] Created notification for user ${recipient.user_id}`)
        notifiedCount++
      } catch (err) {
        console.error("[NotificationEngine] Error creating notification:", err)
      }
    }
  }

  // ─── AGENTIC REACTOR ──────────────────────────────────────────────────────────
  // Fan this SAME event into the kernel reactor so marketing/automation react in real time
  // (campaign enrollment), not just notify a human. Isolated in its own try/catch — a reactor
  // failure must never break the notification path above. The safety-net cron still sweeps
  // lifecycle_events, and the reactor's enrollment is cooldown-idempotent, so the two never
  // double-enroll. Side-effecting sends stay gated downstream in the channel adapters.
  // WAVE 155 (lane 155R20): a HELD autonomy decision (platform halt / per-tenant pause) holds the reactor here.
  if (!reactorAllowed) return { notified: notifiedCount, reactor: "held", error: null }
  try {
    const { dispatchKernelEvent } = await import("@/lib/kernel/event-reactor")
    await dispatchKernelEvent({
      event:           params.event,
      brokerageId:     params.brokerageId,
      entityType:      params.entityType,
      entityId:        params.entityId,
      metadata:        params.metadata ?? null,
      contactId:       params.contactId,
      buyerContactId:  params.buyerContactId,
      sellerContactId: params.sellerContactId,
      transactionId:   params.transactionId,
      listingId:       params.listingId,
      agentUserId:     params.agentUserId,
      suppressEnrollment: params.suppressEnrollment,
    })
  } catch (err) {
    console.error("[NotificationEngine] reactor dispatch failed:", err)
    return { notified: notifiedCount, reactor: "failed", error: (err as Error)?.message ?? String(err) }
  }
  return { notified: notifiedCount, reactor: "dispatched", error: null }
}

// ─── RECIPIENT RESOLVER ───────────────────────────────────────────────────────
//
// TODO: Evolve to support deal_team_members and advanced routing.
//
// FUTURE: This resolver will expand to support:
// - deal_team_members table (contacts assigned to multi-agent deal teams)
// - All team members receive notifications: assigned_agent, team_lead, TC, lender, attorney, closing_attorney
// - ISA role routing (leads assigned to ISA queue)
// - Dynamic recipient resolution based on transaction stage and role
//
// For now: V0 implementation resolves single agent per contact.
// This foundation scales to deal_team_members without breaking changes.

// TODO: Cache optimization (Layer 13)
// Current: Queries all brokerage-level users on every event.
// Under high volume, consider:
// - In-memory cache (TTL-based, per-brokerage)
// - One-time fetch per event loop
// - Redis cache for distributed systems
//
// For now: Query-per-event is acceptable. Mark for optimization when volume testing shows need.

// ─── ID CLASS OF EVERY RECIPIENT RESOLUTION IN THIS FILE ─────────────────────
//
// `notifications.user_id` FKs `users(id)` (verified live against pg_constraint).
// Every value pushed into `recipients[].user_id` must therefore be a USERS id.
// The columns this resolver reads split into two disjoint classes:
//
//   AGENTS-class — FK `agents(id)`, MUST be resolved before use:
//     · contacts.agent_id      (contact / buyer / seller branch)
//     · transactions.agent_id  (transaction branch)
//     · listings.agent_id      (listing_stage_machine branch)
//   USERS-class — safe to push straight through:
//     · contacts.tc_user_id
//     · contacts.compliance_officer_id
//     · contacts.user_id       (the seller-channel lookup)
//     · users.id               (the brokerage-level pool)
//
// All three AGENTS-class columns were being written straight into
// `notifications.user_id`. The insert is FK-rejected — and supabase-js resolves
// a rejected write, so the engine logged a created notification for a row the
// database threw away. The assigned agent, on the three entity types where the
// assignment actually lives, had never received one of these notifications.
//
// The two classes are the same distance apart everywhere in this schema; see
// scripts/agent-fk-columns.ts for the authoritative snapshot and
// lib/kernel/agent-identity-resolver.ts for the ONE resolver. Nothing here
// invents a second one, and nothing `??`-falls-back across the boundary — a
// fallback would just write a different wrong id.
//
// The resolver is loaded at CALL TIME, the same way the reactor is dispatched
// below. It carries `import "server-only"`, and `lib/kernel/lifecycle.ts`
// imports this module statically — a static edge here would make the whole
// lifecycle chain unloadable outside a react-server condition and take
// scripts/transaction-parties-notify-simulator.ts down with it (verified: it
// did). Same idiom as lib/kernel/event-reactor.ts, which resolves this exact
// column the same way.
async function pushResolvedAgentRecipient(
  recipients: Array<{ user_id: string; role: string }>,
  agentRecordId: string | null | undefined,
  role: string,
  source: string,
): Promise<void> {
  if (!agentRecordId) return
  const { resolveAgentRecordToUserId } = await import("@/lib/kernel/agent-identity-resolver")
  const userId = await resolveAgentRecordToUserId(agentRecordId)
  if (!userId) {
    // A resolve that yields nothing is a recipient we DO NOT HAVE. Saying so is
    // the whole point: the alternative is pushing the agents id and letting the
    // database refuse it out of sight.
    console.error(
      `[NotificationEngine] ${source}=${agentRecordId} is an agents.id with no users row — no '${role}' recipient resolved; nothing is sent to them.`,
    )
    return
  }
  recipients.push({ user_id: userId, role })
}

async function resolveRecipients(params: {
  event: KernelEvent
  brokerageId: string
  entityType: string
  entityId: string
}): Promise<Array<{ user_id: string; role: string }>> {

  const supabase = createServiceClient()
  const recipients: Array<{ user_id: string; role: string }> = []

  // V0: Agent assigned to contact.
  if (
    params.entityType === "contact" ||
    params.entityType === "buyer" ||
    params.entityType === "seller"
  ) {
    const { data: contact, error: contactError } = await supabase
      .from("contacts")
      .select("agent_id, tc_user_id, compliance_officer_id")
      .eq("id", params.entityId)
      .single()

    // supabase-js resolves a refused read: without this, "the query was refused"
    // and "this contact has no agent" are the same silence.
    if (contactError) {
      console.error(`[NotificationEngine] contact ${params.entityId} lookup failed: ${contactError.message}`)
    }

    // AGENTS-class → resolved. Not a users id.
    await pushResolvedAgentRecipient(recipients, contact?.agent_id, "agent", "contacts.agent_id")
    // Per-contact Transaction Coordinator (not in the brokerage-level pool).
    // Role casing must match notification_rules.recipient_role CHECK ('TC').
    // USERS-class column (FK users(id)) — pushed straight through, correctly.
    if (contact?.tc_user_id) {
      recipients.push({ user_id: contact.tc_user_id, role: "TC" })
    }
    // Named compliance officer for this contact (in addition to brokerage-wide).
    // USERS-class column (FK users(id)) — pushed straight through, correctly.
    if (contact?.compliance_officer_id) {
      recipients.push({ user_id: contact.compliance_officer_id, role: "compliance_officer" })
    }
  }

  // Owning agent of the transaction (there is no separate assigned_tc_id column;
  // the responsible party is transactions.agent_id).
  if (params.entityType === "transaction") {
    const { data: transaction, error: transactionError } = await supabase
      .from("transactions")
      .select("agent_id")
      .eq("id", params.entityId)
      .single()

    if (transactionError) {
      console.error(`[NotificationEngine] transaction ${params.entityId} lookup failed: ${transactionError.message}`)
    }

    // AGENTS-class → resolved. This is the deal's responsible agent, and until
    // now every transaction notification addressed to them was FK-rejected.
    await pushResolvedAgentRecipient(recipients, transaction?.agent_id, "agent", "transactions.agent_id")
  }

  // Listing stage machine — resolve assigned agent + TC via listings table.
  // Metadata-aware routing: TC, seller channel, and escalation per event spec.
  if (params.entityType === "listing_stage_machine") {
    const { data: listing, error: listingError } = await supabase
      .from("listings")
      .select("agent_id, brokerage_id")
      .eq("id", params.entityId)
      .single()

    if (listingError) {
      console.error(`[NotificationEngine] listing ${params.entityId} lookup failed: ${listingError.message}`)
    }

    // Agent always receives listing sub-event notifications.
    // AGENTS-class → resolved, the same way lib/kernel/event-reactor.ts already
    // resolves this exact column before using it as a users id.
    await pushResolvedAgentRecipient(recipients, listing?.agent_id, "agent", "listings.agent_id")

    // Seller channel — only if brokerage policy allows it
    // Read from brokerage_settings.seller_notification_policy
    if ([
      KernelEvent.LISTING_REPAIR_REQUIRED,
      KernelEvent.LISTING_REPAIR_COMPLETED,
      KernelEvent.LISTING_REPAIR_FAILED,
    ].includes(params.event)) {
      const { data: policy } = await supabase
        .from("global_settings")
        .select("seller_notification_enabled")
        .eq("brokerage_id", params.brokerageId)
        .maybeSingle()

      if (policy?.seller_notification_enabled) {
        // Resolve seller user_id via listing_agreements → contacts → user
        const { data: listingAgreement } = await supabase
          .from("listing_agreements")
          .select("seller_contact_id")
          .eq("listing_id", params.entityId)
          .maybeSingle()

        if (listingAgreement?.seller_contact_id) {
          const { data: contact } = await supabase
            .from("contacts")
            .select("user_id")
            .eq("id", listingAgreement.seller_contact_id)
            .maybeSingle()

          // USERS-class column (contacts.user_id FKs users(id)) — the seller's
          // login, not their contact row. Pushed straight through, correctly.
          if (contact?.user_id) {
            recipients.push({ user_id: contact.user_id, role: "seller" })
          }
        }
      }
    }
  }

  // Brokerage-level roles (always included).
  // USERS-class by construction — this reads users.id itself.
  // TODO: Cache optimization — this query runs on every event.
  const { data: brokerageUsers, error: brokerageUsersError } = await supabase
    .from("users")
    .select("id, user_type")
    .eq("brokerage_id", params.brokerageId)
    // The tenant roster, spread — never retyped (CLAUDE.md §4). The hand-typed
    // ["admin","broker","compliance_officer","team_lead"] left broker_owner and
    // broker_admin out of every brokerage-level notification (wave 93, lane 93D).
    .in("user_type", [...TENANT_ADMIN_USER_TYPES])

  if (brokerageUsersError) {
    console.error(`[NotificationEngine] brokerage ${params.brokerageId} recipient pool lookup failed: ${brokerageUsersError.message}`)
  }

  for (const user of brokerageUsers || []) {
    recipients.push({
      user_id: user.id,
      role: user.user_type,
    })
  }

  return recipients
}

// ─── DEFAULT NOTIFICATION RULES ───────────────────────────────────────────────
// Used when a brokerage has not configured notification_rules. Keeps the
// notification system functional out-of-the-box: the assigned agent is always
// notified; the per-contact TC on transaction/closing-cycle events; compliance
// officers on compliance events (they are also in the brokerage-level pool).
//
// BOOKKEEPING ECHOES DO NOT BELL ANYONE BY DEFAULT (wave 93, lane 93D2 — found live:
// one manual contact rang the agent's bell three times — CONTACT_CREATED, the crm.ts
// duplicate alert (now merged onto CONTACT_CREATED's body), and
// "contact_enrichment_queued / contact: contact_enrichment_queued"). These events
// record that the SYSTEM did something to a contact a human was already told about;
// they carry no decision for a person. A brokerage that wants one can still configure
// a notification_rules row for it — only the out-of-the-box default is silent.
const DEFAULT_SILENT_EVENTS: ReadonlySet<string> = new Set<string>([
  KernelEvent.CONTACT_ENRICHMENT_QUEUED,
  KernelEvent.CONTACT_AGENT_NOTIFIED,
])

function defaultRulesForEvent(event: KernelEvent): Array<{ recipient_role: string }> {
  if (DEFAULT_SILENT_EVENTS.has(event)) return []
  const e = String(event).toLowerCase()
  const roles = new Set<string>(["agent"])
  if (/(transaction|contract|closing|inspection|financing|appraisal|walkthrough|cd_|deal_closed|offer)/.test(e)) {
    roles.add("TC")
  }
  if (e.includes("compliance")) {
    roles.add("compliance_officer")
  }
  return Array.from(roles).map((recipient_role) => ({ recipient_role }))
}

// ─── TITLE / BODY GENERATORS ──────────────────────────────────────────────────

function generateTitle(event: KernelEvent): string {
  const titles: Partial<Record<KernelEvent, string>> = {
    [KernelEvent.CONTACT_CREATED]:    "New Contact Assigned",
    [KernelEvent.OFFER_RECEIVED]:     "New Offer Received",
    [KernelEvent.CONTRACT_SIGNED]:    "Contract Signed",
    [KernelEvent.DEAL_CLOSED]:        "Deal Closed",
    [KernelEvent.INSPECTION_DUE]:     "Inspection Due Soon",
    [KernelEvent.FINANCING_DUE]:      "Financing Contingency Due",
    [KernelEvent.APPRAISAL_DUE]:      "Appraisal Due",
    [KernelEvent.WALKTHROUGH_DUE]:    "Final Walkthrough Due",
    [KernelEvent.CD_DUE]:             "Closing Disclosure Due",
    [KernelEvent.CD_RECEIVED]:        "Closing Disclosure Received",
    [KernelEvent.CLOSING_SCHEDULED]:  "Closing Scheduled",
    [KernelEvent.TASK_ASSIGNED]:      "New Task Assigned",
    [KernelEvent.TASK_OVERDUE]:       "Task Overdue",
    [KernelEvent.COMPLIANCE_VIOLATION]: "Compliance Alert",
    [KernelEvent.MESSAGE_FROM_CONTACT]: "New Message from Contact",
    // ── Listing Stage Machine — Sub-Events ────────────────────────────────
    [KernelEvent.LISTING_MEDIA_SCHEDULED]:             "Media Capture Scheduled",
    [KernelEvent.LISTING_REPAIR_REQUIRED]:             "Pre-Listing Repair Required",
    [KernelEvent.LISTING_REPAIR_COMPLETED]:            "Pre-Listing Repair Completed",
    [KernelEvent.LISTING_REPAIR_FAILED]:               "Pre-Listing Repair Failed — Stage Blocked",
    [KernelEvent.LISTING_COMING_SOON_ASSETS_PREPARED]: "Coming Soon Assets Ready for Review",
    [KernelEvent.LISTING_DRIP_COMPLETED]:              "Seller Presentation Drip Complete",
    [KernelEvent.LISTING_MLS_SUBMITTED_TO_ADMIN]:      "Listing Submitted to Admin for MLS Activation",
    [KernelEvent.LISTING_OPEN_HOUSE_COMPLETED]:        "Open House Completed",
    [KernelEvent.LISTING_SHOWING_COMPLETED]:           "Showing Completed",
    // Vendor bookings (lane CB, 2026-09-08 — VENDOR_BOOKING_CREATED's title/body
    // fell back to the raw enum string, which read as "vendor_booking_created"
    // on a DECLINE before the naming-bug fix below even existed).
    [KernelEvent.VENDOR_BOOKING_CREATED]:              "Vendor Booking Confirmed",
    [KernelEvent.VENDOR_BOOKING_DECLINED]:             "Vendor Booking Declined",
    [KernelEvent.VENDOR_BOOKING_COMPLETED]:            "Vendor Job Completed",
  }

  return titles[event] ?? humanizeEventName(event)
}

/** "contract_signed" / "buyer.offer.accepted" → "Contract signed" / "Buyer offer accepted". */
function humanizeEventName(event: string): string {
  const words = String(event).replace(/[._]+/g, " ").trim().toLowerCase()
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "Update"
}

/** The entity a person would name — never the kernel's table/machine key. */
const ENTITY_LABEL: Record<string, string> = {
  contact: "contact", buyer: "buyer", seller: "seller", lead: "lead",
  transaction: "transaction", listing: "listing", listing_stage_machine: "listing",
  offer: "offer", task: "task", vendor_booking: "vendor booking",
}

/**
 * The subject's name for the alert body — a contact's name on contact-type events.
 * Tenant-pinned and error-read (§3); a refused or empty read yields null and the
 * body says "A new contact" rather than inventing one.
 */
async function subjectDisplayName(
  supabase: ReturnType<typeof createServiceClient>,
  params: { brokerageId: string; entityType: string; entityId: string },
): Promise<string | null> {
  if (!["contact", "buyer", "seller"].includes(params.entityType)) return null
  const { data, error } = await supabase
    .from("contacts")
    .select("first_name, last_name")
    .eq("id", params.entityId)
    .eq("brokerage_id", params.brokerageId)
    .maybeSingle()
  if (error) {
    console.error(`[NotificationEngine] contact ${params.entityId} name lookup failed: ${error.message}`)
    return null
  }
  const name = [data?.first_name, data?.last_name].map((v) => String(v ?? "").trim()).filter(Boolean).join(" ")
  return name || null
}

function generateBody(event: KernelEvent, entityType: string, subjectName: string | null = null): string {
  const bodies: Partial<Record<KernelEvent, string>> = {
    // The merged survivor of lib/kernel/crm.ts notifyAssignedAgentForNextAction's
    // own alert (lane 93D2): the name and the next step, in one notification.
    [KernelEvent.CONTACT_CREATED]:
      `${subjectName ?? "A new contact"} was added to your CRM. Review them and set the next action.`,
    [KernelEvent.CONTRACT_SIGNED]:
      "The contract is signed. Check the deal file and the upcoming milestones.",
    [KernelEvent.OFFER_RECEIVED]:
      "A new offer arrived. Review the terms and the net to seller.",
    [KernelEvent.LISTING_MEDIA_SCHEDULED]:
      "Media capture has been scheduled. Approval may be required before publishing.",
    [KernelEvent.LISTING_REPAIR_REQUIRED]:
      "A pre-listing repair has been recorded and requires attention before going live.",
    [KernelEvent.LISTING_REPAIR_COMPLETED]:
      "A pre-listing repair has been marked complete. Review and advance the listing stage.",
    [KernelEvent.LISTING_REPAIR_FAILED]:
      "A pre-listing repair failed. The listing stage is blocked until resolved.",
    [KernelEvent.LISTING_COMING_SOON_ASSETS_PREPARED]:
      "Coming soon marketing assets are prepared and awaiting approval.",
    [KernelEvent.LISTING_DRIP_COMPLETED]:
      "Seller presentation drip sequence is complete. Seller is ready for a decision.",
    [KernelEvent.LISTING_MLS_SUBMITTED_TO_ADMIN]:
      "Listing has been submitted to admin for MLS activation review.",
    [KernelEvent.LISTING_OPEN_HOUSE_COMPLETED]:
      "Open house event has been completed. Review attendee notes and follow up.",
    [KernelEvent.LISTING_SHOWING_COMPLETED]:
      "A showing has been completed. Feedback token created — follow up with buyer's agent.",
    [KernelEvent.VENDOR_BOOKING_CREATED]:
      "The vendor accepted the booking and it is confirmed.",
    [KernelEvent.VENDOR_BOOKING_DECLINED]:
      "The vendor declined the booking — route the job to another vendor.",
    [KernelEvent.VENDOR_BOOKING_COMPLETED]:
      "The vendor marked this job complete.",
  }
  // Never the raw `${entityType}: ${event}` key pair — a person reads this.
  const label = ENTITY_LABEL[entityType] ?? String(entityType).replace(/[._]+/g, " ")
  return bodies[event] ?? `${humanizeEventName(event)} on this ${label}${subjectName ? ` (${subjectName})` : ""}.`
}
