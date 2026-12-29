// lib/kernel/lifecycle.ts
// LAYER 0 — lifecycle state machine for all entity types.
// Only performs DB writes: one entity state UPDATE + one lifecycle_events INSERT.
// No side effects (no notifications, no compliance events, no revalidation).
// Import types from './types'; use createClient from '@/lib/supabase/server'.

import { createClient } from "@/lib/supabase/server"
import type { SupabaseClient } from "@supabase/supabase-js"
import type { TransitionLifecycleParams } from "./types"
import { KernelEvent } from "./events"
import { processKernelEvent } from "./notification-engine"
import { createTransactionMilestoneCalendarEvents } from "./milestone-calendar-bridge"
import { statusForStage, isGatedStage, type ListingStatusGate } from "@/lib/listings/listing-status-sync"
import { TXN_STAGES_ACTIVE, TXN_STAGES_AFTER } from "@/lib/enrichment/deal-vocabulary"

/** The values transactions_stage_check admits — derived from the one stage vocabulary, never restated. */
const TRANSACTION_STAGE_VOCABULARY: ReadonlySet<string> = new Set<string>([...TXN_STAGES_ACTIVE, ...TXN_STAGES_AFTER])

// ─── LIFECYCLE → KERNEL EVENT MAP ────────────────────────────────────────────
// Map lifecycle transitions to kernel events (explicit, not derived)
const LIFECYCLE_TO_KERNEL_EVENT: Record<string, KernelEvent> = {
  'new':               KernelEvent.CONTACT_CREATED,
  'verified':          KernelEvent.BUYER_VERIFIED,
  'tour_eligible':     KernelEvent.TOUR_ELIGIBLE,
  'tour_scheduled':    KernelEvent.TOUR_SCHEDULED,
  'offer_eligible':    KernelEvent.OFFER_ELIGIBLE,
  'offer_submitted':   KernelEvent.OFFER_SUBMITTED,
  'decision_pending':  KernelEvent.DECISION_PENDING,
  'price_determined':          KernelEvent.PRICE_DETERMINED,
  'listing_agreement_signed':  KernelEvent.LISTING_AGREEMENT_SIGNED,
  'listing_published':         KernelEvent.LISTING_PUBLISHED,

  // ── Listing Stage Machine — uppercase keys (lifecycle_stage values) ────────
  // Generic stage change (catch-all for stages not listed below)
  'LISTING_STAGE_CHANGED':     KernelEvent.LISTING_STAGE_CHANGED,
  // Milestone overrides — specific stages emit higher-signal events
  'MLS_ACTIVE':                KernelEvent.LISTING_PUBLISHED,   // milestone override
  'UNDER_CONTRACT':            KernelEvent.CONTRACT_SIGNED,      // milestone override
  'CLOSED':                    KernelEvent.DEAL_CLOSED,          // milestone override
  'LIFETIME_CUSTOMER':         KernelEvent.LIFETIME_CUSTOMER,    // milestone override
  // Terminal exit stages
  'SELLER_DECLINED':           KernelEvent.SELLER_DECLINED,
  'LISTING_CANCELLED':         KernelEvent.LISTING_CANCELLED,
  'LISTING_EXPIRED':           KernelEvent.LISTING_EXPIRED,
  'offer_received':    KernelEvent.OFFER_RECEIVED,
  'under_contract':    KernelEvent.CONTRACT_SIGNED,
  'on_hold':           KernelEvent.DEAL_ON_HOLD,
  'disengaged':        KernelEvent.BUYER_DISENGAGED,
  'closed':            KernelEvent.DEAL_CLOSED,
  'lifetime':          KernelEvent.LIFETIME_CUSTOMER,

  // ── Buyer lifecycle — buyer_stage column (13-state journey, lowercase DB values) ──
  'prospect':              KernelEvent.BUYER_STATE_CHANGED,
  'pre_approval_pending':  KernelEvent.BUYER_STATE_CHANGED,
  'financially_verified':  KernelEvent.BUYER_FINANCIALLY_VERIFIED,
  'search_configured':     KernelEvent.BUYER_SEARCH_CONFIGURED,
  'searching':             KernelEvent.BUYER_SEARCH_EXECUTED,
  'touring':               KernelEvent.TOUR_PLANNED,
  'tour_completed':        KernelEvent.TOUR_COMPLETED,
  'offer_strategy':        KernelEvent.OFFER_STRATEGY_RECOMMENDED,
  'buyer_under_contract':  KernelEvent.CONTRACT_SIGNED,
  'buyer_closed':          KernelEvent.DEAL_CLOSED,
  'buyer_disengaged':      KernelEvent.BUYER_DISENGAGED,
  'buyer_lifetime':        KernelEvent.LIFETIME_CUSTOMER,
  // ── Buyer lifecycle — BuyerState values (uppercase, from lifecycle-definitions.ts) ──
  // BUYER_CONTACT_CREATED is the 13th BuyerState (lib/buyer-lifecycle/
  // lifecycle-definitions.ts:14) and was the only one this map did not name, so
  // the first transition of every buyer's journey resolved to no kernel event.
  'BUYER_CONTACT_CREATED':       KernelEvent.CONTACT_CREATED,
  'BUYER_FINANCIALLY_VERIFIED':  KernelEvent.BUYER_FINANCIALLY_VERIFIED,
  'BUYER_SEARCH_CONFIGURED':     KernelEvent.BUYER_SEARCH_CONFIGURED,
  'BUYER_SEARCHING':             KernelEvent.BUYER_SEARCH_EXECUTED,
  'BUYER_TOUR_ELIGIBLE':         KernelEvent.TOUR_ELIGIBLE,
  'BUYER_TOURING':               KernelEvent.TOUR_PLANNED,
  'BUYER_OFFER_ELIGIBLE':        KernelEvent.OFFER_ELIGIBLE,
  'BUYER_OFFER_SUBMITTED':       KernelEvent.OFFER_SUBMITTED,
  'BUYER_UNDER_CONTRACT':        KernelEvent.CONTRACT_SIGNED,
  'BUYER_ON_HOLD':               KernelEvent.DEAL_ON_HOLD,
  'BUYER_DISENGAGED':            KernelEvent.BUYER_DISENGAGED,
  'BUYER_CLOSED':                KernelEvent.DEAL_CLOSED,
  'BUYER_LIFETIME':              KernelEvent.LIFETIME_CUSTOMER,

  // ── Marketing Campaign ────────────────────────────────────────────────────
  'marketing_campaign_draft':          KernelEvent.MARKETING_CAMPAIGN_CREATED,
  'marketing_campaign_approved':       KernelEvent.MARKETING_CAMPAIGN_APPROVED,
  'marketing_campaign_live':           KernelEvent.MARKETING_CAMPAIGN_LAUNCHED,
  'marketing_campaign_paused':         KernelEvent.MARKETING_CAMPAIGN_PAUSED,
  'marketing_campaign_ended':          KernelEvent.MARKETING_CAMPAIGN_ENDED,

  // ── Layer 11: Agent Onboarding & Education ────────────────────────────────
  'license_submitted':         KernelEvent.AGENT_LICENSE_SUBMITTED,
  'license_verified':          KernelEvent.AGENT_LICENSE_VERIFIED,
  'brand_configured':          KernelEvent.BRAND_SETUP_COMPLETED,
  'integrations_configured':   KernelEvent.INTEGRATION_CONNECTED,
  'training_in_progress':      KernelEvent.TRAINING_COURSE_ENROLLED,
  'certification_pending':     KernelEvent.TRAINING_COURSE_COMPLETED,
  'onboarding_completed':      KernelEvent.ONBOARDING_COMPLETED,
  'onboarding_stalled':        KernelEvent.ONBOARDING_STALLED,
  // Direct status mappings for agent_onboarding table
  'in_progress':               KernelEvent.ONBOARDING_STALLED,   // used only when stall detected
  'completed':                 KernelEvent.ONBOARDING_COMPLETED,
}

