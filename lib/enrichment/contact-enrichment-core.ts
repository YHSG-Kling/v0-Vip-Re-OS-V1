// lib/enrichment/contact-enrichment-core.ts
// ─────────────────────────────────────────────────────────────────────────────
// THE ENRICHMENT WORK, WITH THE TENANT PASSED IN.
//
// This file exists because of a defect this repo has now shipped twice: an
// earlier wave anchored `app/actions/contact-enrichment.ts` on the SESSION
// (`const ctx = await getAgentContext(); if (!ctx.brokerageId) return {…}`) and
// the file's own comment recorded the consequence — "the enrichment cron has no
// session; under RLS the anon client returned nothing anyway". The nightly run
// has been selecting zero contacts and reporting success ever since. The same
// mistake killed the Facebook-audience sync, and the fix there was to give the
// unattended caller its OWN door onto the underlying work rather than a fake
// identity: app/api/cron/sync-facebook-audiences reads brokerage_id off the row
// it is processing and calls the kernel command directly.
//
// So: the WORK lives here and takes `brokerageId` as an argument.
//   • app/actions/contact-enrichment.ts  — the SESSION door (resolves the tenant
//     from getAgentContext, then calls in here).
//   • app/api/cron/contact-enrichment    — the UNATTENDED door (iterates active
//     brokerages and passes each id explicitly; it cannot take a tenant from a
//     caller, because it never reads one from the request).
//
// Nothing in this file reads a session, and nothing in it accepts a tenant from
// an HTTP caller.
//
// ── THE THREE THINGS THE OWNER ASKED FOR ─────────────────────────────────────
//  1. enrich as soon as a new contact comes in  → the create-time lane calls
//     `queueContactEnrichment` (see lib/kernel/crm.ts + the event reactor);
//     this file is the executor.
//  2. also re-check for a life change / other change → `runLifeChangeCheck`.
//  3. NOT while they have an active listing or an active transaction →
//     `isContactInLiveDeal` is consulted at the top of BOTH, immediately before
//     any money is spent, and is never cached across a batch.
//
// ── SPEND ────────────────────────────────────────────────────────────────────
// One enrichment = 1 PeopleData record ($0.10) + ~6 ZenRows scrapes ($0.01 each)
// = roughly $0.16 of third-party spend per contact, per the repo's own
// VENDOR_PRICING table. That is metered on the house rail:
//   • `checkVendorBudget` PRE-FLIGHT (the same gate D-ID, ElevenLabs, the AVM
//     chain and the egress dispatcher use) — an over-budget brokerage stops
//     spending instead of running up the platform's bill.
//   • `trackVendorUsageService` AFTER each vendor call — the same ledger the
//     lead-pipeline enrichment orchestrator writes, so both enrichment lanes
//     roll up into one vendor_usage_tracking number.
// No new metering rail was invented.

import "server-only"
import type { SupabaseClient } from "@supabase/supabase-js"
import { createServiceClient } from "@/lib/supabase/service"
import { PeopleDataClient } from "@/lib/external/peopledata-client"
import {
  buildPeopleDataProfile,
  carryForwardHouseholdFinancials,
  enrichmentProviderOf,
  householdFinancialContactColumns,
  householdFinancialsFromProfile,
  type EnrichmentProvider,
  peopleDataProfileToContactColumns,
  stampFieldProvenance,
  withFieldProvenance,
  fieldProvenanceOf,
} from "@/lib/lead-pipeline/enrichment-column-map"
import { OSINTClient } from "@/lib/osint-client"
import { mergeLifeEvents } from "@/lib/enrichment/life-event-vocabulary"
import { validateEmail, validatePhone } from "@/lib/contact-validation"
import { trackVendorUsageService } from "@/lib/vendor-governance/track-vendor-usage"
import { isContactInLiveDeal, contactsInLiveDeals } from "./deal-suppression"
import { hasUsableIdentifier, contactPointsToBuy, readEnrichmentPurchaseHistory, enrichmentRepurchaseRefusal, MAIL_ADDRESS_ENRICHMENT_TRIGGER, holdsRuledOutAddress } from "./identifier-guard"
// Wave 142 (lane 142D): the inline drain dispatch — pure, the drain itself is imported lazily inside it.
import { dispatchInlineEnrichmentDrain, type InlineEnrichmentDrain, type InlineDrainDispatch } from "./inline-drain"
import { collectError } from "@/lib/errors/collect-error"

export { hasUsableIdentifier, contactPointsToBuy }

const peopleData = new PeopleDataClient()
const osint = new OSINTClient()

/** Rough per-contact third-party cost, used only to PRE-FLIGHT the vendor budget
 *  (1 PeopleData record @ $0.10 + ~6 ZenRows requests @ $0.01). The ledger records
 *  the real per-call figures via trackVendorUsageService. */
const ESTIMATED_ENRICHMENT_COST_USD = 0.16
/** The life-change check is OSINT-only — no PeopleData record. */
const ESTIMATED_LIFE_CHECK_COST_USD = 0.06
/** WAVE 159 (159T, R-06 round 3): the ledger action of the DIRECT door's paid pass (one receipt per pass, reserve → settle). */
const DIRECT_ENRICH_ACTION = "enrichment.contact.direct_enrich"
/** OSINT fans out to social (3 platforms) + public records + court + property. */
const OSINT_REQUESTS_PER_SEARCH = 6

/**
 * How long an enriched contact is considered fresh. A contact whose deal ended
 * yesterday should be re-checked; a contact enriched this morning should not be
 * re-billed. Matches the persona-drift lane's re-engagement window.
 */
export const LIFE_CHANGE_CHECK_INTERVAL_DAYS = 30

/**
 * BACKLOG CAP — the most pending/processing `contact_id` rows one tenant may hold.
 *
 * THE BULK-IMPORT BOUND. The owner's wave-14 ruling — "when a list or any time
 * there is a new contact, there is an automatic enrichment run" — points every
 * imported row at this queue: app/actions/lead-import/import-actions.ts
 * (processImportRows) and lib/crm/import-pull.ts (the Follow Up Boss / Lofty /
 * HubSpot / GoHighLevel migration pull) both funnel through
 * lib/contact-pipeline/contact-capture.ts:captureContact, which queues on BOTH its
 * create and its merge path. A 5,000-row CSV therefore asked for 5,000 enrichments
 * in one loop — at this lane's own ~$0.16/contact, ~$800 of committed spend from a
 * single upload, drained ten rows at a time.
 *
 * This is the same instrument the lead lane already had
 * (lib/enrichment/lead-enrichment-core.ts:MAX_PENDING_LEAD_ENRICHMENTS) and the
 * same number, so the two tracks cannot drift: ~200 × $0.16 ≈ $32 of
 * committed-but-unspent contact enrichment per tenant.
 *
 * BACKPRESSURE, NOT A DROP. A refused contact keeps `enriched_at` NULL, so it is
 * still un-enriched BY EVIDENCE and the nightly net
 * (app/api/cron/contact-enrichment → listUnenrichedContacts, which selects exactly
 * `enriched_at IS NULL`) picks it up on a later run once the backlog drains. The
 * import still finishes; nothing is silently abandoned.
 */
export const MAX_PENDING_CONTACT_ENRICHMENTS = 200

/**
 * Where an enrichment run was triggered FROM — the TRIGGER vocabulary.
 *
 * ── NOT THE PROVIDER (wave 86, owner verbatim: "more provider unless trigger is needed") ──
 * This type was spelled `EnrichmentSource` and its value was written into
 * `contacts.enrichment_source`, while the drain and lead→contact promotion wrote the PROVIDER into
 * that same column (peopleDataProfileToContactColumns) — one column, two meanings (§6). The column
 * now means PROVIDER everywhere (enrichment-column-map.ts ENRICHMENT_PROVIDERS). The trigger kept
 * its meaning under an honest name and is recorded where it was already recorded — the ledger row's
 * metadata (`vendor_usage_tracking.metadata.trigger`, both the PeopleData and OSINT bookings below).
 * No contacts column holds it: nothing reads a trigger off a contact (census in the lane-86A notes;
 * live, 0 of 4 contacts carried a value), so no second field was built.
 *
 * ── "ghl_sync" IS DELIBERATELY ABSENT (owner's wave-5 ruling) ────────────────
 *   "no ghl on when a contact is syncing to it. we only enrich the contact in
 *    this system."
 *
 * Two separate things, both checked:
 *
 *  · TRIGGER. No enrichment may be entered from a GoHighLevel sync. The live
 *    path already refuses — app/api/webhooks/gohighlevel/route.ts verifies
 *    the signature and then ignores the event (the syncContactFromGHL refusal
 *    stub this note once named went down with lib/ghl-integration.ts, deleted
 *    2026-08-27 as a duplicate of services/goHighLevelService.ts, which has
 *    no inbound entry point at all) — and wave 3 deleted both the private GHL queue writer
 *    and the cron's GHL third pass. What survived was this member and one
 *    docstring example: vocabulary that named GHL as a legitimate enrichment
 *    trigger and so invited the path back. Removed, with no replacement.
 *  · DESTINATION. Enrichment output stays in this system. Verified rather than
 *    assumed: the canonical egress choke point lib/crm/sync.ts:syncContactToCRM
 *    takes CRMContactPayload = { firstName, lastName, email, phone, tags,
 *    source, brokerageId, agentId } — no enrichment column, no
 *    enrichment_profile, no life_events — and no module in lib/enrichment calls
 *    it. Nothing needed removing there.
 *
 * A GHL-LINKED CONTACT IS STILL ENRICHABLE. The rule is about the trigger and
 * the destination, not about excluding those contacts: a contact that arrived
 * through the bulk CRM migration importer (lib/crm/import-pull.ts) is enriched
 * here for OUR system like any other, under 'import'.
 */
export type EnrichmentTrigger = "manual" | "auto" | "import" | "contact_intake" | "deal_ended"

export interface EnrichmentOutcome {
  success: boolean
  enriched: boolean
  /** Set when the contact was skipped rather than enriched. */
  skipped?: "already_enriched" | "already_queued" | "live_deal" | "budget" | "not_found" | "no_identifier" | "in_flight"
  error?: string
}

export interface LifeChangeOutcome {
  success: boolean
  changesFound: number
  skipped?: "live_deal" | "budget" | "not_found" | "no_identifier"
  error?: string
}

// ─── QUEUE (the create-time lane) ────────────────────────────────────────────

/**
 * THE ONE WRITER of a contact-triggered `lead_enrichment_queue` row.
 *
 * lib/kernel/crm.ts states the rule at the top of the file — "ONLY this file
 * writes to lead_enrichment_queue for contact-triggered enrichment" — and three
 * other places broke it, each with its own subtly different behaviour:
 *
 *   • lib/kernel/crm.ts:enrichContactAfterIntake — a 7-day freshness check on
 *     `last_enriched_at`, but NO guard against an already-pending row, so an
 *     intake that fired twice queued the contact twice and paid twice.
 *   • lib/contact-pipeline/contact-capture.ts:queueContactEnrichmentAndScore —
 *     had the pending/processing idempotency guard the other three lacked, and
 *     no freshness check.
 *   • app/api/widget/intake/route.ts — neither guard.
 *   • lib/ghl-integration.ts:queueContactEnrichment — neither guard, AND it
 *     omitted `brokerage_id` entirely. lead_enrichment_queue.brokerage_id is
 *     nullable, so the insert succeeded; but the drain
 *     (lib/lead-pipeline/enrichment-orchestrator.ts:processEnrichmentQueue)
 *     selects `.eq('brokerage_id', brokerageId)`. Every contact synced from GHL
 *     was queued into a row no drain can ever select. Write-only since it
 *     shipped. That is why `brokerageId` is REQUIRED here and the function
 *     refuses without it rather than writing a row that cannot be processed.
 *
 * This is the merged survivor: the freshness check AND the idempotency guard AND
 * a required tenant — plus the owner's suppression rule, which none of the four
 * had.
 *
 * Cheap and non-blocking by construction: it writes one row and emits one event.
 * No vendor call happens here — the drain spends the money later, and re-checks
 * suppression itself at that point, because a contact can enter a deal between
 * being queued and being processed.
 */
export async function queueContactEnrichment(params: {
  contactId: string
  brokerageId: string
  /** Free-form provenance, e.g. 'contact_intake' | 'contact_captured' |
   *  'widget_intake' | 'import' | 'deal_ended'. No CHECK on this column.
   *  NEVER 'ghl_sync' — a GHL sync is not an enrichment trigger (see
   *  EnrichmentTrigger above for the ruling and the evidence). */
  triggerType: string
  enrichmentType?: string
  /** Skip if the contact was enriched within this many days. */
  freshnessDays?: number
  /** WAVE 159 (R-06): the users.id of the seat that asked, for `manual_request` ONLY — see queueLeadEnrichment. */
  requestedByUserId?: string | null
  supabase?: SupabaseClient<any, any, any>
  /**
   * Wave 142 (lane 142D): the INLINE drain for the row just written (lib/enrichment/inline-drain.ts) —
   * omitted = the default drain inside the app runtime (fire-and-forget, never awaited, never a reason to
   * fail the capture); a function = an injected seam (proofs); `false` = cron only.
   */
  inlineDrain?: InlineEnrichmentDrain | false
}): Promise<{
  queued: boolean
  reason?: "already_queued" | "already_enriched" | "recently_enriched" | "live_deal" | "not_found" | "no_identifier" | "backlog" | "error"
  error?: string
  /** Wave 142: whether the just-written row was handed to the inline drain, and why / why not. */
  drain?: InlineDrainDispatch
}> {
  const { contactId, brokerageId } = params
  if (!contactId || !brokerageId) {
    // Refusing beats writing an un-drainable row (see the GHL note above).
    return { queued: false, reason: "error", error: "contactId and brokerageId are required" }
  }

  const supabase = params.supabase ?? createServiceClient()
  const freshnessMs = (params.freshnessDays ?? 7) * 24 * 60 * 60 * 1000

  const { data: contact, error: readError } = await supabase
    .from("contacts")
    .select("id, first_name, last_name, email, phone, enriched_at, last_enriched_at, mailing_address, mailing_address_verified, mailing_address_source")
    .eq("id", contactId)
    .eq("brokerage_id", brokerageId)
    .maybeSingle()

  if (readError) return { queued: false, reason: "error", error: readError.message }
  if (!contact) return { queued: false, reason: "not_found" }

  // Refuse at the QUEUE, not just at the executor. A stub with no identifier
  // would otherwise sit pending forever, be picked up by every drain, and be
  // failed by the drain's own identifier check — burning its retry ladder and
  // filling the queue with rows that can never succeed.
  if (!hasUsableIdentifier(contact)) return { queued: false, reason: "no_identifier" }

  // Both stamps are consulted. `enriched_at` is written by this lane's executor
  // and `last_enriched_at` by the lead-pipeline skip-trace lane; they are
  // different columns on the same row, and reading only one re-buys enrichment
  // the other lane already paid for.
  const stamps = [contact.enriched_at, contact.last_enriched_at]
    .filter(Boolean)
    .map((t) => new Date(t as string).getTime())
    .filter((t) => !Number.isNaN(t))
  if (params.triggerType !== MAIL_ADDRESS_ENRICHMENT_TRIGGER && stamps.length > 0 && Date.now() - Math.max(...stamps) < freshnessMs) {
    return { queued: false, reason: "recently_enriched" }
  }

  // The owner's rule, applied before the row is even written: a contact in a live
  // listing or transaction is not queued at all. (The drain re-checks — this is
  // the cheap early exit, not the enforcement point.)
  const verdict = await isContactInLiveDeal({ contactId, brokerageId, supabase })
  if (verdict.inLiveDeal) {
    return { queued: false, reason: "live_deal", error: verdict.error }
  }

  // WAVE 159 (lane 159T, OC-18/19, R-06) — ENRICHED ONCE, on COST evidence. ONE history read answers both "already
  // in flight" and "already BOUGHT" (identifier-guard.ts readEnrichmentPurchaseHistory / enrichmentRepurchaseRefusal,
  // the same rule queueLeadEnrichment applies). A creation trigger (a form, a landing page, a chat, an integration,
  // an import, a promotion) never re-buys a person whose history holds a CHARGED row — whatever its status, so a
  // paid no-match left `pending`/`failed` by the drain counts — or a completed one; any other automatic trigger is
  // refused inside ENRICHMENT_REPURCHASE_WINDOW_DAYS; only a named manual_request may re-buy. A refused read fails
  // CLOSED (§3).
  const history = await readEnrichmentPurchaseHistory(supabase, {
    brokerageId, column: "contact_id", subjectId: contactId, enrichmentType: params.enrichmentType ?? "skip_trace",
  })
  const refusal = enrichmentRepurchaseRefusal(history, {
    triggerType: params.triggerType, requestedByUserId: params.requestedByUserId, lobRuledAddressHeld: holdsRuledOutAddress(contact),
  })
  if (refusal) return { queued: false, reason: refusal.reason, error: refusal.error }

  // ── BACKLOG CAP — the bound on a list/bulk import ──────────────────────────
  // Counted over `contact_id`-bearing rows only, so a 5,000-row import cannot be
  // masked by (or mask) the lead track's own queue depth. Mirrors the lead lane's
  // cap exactly (MAX_PENDING_LEAD_ENRICHMENTS), including its ordering: after the
  // owner's suppression rule, so a live-deal contact is reported as suppressed
  // rather than as backlogged.
  const { count: pendingContacts, error: backlogError } = await supabase
    .from("lead_enrichment_queue")
    .select("id", { count: "exact", head: true })
    .eq("brokerage_id", brokerageId)
    .not("contact_id", "is", null)
    .in("status", ["pending", "processing"])

  // Fail CLOSED on the money question: if the backlog cannot be sized, do not add
  // to it. supabase-js RESOLVES refusals, so an unread error here would read as a
  // backlog of zero and uncap the import entirely.
  if (backlogError) {
    return { queued: false, reason: "error", error: `backlog count: ${backlogError.message}` }
  }
  if ((pendingContacts ?? 0) >= MAX_PENDING_CONTACT_ENRICHMENTS) {
    return { queued: false, reason: "backlog" }
  }

  // The contact points worth buying, by the ONE rule (identifier-guard.ts
  // contactPointsToBuy, lane 93D2): an email-bearing contact gets no phone
  // lookup — it was queued `phone_append` here for every contact without a phone,
  // and the drain asks the same rule before any contact-point provider is paid.
  const enrichments_needed: string[] = ["skip_trace", ...contactPointsToBuy(contact)]

  // The row's id is READ BACK (.select) so the inline drain below can name exactly this row.
  const { data: queueRow, error: insertError } = await supabase.from("lead_enrichment_queue").insert({
    contact_id: contactId,
    lead_id: null,
    brokerage_id: brokerageId,
    enrichment_type: params.enrichmentType ?? "skip_trace",
    enrichments_needed,
    status: "pending",
    trigger_type: params.triggerType,
    queued_at: new Date().toISOString(),
    retry_count: 0,
    max_retries: 3,
  }).select("id").single()

  if (insertError) return { queued: false, reason: "error", error: insertError.message }
  const queueEntryId = (queueRow as { id?: string } | null)?.id ?? null

  // Emitted through the canonical kernel emitter so the reactor fan-out runs — a
  // bare lifecycle_events INSERT silently suppresses every downstream channel.
  try {
    const { emitKernelEvent } = await import("@/lib/kernel/emit")
    const { KernelEvent } = await import("@/lib/kernel/events")
    await emitKernelEvent({
      event: KernelEvent.CONTACT_ENRICHMENT_QUEUED,
      brokerageId,
      entityType: "contact",
      entityId: contactId,
      contactId,
      metadata: { trigger_type: params.triggerType, queue_entry_id: queueEntryId },
      // A contact queued twice in a tight loop should not fan out twice.
      dedupeKey: `enrichment_queued:${contactId}`,
      dedupeWindowSec: 300,
    })
  } catch (err) {
    // The row is written; the event is telemetry. Never fail the queue on it.
    console.error("[enrichment] CONTACT_ENRICHMENT_QUEUED emit failed:", err)
  }

  // ENRICH NOW (wave 142, lane 142D): the row just written is handed to the SAME drain the cron runs,
  // fire-and-forget — the capture that called us returns at once; the cron is the backstop.
  const drain = queueEntryId
    ? dispatchInlineEnrichmentDrain({ brokerageId, queueEntryId }, params.inlineDrain)
    : { dispatched: false, reason: "not_app_runtime" as const }

  return { queued: true, drain }
}