/** Every canonical KernelEvent VALUE, for the identity arm of the lookup below. */
const KERNEL_EVENT_VALUES: ReadonlySet<string> = new Set<string>(Object.values(KernelEvent))

// ─── ENTITY → TABLE + STATE COLUMN MAP ───────────────────────────────────────
// Derived from live schema. Each EntityType maps to one table and its state column.

const ENTITY_MAP: Record<
  string,
  { table: string; stateColumn: string }
> = {
  buyer:          { table: "contacts", stateColumn: "status"      },  // raw CRM lead/contact state
  buyer_lifecycle: { table: "contacts", stateColumn: "buyer_stage" }, // 13-state buyer journey
  seller:      { table: "contacts",       stateColumn: "status"        },
  listing:               { table: "listings",  stateColumn: "status"         },
  // Separate entry for the listing stage machine — do NOT merge with 'listing' (MLS status only)
  listing_stage_machine: { table: "listings",  stateColumn: "lifecycle_stage" },
  transaction: { table: "transactions",   stateColumn: "stage"         },
  // Separate entry for the transaction stage machine — parallels listing_stage_machine pattern
  transaction_stage_machine: { table: "transactions", stateColumn: "stage" },
  document:    { table: "document_checklist", stateColumn: "status"   },
  offer:       { table: "offers",         stateColumn: "status"        },
  tour:        { table: "tours",          stateColumn: "status"        },
  repair:      { table: "property_upgrades", stateColumn: "status"    },
  // KEEP-ONE (m283/m284): agent_commissions is the one commission ledger.
  financial:   { table: "agent_commissions", stateColumn: "status"      },
  lead:        { table: "leads",          stateColumn: "lifecycle_state" },
  journey:     { table: "journey_states", stateColumn: "current_stage" },
  showing:     { table: "showings",       stateColumn: "status"        },
  // ── Layer 9 — Marketing Campaign State Machine ───────────────────────────
  marketing_campaign_machine: { table: 'marketing_campaigns', stateColumn: 'status' },

  // ── Layer 11 — Agent Onboarding State Machine ────────────────────────────
  agent_onboarding_machine: { table: 'agent_onboarding', stateColumn: 'status' },
  agent_onboarding: { table: 'agent_onboarding', stateColumn: 'status' },
}