/**
 * Criterion 2, event-driven half — queue a LIFE-CHANGE re-check for a contact
 * whose deal has just ended.
 *
 * Called from the reactor on TRANSACTION_CLOSED / TRANSACTION_STAGE_CHANGED /
 * LISTING_STAGE_CHANGED. Those last two fire on every stage move, most of which
 * are mid-deal, so THIS function decides whether the deal has actually ended —
 * by asking `isContactInLiveDeal` rather than by parsing event metadata. "The
 * deal ended" then means exactly "no live deal remains for this contact", which
 * is the condition the ruling names, and a dual-sided client with one deal still
 * running is correctly left alone.
 *
 * `enrichment_type` is 'osint_profile', one of the five values the live
 * lead_enrichment_queue_enrichment_type_check admits. The drain routes that type
 * to `runLifeChangeCheck` (OSINT only) instead of the paid skip-trace path.
 */
export async function queueContactLifeChangeRecheck(params: {
  contactId: string
  brokerageId: string
  triggerType: string
  supabase?: SupabaseClient<any, any, any>
}): Promise<{ queued: boolean; reason?: "live_deal" | "already_queued" | "not_enriched" | "error"; error?: string }> {
  const { contactId, brokerageId } = params
  if (!contactId || !brokerageId) {
    return { queued: false, reason: "error", error: "contactId and brokerageId are required" }
  }

  const supabase = params.supabase ?? createServiceClient()

  // A contact that was never enriched has no baseline to detect a CHANGE
  // against; first enrichment owns that case, not this one. (The same honesty
  // the persona-drift lane keeps: a never-enriched record is not drift.)
  const { data: contact, error: readError } = await supabase
    .from("contacts")
    .select("id, enriched_at, last_enriched_at")
    .eq("id", contactId)
    .eq("brokerage_id", brokerageId)
    .maybeSingle()

  if (readError) return { queued: false, reason: "error", error: readError.message }
  if (!contact) return { queued: false, reason: "error", error: "Contact not found" }
  if (!contact.enriched_at && !contact.last_enriched_at) {
    // Not enriched yet — queue the FIRST enrichment instead of a re-check.
    const first = await queueContactEnrichment({
      contactId,
      brokerageId,
      triggerType: params.triggerType,
      supabase,
    })
    return first.queued
      ? { queued: true }
      : { queued: false, reason: "not_enriched", error: first.error }
  }

  const verdict = await isContactInLiveDeal({ contactId, brokerageId, supabase })
  if (verdict.inLiveDeal) {
    // Either the stage change was mid-deal, or another deal is still running.
    // Nothing to do — the next deal-end event, or the nightly sweep, will pick
    // this contact up once it is genuinely clear.
    return { queued: false, reason: "live_deal", error: verdict.error }
  }

  const { data: existing, error: existingError } = await supabase
    .from("lead_enrichment_queue")
    .select("id")
    .eq("brokerage_id", brokerageId)
    .eq("contact_id", contactId)
    .in("status", ["pending", "processing"])
    .limit(1)
    .maybeSingle()

  if (existingError) return { queued: false, reason: "error", error: existingError.message }
  if (existing?.id) return { queued: false, reason: "already_queued" }

  const { error: insertError } = await supabase.from("lead_enrichment_queue").insert({
    contact_id: contactId,
    lead_id: null,
    brokerage_id: brokerageId,
    enrichment_type: "osint_profile",
    enrichments_needed: ["life_events"],
    status: "pending",
    trigger_type: params.triggerType,
    queued_at: new Date().toISOString(),
    retry_count: 0,
    max_retries: 3,
  })

  if (insertError) return { queued: false, reason: "error", error: insertError.message }
  return { queued: true }
}

// ─── SHARED PRE-FLIGHT ───────────────────────────────────────────────────────

/**
 * The gate every enrichment entry point crosses. Returns `null` when it is safe
 * to spend, or the outcome to return otherwise.
 *
 * Order matters: the SUPPRESSION check runs before the budget check, because the
 * suppression answer is the owner's rule and must be observed even for a
 * brokerage with unlimited budget.
 */
async function preflight(params: {
  contactId: string
  brokerageId: string
  supabase: SupabaseClient<any, any, any>
  addCost: number
  label: string
}): Promise<{ blocked: true; skipped: "live_deal" | "budget"; error?: string } | { blocked: false }> {
  const verdict = await isContactInLiveDeal({
    contactId: params.contactId,
    brokerageId: params.brokerageId,
    supabase: params.supabase,
  })
  if (verdict.inLiveDeal) {
    console.log(
      `[enrichment] ${params.label} suppressed for ${params.contactId} — ${verdict.reason}` +
        (verdict.entityId ? ` ${verdict.entityId}` : "") +
        (verdict.error ? ` (${verdict.error})` : ""),
    )
    return { blocked: true, skipped: "live_deal", error: verdict.error }
  }

  const { checkVendorBudget } = await import("@/lib/vendor-governance/budget-gate")
  const budget = await checkVendorBudget({ brokerageId: params.brokerageId, addCost: params.addCost })
  if (!budget.allowed) {
    console.warn(
      `[enrichment] ${params.label} blocked for ${params.contactId} — vendor budget ` +
        `${budget.spent}/${budget.budget} for tier ${budget.planTier}`,
    )
    return { blocked: true, skipped: "budget" }
  }

  return { blocked: false }
}

// ─── ENRICH ONE CONTACT ──────────────────────────────────────────────────────

/**
 * Full enrichment of one contact: email/phone validation, PeopleData demographic
 * append, OSINT public/court/property records and life events.
 *
 * `brokerageId` is applied to the initial read AND to every write, so this is
 * safe to run with the service client from an unattended caller. The read
 * destructures `error` — "refused" and "no such contact" are the same shape from
 * supabase-js and only one of them is a reason to give up quietly.
 */