// ─── MAIN FUNCTION ────────────────────────────────────────────────────────────

export async function transitionLifecycle(
  params: TransitionLifecycleParams,
  // Optional injected client. Pass a service-role client from contexts with no
  // user session (webhooks, crons); defaults to the request-scoped server client.
  injectedClient?: SupabaseClient,
): Promise<{ ok: boolean; success: boolean; activityId: string; error?: string }> {
  const {
    brokerageId,
    entityType,
    entityId,
    fromState,
    toState,
    actorUserId,
    eventType,
    metadata = {},
  } = params
  // SYSTEM ACTOR → NULL, NEVER "". lifecycle_events.actor_user_id is a NULLABLE uuid, and six system
  // callers (offer-bridge ×3, deadline-monitor ×2, acting-context) pass actorUserId: "" to mean "no
  // human actor". Postgres refuses "" as a uuid (22P02), so EVERY offer-created transaction's
  // lifecycle.contract_date.set event was refused — proven live in the wave-93c walk (call 334) — and
  // the bridge never read the refusal. One normalisation here covers every caller.
  const actorId: string | null = typeof actorUserId === "string" && actorUserId.trim() ? actorUserId : null

  // 1. No-op guard — idempotent; caller doesn't need to special-case this.
  if (fromState === toState) {
    // Insert a no-op event so the caller has an activityId to reference,
    // but do NOT update the entity row (avoids spurious updated_at bumps).
    const supabase = injectedClient ?? await createClient()

    const { data: noopEvent, error: noopError } = await supabase
      .from("lifecycle_events")
      .insert({
        brokerage_id: brokerageId,
        entity_type:  entityType,
        entity_id:    entityId,
        event_type:   `lifecycle.${eventType}.noop`,
        actor_user_id: actorId,
        metadata: {
          from_state: fromState,
          to_state:   toState,
          noop:       true,
          reason:     "fromState === toState",
          ...metadata,
        },
      })
      .select("id")
      .single()

    if (noopError) throw noopError
    return { ok: true, success: true, activityId: noopEvent.id }
  }

  // 2. Resolve table + state column for the given entityType.
  const entityDef = ENTITY_MAP[entityType.toLowerCase()]
  if (!entityDef) {
    const msg = `[lifecycle] Unknown entityType "${entityType}". Known types: ${Object.keys(ENTITY_MAP).join(", ")}`
    console.error(msg)
    return { ok: false, success: false, activityId: "", error: msg }
  }

  const supabase = injectedClient ?? await createClient()

  // 3. Atomically update the state column on the entity row.
  const updatePayload: Record<string, any> = {
    [entityDef.stateColumn]: toState,
    updated_at: new Date().toISOString(),
  }
  // Keep the coarse listings.status in lockstep with the listing stage machine — same atomic write — so
  // buyer search, public listing pages, and dashboards never read a stale status (e.g. lifecycle_stage
  // MLS_ACTIVE but status still 'coming_soon'). Only market-state boundaries map; intermediate stages
  // leave status untouched. See lib/listings/listing-status-sync.ts.
  if (entityType.toLowerCase() === "listing_stage_machine") {
    // A GATED STAGE COSTS A READ; NOTHING ELSE DOES. isGatedStage is derived from the map itself,
    // so this stays correct if a second gated stage is ever added and never pays for a verdict the
    // map would ignore. Every ungated boundary below behaves exactly as it did before wiring.
    let gate: ListingStatusGate | undefined
    if (isGatedStage(toState)) {
      const { data: row, error: rowErr } = await (supabase as any)
        .from("listings")
        .select("brokerage_id")
        .eq("id", entityId)
        .maybeSingle()
      // TENANCY: the brokerage comes from the LISTING ROW, not from a caller's parameter (§4). This
      // is a self-consistency read — the agreement must belong to the listing's own brokerage — and
      // the authorization to move this stage already happened upstream. A wrong or missing value
      // can only NARROW the agreement query to nothing, i.e. to a refusal, never widen it.
      const brokerageId = (row as { brokerage_id?: string } | null)?.brokerage_id ?? null
      let state: "passed" | "not_passed" | "unknown" = "unknown"
      if (rowErr || !brokerageId) {
        console.error(
          `[lifecycle] listing ${entityId} → ${toState} is a GATED stage but its brokerage could not be read (${rowErr?.message ?? "no brokerage_id on the row"}); the compliance verdict is UNKNOWN and listings.status is left untouched`,
        )
      } else {
        const { listingAgreementComplianceState } = await import("@/lib/listings/listing-activation-gate")
        state = await listingAgreementComplianceState(supabase as any, { listingId: entityId, brokerageId })
        if (state === "unknown") {
          console.error(
            `[lifecycle] listing ${entityId} → ${toState}: the listing-agreement compliance read was REFUSED, so the gate could not run. status left untouched — this is NOT the same as "compliance has not passed" and must not be chased as one`,
          )
        }
      }
      // FAIL CLOSED (§4). Only an explicit pass yields the gated status; not_passed and unknown both
      // leave listings.status exactly as it was. "Nobody checked" never renders as "checked and fine".
      gate = { listingAgreementCompliancePassed: state === "passed" }
    }
    const syncedStatus = statusForStage(toState, gate)
    if (syncedStatus) updatePayload.status = syncedStatus
  }
  // AUDIT-ONLY TRANSITIONS ON A TRANSACTION. transactions.stage is CHECK-bound to the deal stages
  // (TXN_STAGES_ACTIVE + TXN_STAGES_AFTER, lib/enrichment/deal-vocabulary.ts). Three callers pass a
  // milestone sub-state as toState to RECORD the moment, not to move the deal — milestone-service
  // completeMilestone ('milestone_completed') and deadline-monitor ×2 ('milestone_overdue',
  // 'milestone_warning'). Writing that into stage was refused (23514) and the early return below
  // dropped the lifecycle event with it, so no milestone completion was ever audited — proven live
  // in the wave-93c walk. Such a transition now skips the stage write and keeps the event.
  const auditOnly =
    entityDef.table === "transactions" && !TRANSACTION_STAGE_VOCABULARY.has(toState)
  // WAVE 159 (lane 159F2 — R2A-05, CLAUDE.md §3 "a write that matches NOTHING also resolves"): the state UPDATE is pinned to the
  // caller's tenant and COUNTED. It was uncounted, so an UPDATE that row security refused, or that named another tenant's row or
  // a row already gone, matched zero rows, resolved with no error — and this function went on to write a lifecycle_events row,
  // run processKernelEvent's fan-out and return success for a transition that never happened. Every table in ENTITY_MAP carries
  // brokerage_id (scripts/schema-snapshot.ts). Zero rows is now a refusal in words, and nothing after it runs.
  let updateQuery = auditOnly ? null : (supabase as any)
    .from(entityDef.table)
    .update(updatePayload)
    .eq("id", entityId)
  if (updateQuery && brokerageId) updateQuery = updateQuery.eq("brokerage_id", brokerageId)
  const { data: movedRows, error: updateError } = updateQuery ? await updateQuery.select("id") : { data: null, error: null }

  if (updateError) {
    const msg = `[lifecycle] Failed to update ${entityDef.table}.${entityDef.stateColumn} for entity ${entityId}: ${updateError.message}`
    console.error(msg)
    return { ok: false, success: false, activityId: "", error: updateError.message }
  }
  if (updateQuery && (((movedRows ?? []) as unknown[]).length) === 0) {
    const msg = `The ${entityType.replace(/_/g, " ")} record was not changed — it is not in your brokerage, it was removed, or you do not have access to change it. Nothing was recorded.`
    console.error(`[lifecycle] ${entityDef.table}.${entityDef.stateColumn} update for entity ${entityId} matched no row — no event written`)
    return { ok: false, success: false, activityId: "", error: msg }
  }

  // 4. Insert one lifecycle event — exact shape from the spec.
  const { data: event, error: eventError } = await supabase
    .from("lifecycle_events")
    .insert({
      brokerage_id:  brokerageId,
      entity_type:   entityType,
      entity_id:     entityId,
      event_type:    `lifecycle.${eventType}`,
      actor_user_id: actorId,
      metadata: {
        from_state: fromState,
        to_state:   toState,
        ...metadata,
      },
    })
    .select("id")
    .single()

  if (eventError) {
    const msg = `[lifecycle] Entity state updated but event insert failed for entity ${entityId}: ${eventError.message}`
    console.error(msg)
    return { ok: false, success: false, activityId: "", error: eventError.message }
  }

  if (event) {
    // ── THE IDENTITY ARM ────────────────────────────────────────────────────
    //
    // `eventType` carries TWO different vocabularies from two groups of callers,
    // and only one of them was ever resolvable here:
    //
    //   · STATE NAMES — 'MLS_ACTIVE', 'BUYER_UNDER_CONTRACT', 'closed'. Those are
    //     the keys of the table above, and they resolve.
    //   · KERNEL EVENT VALUES — `KernelEvent.LISTING_STAGE_CHANGED`
    //     ('listing_stage_changed'), passed by every transition in
    //     app/actions/seller-listing/execution-engine.ts (20+ call sites) and by
    //     lib/buyer-lifecycle/lifecycle-logger.ts. NONE of those are keys of the
    //     table — its listing entries are spelled 'LISTING_STAGE_CHANGED' — so
    //     the lookup returned undefined and `processKernelEvent` was NEVER
    //     CALLED for them. The state transition landed, the lifecycle_events row
    //     landed, and the notification/portal/sequence fan-out silently did not.
    //
    // A caller that already names the canonical event is the least ambiguous
    // caller there is, so the value is accepted as ITSELF when the table misses.
    // STRICTLY ADDITIVE — this arm can only fire where the primary lookup
    // returned undefined, i.e. where nothing fired at all before, so it cannot
    // change any transition that already worked.
    const kernelEvent: KernelEvent | undefined =
      LIFECYCLE_TO_KERNEL_EVENT[params.eventType] ??
      (KERNEL_EVENT_VALUES.has(params.eventType) ? (params.eventType as KernelEvent) : undefined)

    if (kernelEvent) {
      // FAILURE ISOLATION: Notification processing is non-blocking
      // If processKernelEvent fails, it is logged but does NOT prevent state transition
      // This ensures lifecycle state changes ALWAYS succeed even if notifications fail
      await processKernelEvent({
        event: kernelEvent,
        brokerageId: params.brokerageId,
        entityType: params.entityType,
        entityId: params.entityId,
        lifecycleEventId: event.id,
      }).catch(err => {
        console.error('[Lifecycle] Notification processing failed (non-blocking):', err)
        // INTENTIONAL: Do not rethrow. State transition must not be blocked by notification failure.
      })

      if (kernelEvent === KernelEvent.CONTRACT_SIGNED) {
        await createTransactionMilestoneCalendarEvents({
          brokerageId: params.brokerageId,
          transactionId: params.entityId,
          inspectionDate: params.metadata?.inspectionDate,
          appraisalDate: params.metadata?.appraisalDate,
          financingDeadline: params.metadata?.financingDeadline,
          closingDate: params.metadata?.closingDate,
        }).catch(err => {
          console.error('[Lifecycle] Calendar bridge failed (non-blocking):', err)
        })
      }
    }
  }

  return { ok: true, success: true, activityId: event.id }
}