export async function enrichContactRecord(params: {
  contactId: string
  brokerageId: string
  trigger?: EnrichmentTrigger
  forceRefresh?: boolean
  /** WAVE 159 (159T, R-06 round 3): the users.id of the seat that asked (the session door passes it) — WHO initiated, on the receipt. */
  requestedByUserId?: string | null
  supabase?: SupabaseClient<any, any, any>
}): Promise<EnrichmentOutcome> {
  const { contactId, brokerageId } = params
  if (!contactId || !brokerageId) {
    return { success: false, enriched: false, error: "contactId and brokerageId are required" }
  }

  const supabase = params.supabase ?? createServiceClient()
  // R-06 round 3: what the paid pass has spent so far — read by the catch below, which a throw inside the pass reaches.
  const spend = { reserved: false, charged: 0 }

  try {
    const { data: contact, error: readError } = await supabase
      .from("contacts")
      // Wave 144 (lane 144E): + the provider-written profile columns (PROVIDER_WRITTEN_PROFILE_COLUMNS), so the write below can
      // tell a GAP from a value a human stated (provider-dedup.ts protectStatedValues — no silent overwrite).
      .select("id, brokerage_id, first_name, last_name, email, phone, address, city, state, zip_code, enriched_at, enrichment_profile, age_range, gender, occupation, education_level, home_owner_status, home_value_estimate, marital_status, household_income, net_worth_range, linkedin_url, facebook_url, twitter_url, life_events, last_life_event_detected")
      .eq("id", contactId)
      .eq("brokerage_id", brokerageId)
      .maybeSingle()

    if (readError) return { success: false, enriched: false, error: readError.message }
    if (!contact) return { success: false, enriched: false, skipped: "not_found", error: "Contact not found" }

    if (contact.enriched_at && !params.forceRefresh) {
      return { success: true, enriched: false, skipped: "already_enriched" }
    }

    // WAVE 159 (lane 159T, R-06 round 2) — THE SAME "ALREADY BOUGHT" RULE ON THE DIRECT DOOR. The nightly net
    // (app/api/cron/contact-enrichment/route.ts → here, trigger "auto") selects every contact with `enriched_at` NULL — which a
    // CHARGED no-match from the drain, or a charge-then-throw, leaves NULL — and bought it again every night. The one history
    // reader (identifier-guard.ts: the queue rows' cost, reservations included, and the paid-egress receipts) now answers
    // first: a live queue row is the drain's to finish, a purchase inside the window is not re-bought. Only forceRefresh (the
    // session door admits it for tenant admins only) skips this. A history that cannot be read refuses (fail closed).
    if (!params.forceRefresh) {
      const history = await readEnrichmentPurchaseHistory(supabase, { brokerageId, column: "contact_id", subjectId: contactId, enrichmentType: "skip_trace" })
      // The direct door names no requester, so even a "manual" trigger here is judged as automatic.
      const refusal = enrichmentRepurchaseRefusal(history, { triggerType: params.trigger === "manual" ? "manual_request" : (params.trigger ?? "auto") })
      if (refusal?.reason === "error") return { success: false, enriched: false, error: refusal.error }
      if (refusal) return { success: true, enriched: false, skipped: refusal.reason }
    }

    // Nothing for a provider to match on — refuse before spending. See
    // hasUsableIdentifier: this is what stops the nightly sweep re-buying a
    // guaranteed miss on every social-DM stub, every night, forever.
    if (!hasUsableIdentifier(contact)) {
      return { success: true, enriched: false, skipped: "no_identifier" }
    }

    const gate = await preflight({
      contactId,
      brokerageId,
      supabase,
      addCost: ESTIMATED_ENRICHMENT_COST_USD,
      label: "enrich",
    })
    if (gate.blocked) {
      return { success: true, enriched: false, skipped: gate.skipped, error: gate.error }
    }

    // ── WAVE 159 (lane 159T, R-06 round 3) — RESERVE BEFORE THE FIRST PAID CALL, SETTLE AFTER (law 5) ─────────────────
    // This door does not go through the queue, so the drain's reservation on the queue row never covered it: a provider that
    // charged and then a throw left NO evidence, and the next pass (the nightly sweep sees `enriched_at` still NULL) bought the
    // person again. The evidence now rides the SURVIVOR receipt rail — the action ledger (lib/kernel/action-ledger.ts
    // withActionLedger), never a second spend ledger: the CLAIM, written before any paid call, is the reservation (status
    // `proposed`, detail.vendor + reserved_usd, subject = this contact); each paid leg's charge is attached to that receipt as
    // the provider answers (detail.charged_usd); the settle records the real total as cost_usd. A throw is settled
    // failed/`threw` with the charges kept, and the catch below raises a high-severity exception. readEnrichmentPurchaseHistory
    // (identifier-guard.ts) reads every one of those states as SPENT until an operator proves otherwise. The idempotency key is
    // tenant + contact + action + trigger + UTC day: a replayed request finds the receipt and buys nothing. A ledger that
    // refuses the claim refuses the purchase (a paid call that cannot leave its receipt is not made).
    const { withActionLedger, attachActionEvidence } = await import("@/lib/kernel/action-ledger")
    const trigger = params.trigger ?? "auto"
    const receiptKey = [brokerageId, "contact", contactId, DIRECT_ENRICH_ACTION, `${trigger}:${new Date().toISOString().slice(0, 10)}`].join(":")
    let receiptId: string | null = null
    const charges: Array<{ leg: string; usd: number }> = []
    const recordCharge = async (usd: number, leg: string): Promise<void> => {
      if (!(Number.isFinite(usd) && usd > 0)) return
      spend.charged = Math.round((spend.charged + usd) * 100) / 100
      charges.push({ leg, usd })
      if (!receiptId) return
      const r = await attachActionEvidence({ id: receiptId, brokerageId, evidence: { charge: "recorded", charged_usd: spend.charged, charges } }, { client: supabase })
      if (!r.ok) console.error(`[enrichment] charge evidence for ${contactId} not attached (${r.error}) — the reservation still stands as spend`)
    }

    const paidPass = async (): Promise<EnrichmentOutcome> => {
    spend.reserved = true
    {
      const { data: claimRow, error: claimErr } = await supabase.from("agent_action_ledger").select("id").eq("brokerage_id", brokerageId).eq("idempotency_key", receiptKey).maybeSingle()
      if (claimErr || !claimRow) console.error(`[enrichment] reservation receipt for ${contactId} not re-read (${claimErr?.message ?? "no row"}) — charges ride the settle only`)
      else receiptId = (claimRow as { id: string }).id
    }
    let enrichmentData: Record<string, any> = {}

    // 1. Validate email (free — provider-side validation, no vendor ledger entry)
    if (contact.email) {
      const emailValidation = await validateEmail(contact.email as string)
      if (emailValidation?.valid) {
        await supabase
          .from("contacts")
          .update({ email_verified: true, email_verification_date: new Date().toISOString() })
          .eq("id", contactId)
          .eq("brokerage_id", brokerageId)
      }
    }

    // 2. Validate phone
    if (contact.phone) {
      const phoneValidation = await validatePhone(contact.phone as string)
      if (phoneValidation?.valid) {
        await supabase
          .from("contacts")
          .update({
            phone_verified: true,
            phone_verification_date: new Date().toISOString(),
            phone_type: phoneValidation.type,
          })
          .eq("id", contactId)
          .eq("brokerage_id", brokerageId)
      }
      // Stamp the TCPA gate's columns too (phone_status / phone_validated_at) —
      // the gate's 90-day RND-staleness check reads them and, until this call,
      // NOTHING wrote them, so every consented contact eventually read as stale.
      // Only a REAL verdict stamps: type "unknown" means the Twilio Lookup fell
      // back to format-only, and resetting the staleness clock on a fallback
      // would fake a validation that never ran. Best-effort: a refused stamp is
      // logged and never fails the enrichment.
      if (phoneValidation && (!phoneValidation.valid || phoneValidation.type !== "unknown")) {
        const { recordPhoneValidation } = await import("@/lib/communication/tcpa-gate")
        const stamp = await recordPhoneValidation({
          contactId,
          status: phoneValidation.valid ? "valid" : "invalid",
        })
        if (!stamp.ok) {
          console.error("[contact-enrichment] phone_status stamp refused:", stamp.error)
        }
      }
    }

    // 3. PeopleData — paid, one record. Lane 85C (owner verbatim: "add location for contact
    // enrichment"): the contact's own city / state / ZIP ride beside the name — PDL admits a name
    // only with a location qualifier, so a name-only contact could never match before this.
    const personData = await peopleData.enrich({
      firstName: contact.first_name as string,
      lastName: contact.last_name as string,
      email: (contact.email as string) ?? undefined,
      phone: (contact.phone as string) ?? undefined,
      city: (contact.city as string | null) ?? null,
      state: (contact.state as string | null) ?? null,
      postalCode: (contact.zip_code as string | null) ?? null,
    })

    // PLATFORM LEDGER (vendor_usage_tracking) at the outcome's real price: PDL bills per
    // successful match only (lib/external/peopledata-client.ts constants), so a no-match
    // books $0 — meterVendorSpend no-ops on zero rather than pricing a unit at the
    // matched rate (lane 81B; was a unitCount:1 through the normalizer).
    {
      const { PEOPLEDATA_MATCH_COST_USD, PEOPLEDATA_NO_MATCH_COST_USD } = await import("@/lib/external/peopledata-client")
      const { meterVendorSpend } = await import("@/lib/vendor-governance/meter-vendor")
      await meterVendorSpend({
        vendorName: "peopledata",
        usageType: "skip_trace",
        cost: personData ? PEOPLEDATA_MATCH_COST_USD : PEOPLEDATA_NO_MATCH_COST_USD,
        brokerageId,
        systemSource: "skip_trace",
        metadata: { lane: "contact_enrichment", trigger: params.trigger ?? "auto", matched: Boolean(personData) },
        attribution: { contactId },
      })
      await recordCharge(personData ? PEOPLEDATA_MATCH_COST_USD : PEOPLEDATA_NO_MATCH_COST_USD, "peopledata") // R-06 round 3: as the provider answers
    }

    // TOMBSTONE (CLAUDE.md §1.1, lane 85C): the inline PeopleData → contacts column literal that
    // stood here (age_range / gender / marital_status / household_income / home_owner_status /
    // home_value_estimate / occupation / social URLs, picked straight off the PDL object) is DELETED —
    // a SECOND mapping of one provider onto one table (lane 84C open item #4). Survivor:
    // lib/lead-pipeline/enrichment-column-map.ts::buildPeopleDataProfile (:187) →
    // peopleDataProfileToContactColumns (:73), the builder + column mapper the drain
    // (enrichment-orchestrator.ts) already uses. What the survivor was missing, merged onto it first:
    // nothing — it already mapped every column the literal did, plus education_level, peopledata_id,
    // social_handles, net_worth_range and credit_score_range the literal dropped.
    // `data_source` / `confidence_score` stay here: they are this lane's own columns, not the mapper's.
    let profile: Record<string, any> | null = null
    // The provider that answered THIS pass when PeopleData did not (the paid household rung).
    let paidRungProvider: EnrichmentProvider | null = null
    if (personData) {
      profile = carryForwardHouseholdFinancials(
        buildPeopleDataProfile(personData),
        (contact.enrichment_profile as Record<string, any> | null) ?? null,
      )
      enrichmentData = {
        ...enrichmentData,
        data_source: "peopledata",
        confidence_score: personData.enrichmentConfidence || 70,
      }
    }

    // 3b. HOUSEHOLD FINANCIALS paid rung (lane 85C) — marital status / household income / net worth /
    // modeled credit band still missing after PDL (which sells none of them) and whatever BatchData's
    // already-bought demographic dataset put on this contact. Asked only for a gap it can fill, under
    // the same vendor budget gate, booked on the platform ledger inside appendModeledCredit.
    {
      const { appendModeledCredit } = await import("@/lib/enrichment/household-financials")
      const credit = await appendModeledCredit({
        profile: profile ?? { ...((contact.enrichment_profile as Record<string, any> | null) ?? {}) },
        identity: {
          firstName: (contact.first_name as string | null) ?? null,
          lastName: (contact.last_name as string | null) ?? null,
          email: (contact.email as string | null) ?? null,
          phone: (contact.phone as string | null) ?? null,
          address: (contact.address as string | null) ?? null,
          city: (contact.city as string | null) ?? null,
          state: (contact.state as string | null) ?? null,
          zip: (contact.zip_code as string | null) ?? null,
        },
        brokerageId,
        lane: "contact_enrichment",
        attribution: { contactId },
      })
      await recordCharge(credit.cost, "versium_household") // R-06 round 3
      if (credit.filled.length > 0 || profile) profile = credit.profile
      if (credit.filled.length > 0) paidRungProvider = "versium"
    }

    // 4. OSINT — paid, several scrape requests.
    const osintData = await osint.searchPerson({
      firstName: contact.first_name as string,
      lastName: contact.last_name as string,
      email: (contact.email as string) ?? undefined,
      phone: (contact.phone as string) ?? undefined,
      city: (contact.city as string) ?? undefined,
      state: (contact.state as string) ?? undefined,
    })

    await trackVendorUsageService({
      vendor: "zenrows",
      systemSource: "osint_search",
      unitCount: OSINT_REQUESTS_PER_SEARCH,
      brokerageId,
      contactId,
      metadata: { lane: "contact_enrichment", trigger: params.trigger ?? "auto" },
    })
    // R-06 round 3: the scrape fan is billed per request whatever it found (booked just above at its unit count); its estimate
    // is the one figure this door holds for it (6 requests @ $0.01 — the same number the life-change pre-flight uses).
    await recordCharge(ESTIMATED_LIFE_CHECK_COST_USD, "zenrows")

    // C20 (wave 148, lane 148F): the OSINT pass used to REPLACE contacts.life_events with whatever this one search found (and with
    // [] when it found nothing, or when OSINT did not run) — the person's life-event history, chronology and all, erased on every
    // enrichment, and last_life_event_detected nulled with it. It now MERGES through the ONE write rule
    // (lib/enrichment/life-event-vocabulary.ts mergeLifeEvents: canonical spelling, event_at / observed_at / sequence / supersedes,
    // same-event dedup) and the stamp moves only when something NEW was added.
    let lifeEventsAdded = 0
    if (osintData) {
      const lifeMerge = mergeLifeEvents((contact as { life_events?: unknown }).life_events, osintData.life_events || [], { now: new Date() })
      lifeEventsAdded = lifeMerge.added.length
      enrichmentData = {
        ...enrichmentData,
        public_records: osintData.public_records || [],
        court_records: osintData.court_records || [],
        property_records: osintData.property_records || [],
        life_events: lifeMerge.events,
        last_life_event_detected: lifeEventsAdded > 0 ? new Date().toISOString() : ((contact as { last_life_event_detected?: string | null }).last_life_event_detected ?? null),
      }

      if (osintData.social_profiles?.length) {
        const findProfile = (platform: string) =>
          osintData.social_profiles.find((p) => p.platform === platform)?.url
        // OSINT fills a social URL only where the PDL profile (mapped below) has none.
        enrichmentData.linkedin_url = profile?.linkedin_url || findProfile("linkedin")
        enrichmentData.facebook_url = profile?.facebook_url || findProfile("facebook")
        enrichmentData.twitter_url = profile?.twitter_url || findProfile("twitter")
      }
    }

    // The ONE mapper's contact columns (lane 85C). Its `enrichment_source` is the PROVIDER — and that
    // is now the column's only meaning (wave 86, owner: "more provider unless trigger is needed").
    // TOMBSTONE (§6): the trigger value (`params.source ?? "auto"`) that overwrote the mapper's provider
    // here is DELETED; the trigger is on the ledger rows' metadata above. A pass where only the paid
    // household rung answered records that rung's provider; a pass where no provider answered leaves
    // the column as it was (it never claims a provider that sold nothing).
    const mappedColumns: Record<string, unknown> = personData && profile ? peopleDataProfileToContactColumns(profile) : {}
    if (!personData && profile) {
      // No PDL match: map only the household columns the paid rung may have filled (the rest of the
      // profile is an older pass's, already on the row).
      Object.assign(mappedColumns, householdFinancialContactColumns(householdFinancialsFromProfile(profile)))
    }
    const enrichmentProvider: EnrichmentProvider | null =
      personData ? (enrichmentProviderOf(mappedColumns.enrichment_source) ?? "peopledata") : paidRungProvider
    delete mappedColumns.enrichment_source
    // C20 (wave 148, 148F): a provider profile's life events join the SAME merged history (never a second, overwriting write of the
    // column through the mapper's spread).
    if (Array.isArray(mappedColumns.life_events)) {
      const pdlMerge = mergeLifeEvents(Array.isArray(enrichmentData.life_events) ? enrichmentData.life_events : (contact as { life_events?: unknown }).life_events, mappedColumns.life_events as unknown[], { now: new Date() })
      lifeEventsAdded += pdlMerge.added.length
      enrichmentData.life_events = pdlMerge.events
      enrichmentData.last_life_event_detected = lifeEventsAdded > 0 ? new Date().toISOString() : (enrichmentData.last_life_event_detected ?? (contact as { last_life_event_detected?: string | null }).last_life_event_detected ?? null)
      delete mappedColumns.life_events
    }

    // 5. Persist. Tenant-anchored on both the PK and the brokerage.
    //
    // The payload is built ABOVE the query rather than inline: the tenant-scope
    // guard reads a fixed window after `.from(`, so burying `.eq("brokerage_id",
    // …)` behind a 20-key payload makes a correctly-scoped write look unscoped
    // (app/actions/home-value.ts carries the same note for the same reason).
    // Keeping the chain short keeps the scope auditable at a glance.
    // FIELD PROVENANCE (wave 100, lane 100C — THE ONE writer, enrichment-column-map.ts::stampFieldProvenance).
    // The profile spread below used to REPLACE the stored field_provenance with PeopleData's (or drop it);
    // the prior stamps now go first, PeopleData's mapped columns next, and what the OSINT people search
    // filled (social URLs PeopleData lacked, life events, public / court / property records) last.
    const priorProfile = (contact.enrichment_profile as Record<string, any> | null) ?? {}
    const osintFilled: string[] = []
    if (osintData) {
      for (const k of ["linkedin_url", "facebook_url", "twitter_url"] as const) {
        if (enrichmentData[k] && enrichmentData[k] !== profile?.[k]) osintFilled.push(k)
      }
      if (lifeEventsAdded > 0) osintFilled.push("life_events")
      for (const k of ["public_records", "court_records", "property_records"] as const) {
        if (Array.isArray(enrichmentData[k]) && enrichmentData[k].length > 0) osintFilled.push(k)
      }
    }
    const osintProvenance = stampFieldProvenance(osintFilled, { source: "zenrows", capability: "person.osint_search", purpose: "osint" })
    const nextProfile = profile || osintFilled.length > 0
      ? withFieldProvenance({ ...priorProfile, ...(profile ?? {}) }, fieldProvenanceOf(priorProfile), fieldProvenanceOf(profile), osintProvenance)
      : null
    const enrichmentUpdate = {
      // PDL demographics + the four household financials, through the ONE mapper (only present
      // values — a miss never nulls a column an earlier enrichment filled).
      ...mappedColumns,
      ...(nextProfile && { enrichment_profile: nextProfile }),
      linkedin_url: enrichmentData.linkedin_url ?? mappedColumns.linkedin_url,
      facebook_url: enrichmentData.facebook_url ?? mappedColumns.facebook_url,
      twitter_url: enrichmentData.twitter_url ?? mappedColumns.twitter_url,
      instagram_url: enrichmentData.instagram_url,
      // C20: written only when the OSINT pass ran (the merged history) — a pass without it never touches the stored events.
      ...(Array.isArray(enrichmentData.life_events) ? { life_events: enrichmentData.life_events, last_life_event_detected: enrichmentData.last_life_event_detected } : {}),
      public_records: enrichmentData.public_records || [],
      court_records: enrichmentData.court_records || [],
      property_records: enrichmentData.property_records || [],
      data_source: enrichmentData.data_source,
      confidence_score: enrichmentData.confidence_score || 70,
      // Written in the SAME update as the payload. Splitting the tracking
      // stamps into a second round-trip (as the old action did) means a failed
      // second write leaves a contact that looks unenriched and gets re-billed
      // on the next sweep.
      enriched_at: new Date().toISOString(),
      ...(enrichmentProvider && { enrichment_source: enrichmentProvider }),
      last_life_change_check: new Date().toISOString(),
    }
    // NO SILENT OVERWRITE (wave 144, lane 144E — owner ruling 10's dedup rule): a value a human STATED (staff edit, the
    // person's own portal edit, an AI-conversation statement) is never replaced by a provider's different value. The
    // provider's offer is RECORDED (enrichment_profile.provider_conflicts) and the stated value's provenance stamp is kept —
    // a gap is still filled and a provider-written value is still refreshed. lib/enrichment/provider-dedup.ts.
    const { protectStatedValues, withProviderConflicts, keepPriorStamps } = await import("@/lib/enrichment/provider-dedup")
    const guarded = protectStatedValues(contact as Record<string, unknown>, enrichmentUpdate as Record<string, unknown>, enrichmentProvider ?? "osint")
    const guardedUpdate: Record<string, unknown> = guarded.patch
    if (guarded.conflicts.length > 0) {
      const base = (guardedUpdate.enrichment_profile as Record<string, unknown> | undefined) ?? { ...priorProfile }
      guardedUpdate.enrichment_profile = withProviderConflicts(keepPriorStamps(base, priorProfile, guarded.conflicts.map((c) => c.field)), guarded.conflicts)
      console.info(`[enrichment] ${guarded.conflicts.length} stated value(s) kept over a provider offer on ${contactId}: ${guarded.conflicts.map((c) => c.field).join(", ")}`)
    }
    const { error: updateError } = await supabase
      .from("contacts")
      .update(guardedUpdate)
      .eq("brokerage_id", brokerageId)
      .eq("id", contactId)

    if (updateError) {
      console.error("[enrichment] failed to save enrichment data:", updateError)
      return { success: false, enriched: false, error: updateError.message }
    }

    // WAVE 144 (lane 144Z): a NEW dated behaviour fact on the profile (PeopleData job change / location history, Versium
    // indicators) is PUSHED to the AI ISA (online_intent_detected) — the profile is diffed BEFORE vs AFTER, so an unchanged fact
    // re-captured on a re-run is not "new". Life events are pushed by runLifeChangeCheck, which reads both sides of them. Never
    // fails the enrichment it follows.
    if (guardedUpdate.enrichment_profile) {
      try {
        const { publishNewIntentFacts } = await import("@/lib/enrichment/intent-signal-sources")
        await publishNewIntentFacts(supabase, { brokerageId, contactId }, { enrichment_profile: priorProfile }, { enrichment_profile: guardedUpdate.enrichment_profile as Record<string, unknown> })
      } catch (e) { console.warn("[enrichment] intent push skipped (non-blocking):", e instanceof Error ? e.message : e) }
    }

    // RELATIONSHIP GRAPH (wave 102, lane 102B): the Versium/BatchData household rung just landed a
    // marital status (or a mailing address) on this contact — derive the household edges against the
    // tenant's other contacts at the same address (lib/kernel/relationship-graph.ts). Additive: the
    // enrichment write is already saved; a lost edge is logged, never reported as a failed enrichment.
    if ("marital_status" in guardedUpdate || "mailing_address" in guardedUpdate || "address" in guardedUpdate) {
      try {
        const { deriveHouseholdEdges } = await import("@/lib/kernel/relationship-graph")
        const edges = await deriveHouseholdEdges(supabase, { brokerageId, contactId })
        if (edges.errors.length > 0 && !edges.degraded) console.error(`[enrichment] household edges for ${contactId}: ${edges.errors.join("; ")}`)
      } catch (e) {
        console.error("[enrichment] household edge derivation failed (non-blocking)", e)
      }
    }
    // RELATIONSHIP GRAPH (wave 102.1, lane 102F): an address or a residence signal (home_owner_status)
    // landing on the contact — when that address IS a listing this tenant holds, the contact
    // `occupies` it (lib/kernel/relationship-graph.ts deriveOccupancyEdges). Additive, never a failed enrichment.
    if ("home_owner_status" in guardedUpdate || "mailing_address" in guardedUpdate || "address" in guardedUpdate) {
      try {
        const { deriveOccupancyEdges } = await import("@/lib/kernel/relationship-graph")
        const occ = await deriveOccupancyEdges(supabase, { brokerageId, contactId, source: "contact_enrichment" })
        if (occ.errors.length > 0 && !occ.degraded) console.error(`[enrichment] occupancy edges for ${contactId}: ${occ.errors.join("; ")}`)
      } catch (e) {
        console.error("[enrichment] occupancy edge derivation failed (non-blocking)", e)
      }
    }

    // ONLINE AUDIENCE APPEND (wave 144, lane 144E — owner ruling 10: a MATCH + APPEND of the person's hashed online
    // identifiers onto the record, NOT targeting). REQUIRED GAP ONLY: the rung asks Versium only when this tenant runs a
    // governed customer-list audience on a platform Versium serves, only for those platforms, and only when the contact's
    // block is absent or stale; it pre-flights the budget and books its own ledger row (online-audience-store.ts). Additive:
    // the enrichment write is already saved — a refused append is logged, never a failed enrichment.
    try {
      const { appendOnlineAudienceForContact } = await import("@/lib/enrichment/online-audience-store")
      const oa = await appendOnlineAudienceForContact(supabase, { contactId, brokerageId })
      if (!oa.ok) console.error(`[enrichment] online-audience append for ${contactId} (non-blocking): ${oa.error ?? oa.skipped ?? "refused"}`)
    } catch (e) {
      console.error("[enrichment] online-audience append failed (non-blocking)", e)
    }

    return { success: true, enriched: true }
    }

    return await withActionLedger<EnrichmentOutcome>({
      brokerageId,
      action: DIRECT_ENRICH_ACTION,
      actor: params.requestedByUserId ? { type: "user", userId: params.requestedByUserId } : { type: "system" },
      subject: { type: "contact", id: contactId },
      idempotencyKey: receiptKey,
      riskClass: "FINANCIAL",
      systemSource: "contact_enrichment",
      policyKey: "resource_allocation",
      detail: { vendor: "peopledata", legs: ["peopledata", "versium_household", "zenrows"], charge: "reserved", reserved_usd: ESTIMATED_ENRICHMENT_COST_USD, trigger, force_refresh: params.forceRefresh === true, requested_by: params.requestedByUserId ?? null },
    }, paidPass, {
      settle: (r) => r.success
        ? { status: "executed", outcome: r.enriched ? "enriched" : "not_enriched", provider: "peopledata", costUsd: spend.charged }
        : { status: "failed", outcome: "save_refused", provider: "peopledata", costUsd: spend.charged, error: r.error ?? null },
      replay: (claim) => claim.kind === "refused"
        ? { success: false, enriched: false, error: `no paid call without its receipt — ${claim.error}` }
        : claim.kind === "in_flight" ? { success: true, enriched: false, skipped: "in_flight" }
        : { success: true, enriched: false, skipped: "already_enriched" },
    }, { client: supabase })
  } catch (error) {
    console.error("[enrichment] enrichContactRecord error:", error)
    // R-06 round 3 — a throw AFTER the paid pass reserved or charged is spend with no finished result: the receipt keeps the
    // reservation / charges (settled failed/threw by withActionLedger) and an operator sees it here — never silence.
    if (spend.reserved || spend.charged > 0) {
      const note = spend.charged > 0
        ? `Charged $${spend.charged.toFixed(2)} then failed — counted as SPENT, not re-bought automatically.`
        : `Charge reserved ($${ESTIMATED_ENRICHMENT_COST_USD.toFixed(2)}) and not settled — counted as SPENT until an operator proves otherwise.`
      // Wave 159 (159X1): through the ONE automation_errors writer (lib/errors/collect-error.ts collectError), never a
      // hand-rolled insert — it writes the same row (status 'open', the brokerage, the context) plus the stack trace and
      // the resolution-log entry the error console reads. It never throws; a null id is its refusal, logged here.
      const errorId: string | null = await collectError({
        client: supabase,
        workflowName: "contact_enrichment",
        errorMessage: `${note} ${String(error).slice(0, 300)}`,
        stack: error instanceof Error ? error.stack : undefined,
        severity: "high",
        brokerageId: brokerageId ?? undefined,
        context: { entityType: "contact", entityId: contactId, reason: spend.charged > 0 ? "charged_then_threw" : "unsettled_charge_reservation", charged_usd: spend.charged, reserved_usd: ESTIMATED_ENRICHMENT_COST_USD, action: DIRECT_ENRICH_ACTION },
      })
      if (!errorId) console.error(`[enrichment] SPENT exception for ${contactId} was not recorded — the error collector refused it`)
    }
    return { success: false, enriched: false, error: String(error) }
  }
}

// ─── LIFE-CHANGE RE-CHECK ────────────────────────────────────────────────────

/**
 * Criterion 2 — "also check if a life change or other change happens for the
 * contact". OSINT-only: no PeopleData record is bought, because this asks
 * "what changed?", not "who is this?".
 *
 * New events are appended to contacts.life_events (jsonb) keyed on the event
 * TYPE, which is the identity this codebase gives an element (see
 * markLifeChangeNotified — the array elements carry no id).
 */
export async function runLifeChangeCheck(params: {
  contactId: string
  brokerageId: string
  supabase?: SupabaseClient<any, any, any>
  /** Recorded on the lifecycle event so the reason for the check is auditable. */
  trigger?: string
}): Promise<LifeChangeOutcome> {
  const { contactId, brokerageId } = params
  if (!contactId || !brokerageId) {
    return { success: false, changesFound: 0, error: "contactId and brokerageId are required" }
  }

  const supabase = params.supabase ?? createServiceClient()

  try {
    const { data: contact, error: readError } = await supabase
      .from("contacts")
      .select("id, first_name, last_name, city, state, life_events, enrichment_profile")
      .eq("id", contactId)
      .eq("brokerage_id", brokerageId)
      .maybeSingle()

    if (readError) return { success: false, changesFound: 0, error: readError.message }
    if (!contact) return { success: false, changesFound: 0, skipped: "not_found", error: "Contact not found" }

    // The OSINT query is built from `${firstName} ${lastName}` — a placeholder
    // name searches for a person who does not exist.
    if (!hasUsableIdentifier(contact)) {
      return { success: true, changesFound: 0, skipped: "no_identifier" }
    }

    const gate = await preflight({
      contactId,
      brokerageId,
      supabase,
      addCost: ESTIMATED_LIFE_CHECK_COST_USD,
      label: "life-change-check",
    })
    if (gate.blocked) return { success: true, changesFound: 0, skipped: gate.skipped, error: gate.error }

    // ── SEARCH-ENRICHMENT RUNG FIRST (wave 82 lane A) ──────────────────────
    // lib/enrichment/web-mention-search.ts: ONE provider door (dispatchWebSearch, Exa, booked
    // as vendor "exa"), ~$0.007/search inside Exa's free monthly credit, and an event is kept
    // only when the contact's FULL NAME and the event term share a result — with its URL as
    // evidence. The ZenRows people-search scrape below (~$0.06, keyword-anywhere flags) runs
    // ONLY when that rung could not run (Exa unconfigured / refused).
    type FoundEvent = { event: string; details: string; confidence: number; url?: string | null; publishedDate?: string | null }
    let found: FoundEvent[] = []
    const { searchPersonMentions } = await import("@/lib/enrichment/web-mention-search")
    const mentions = await searchPersonMentions({
      brokerageId, contactId,
      firstName: contact.first_name as string, lastName: contact.last_name as string,
      city: (contact.city as string) ?? null, state: (contact.state as string) ?? null,
    })
    if (mentions.ran) {
      found = mentions.events.map((e) => ({
        event: e.event, details: e.evidence, confidence: 70, url: e.url, publishedDate: e.publishedDate,
      }))
    } else {
      const osintData = await osint.searchPerson({
        firstName: contact.first_name as string,
        lastName: contact.last_name as string,
        city: (contact.city as string) ?? undefined,
        state: (contact.state as string) ?? undefined,
      })

      await trackVendorUsageService({
        vendor: "zenrows",
        systemSource: "osint_search",
        unitCount: OSINT_REQUESTS_PER_SEARCH,
        brokerageId,
        contactId,
        metadata: { lane: "life_change_check", trigger: params.trigger ?? "scheduled", exa_rung: mentions.reason },
      })
      found = (osintData?.life_events ?? []).map((e) => ({ event: e.event, details: e.source, confidence: 50 }))
    }

    // §6 (wave 147, lane 147Z): ONE vocabulary (lib/enrichment/life-event-vocabulary.ts). C20 (wave 148, lane 148F): and ONE write
    // rule — mergeLifeEvents canonicalises the stored array (a retired spelling or the OSINT `{ event }` shape is the SAME event as
    // its canonical record), dedups the same event (type + event day; was "keyed on the TYPE", which could never record a SECOND
    // relocation), stamps event_at / observed_at / sequence and links a new record to the earlier one it supersedes. The event's
    // own date (the page's published date) is its event_at; when we found it is its observed_at.
    const nowIso = new Date().toISOString()
    const lifeMerge = mergeLifeEvents(contact.life_events, found.map((event) => ({
      type: event.event,
      details: event.details,
      detected_at: nowIso,
      confidence: event.confidence,
      ...(event.url ? { source_url: event.url } : {}),
      ...(event.publishedDate ? { source_date: event.publishedDate } : {}),
    })), { now: nowIso })
    const merged = lifeMerge.events
    const changesFound = lifeMerge.added.length
    if (lifeMerge.dropped.length > 0) console.warn(`[enrichment] life-change check dropped ${lifeMerge.dropped.length} token(s) outside the vocabulary: ${lifeMerge.dropped.map((d) => d.token).join(", ").slice(0, 200)}`)

    // ONE write, whether or not anything changed. The old implementation wrote
    // the whole array once PER new event inside the loop and then wrote the
    // timestamp again afterwards — N+1 round trips, and every one of them a
    // read-modify-write race against the others.
    const update: Record<string, unknown> = { last_life_change_check: new Date().toISOString() }
    if (changesFound > 0) {
      update.life_events = merged
      update.last_life_event_detected = new Date().toISOString()
      // FIELD PROVENANCE (wave 100, lane 100C — THE ONE writer): which rung found the new life events —
      // the Exa web-mention search (URL evidence) or the ZenRows people-search fallback.
      const prior = (contact.enrichment_profile as Record<string, any> | null) ?? {}
      update.enrichment_profile = withFieldProvenance(prior, fieldProvenanceOf(prior), stampFieldProvenance(["life_events"], {
        source: mentions.ran ? "exa" : "zenrows",
        capability: mentions.ran ? "person.web_mentions" : "person.osint_search",
        purpose: "osint",
      }))
    }

    const { error: writeError } = await supabase
      .from("contacts")
      .update(update)
      .eq("id", contactId)
      .eq("brokerage_id", brokerageId)

    if (writeError) return { success: false, changesFound: 0, error: writeError.message }

    // WAVE 144 (lane 144Z): a NEW public life event is PUSHED to the AI ISA (online_intent_detected → the ONE responder, which
    // answers a life event only through a PERSON — a service topic, never a message about the event). Never fails the check.
    if (changesFound > 0) {
      try {
        const { publishNewIntentFacts } = await import("@/lib/enrichment/intent-signal-sources")
        await publishNewIntentFacts(supabase, { brokerageId, contactId },
          { life_events: contact.life_events, last_life_event_detected: (contact as { last_life_event_detected?: string | null }).last_life_event_detected ?? null },
          { life_events: merged, last_life_event_detected: update.last_life_event_detected as string })
      } catch (e) { console.warn("[enrichment] life-event push skipped (non-blocking):", e instanceof Error ? e.message : e) }
    }

    return { success: true, changesFound }
  } catch (error) {
    console.error("[enrichment] runLifeChangeCheck error:", error)
    return { success: false, changesFound: 0, error: String(error) }
  }
}

// ─── WORK-LIST READERS (tenant explicit) ─────────────────────────────────────

/**
 * Contacts in this brokerage that have never been enriched AND are not in a live
 * deal. The suppression is applied HERE as well as inside `enrichContactRecord`
 * — belt and braces is deliberate: filtering the work list keeps the caller's
 * "processed N" counters honest, and re-checking per contact catches a stage
 * transition that happened while the batch was running.
 */
export async function listUnenrichedContacts(params: {
  brokerageId: string
  limit?: number
  supabase?: SupabaseClient<any, any, any>
}): Promise<{ contacts: Array<{ id: string }>; suppressed: number; error?: string }> {
  const limit = Math.max(1, Math.min(200, params.limit ?? 25))
  const supabase = params.supabase ?? createServiceClient()

  const { data, error } = await supabase
    .from("contacts")
    .select("id")
    .eq("brokerage_id", params.brokerageId)
    .is("enriched_at", null)
    .order("created_at", { ascending: false })
    .limit(limit)

  if (error) return { contacts: [], suppressed: 0, error: error.message }

  const ids = (data ?? []).map((r) => r.id as string)
  if (ids.length === 0) return { contacts: [], suppressed: 0 }

  const { suppressed, degraded, error: suppErr } = await contactsInLiveDeals({
    contactIds: ids,
    brokerageId: params.brokerageId,
    supabase,
  })
  // degraded === fail-closed: every id is in `suppressed`, so nothing is enriched.
  if (degraded) return { contacts: [], suppressed: ids.length, error: suppErr }

  return {
    contacts: ids.filter((id) => !suppressed.has(id)).map((id) => ({ id })),
    suppressed: suppressed.size,
  }
}

/**
 * Already-enriched contacts in this brokerage whose life-change check has gone
 * stale, excluding anyone in a live deal.
 *
 * `last_life_change_check` is nullable, and in SQL `col < 'x'` is NULL for a NULL
 * column — which filters the row OUT. The .or() names the null case explicitly
 * (the same null-safety defect the lead-lifecycle guard was written for).
 */
export async function listContactsDueForLifeChangeCheck(params: {
  brokerageId: string
  limit?: number
  intervalDays?: number
  supabase?: SupabaseClient<any, any, any>
}): Promise<{ contacts: Array<{ id: string }>; suppressed: number; error?: string }> {
  const limit = Math.max(1, Math.min(200, params.limit ?? 25))
  const days = params.intervalDays ?? LIFE_CHANGE_CHECK_INTERVAL_DAYS
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()
  const supabase = params.supabase ?? createServiceClient()

  const { data, error } = await supabase
    .from("contacts")
    .select("id")
    .eq("brokerage_id", params.brokerageId)
    .not("enriched_at", "is", null)
    .or(`last_life_change_check.is.null,last_life_change_check.lt.${cutoff}`)
    .order("last_life_change_check", { ascending: true, nullsFirst: true })
    .limit(limit)

  if (error) return { contacts: [], suppressed: 0, error: error.message }

  const ids = (data ?? []).map((r) => r.id as string)
  if (ids.length === 0) return { contacts: [], suppressed: 0 }

  const { suppressed, degraded, error: suppErr } = await contactsInLiveDeals({
    contactIds: ids,
    brokerageId: params.brokerageId,
    supabase,
  })
  if (degraded) return { contacts: [], suppressed: ids.length, error: suppErr }

  return {
    contacts: ids.filter((id) => !suppressed.has(id)).map((id) => ({ id })),
    suppressed: suppressed.size,
  }
}
