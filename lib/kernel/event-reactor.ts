// lib/kernel/event-reactor.ts
// THE KERNEL EVENT REACTOR (Phase 1).
//
// Today the kernel bus only NOTIFIES humans (processKernelEvent). This reactor is the second half:
// it fans the SAME event into the agentic/automation side so the lead lifecycle, marketing, and
// (in later phases) AI-ISA / video / podcast / social react in real time instead of waiting for a
// polling cron to scan lifecycle_events.
//
// Phase 1 consumer = campaign enrollment, run REACTIVELY through the canonical campaign_sequences
// spine (enrollMatchingSequences). The legacy marketing_campaign_triggers path (System B) is RETIRED
// (fold step 2) — campaign_sequences is the sole enrollment spine. The reactor only ENROLLS; the
// actual sends stay downstream behind the channel adapters' compliance/TCPA/brand gates — so
// reacting on an event never auto-sends anything ungated.
//
// Idempotency: enrollMatchingSequences skips an already-active enrollment, so the reactor and the
// campaign-sequence-steps cron never double-enroll. Never throws — a reactor failure must never
// break the notification path that calls it.

import "server-only"
import { createServiceClient } from "@/lib/supabase/service"
import { enrollMatchingSequences, writePortalUpdate } from "@/lib/kernel/event-fanout"
import { resolveEventContacts } from "@/lib/kernel/resolve-event-contacts"
import { publishManagerSignal } from "@/lib/kernel/manager-signals"
import type { ManagerKey } from "@/lib/kernel/manager-registry"
import { KernelEvent } from "@/lib/kernel/events"
import { cooperatingAgentCopyPlan, copyCooperatingAgentOnDealMoment } from "@/lib/offers/outside-agent-record"

// Valid KernelEvent string values — used to gate sequence enrollment + portal so a non-KernelEvent
// lifecycle string (e.g. "milestone.completed") never runs the campaign_sequences query or a portal
// write it was never meant to trigger.
const VALID_KERNEL_EVENTS = new Set<string>(Object.values(KernelEvent))

/**
 * linkDualJourneys, best-effort. The linker (lib/kernel/dual-intent-linker.ts)
 * is idempotent and an honest no-op for a single-sided contact; here it must
 * never throw and never block the concierge fan-out that follows. Its failure
 * is LOGGED with the contact id — a lost link is a move-up buyer whose Listing
 * Concierge never wakes, which must not vanish silently.
 */
async function linkDualIntentBestEffort(
  contactId: string,
  svc: ReturnType<typeof createServiceClient>,
): Promise<void> {
  try {
    const { linkDualJourneys } = await import("@/lib/kernel/dual-intent-linker")
    const link = await linkDualJourneys(contactId, svc)
    if (link.linked) {
      console.log(`[event-reactor] dual-intent link ensured for contact ${contactId} (dependency ${link.dependency?.reason ?? "n/a"})`)
    }
  } catch (err) {
    console.error(`[event-reactor] dual-intent link failed for contact ${contactId} (non-blocking):`, err)
  }
}

export interface ReactorResult {
  matched:  number
  enrolled: number
  skipped:  number
  errors:   number
  /** Canonical campaign_sequences enrolled for the resolved contact(s) (idempotent). */
  sequencesEnrolled: boolean
  /** Client-facing portal card(s) written (only when the event has a template). */
  portalUpdated: boolean
}

export interface DispatchKernelEventParams {
  /** KernelEvent value (its enum string) — matched against campaign_sequences.trigger_event. */
  event:        string
  brokerageId:  string
  entityType:   string
  entityId:     string
  metadata?:    Record<string, unknown> | null
  // ── Optional client-side context (forwarded by fanOutKernelEvent). When absent — e.g. an emitter
  //    that calls processKernelEvent directly — the reactor resolves the contact from entity/metadata
  //    so templated events still reach the portal regardless of which path emitted them. ──
  contactId?:        string
  buyerContactId?:   string
  sellerContactId?:  string
  transactionId?:    string
  listingId?:        string
  agentUserId?:      string
  /** Set by emitters that ARE the sequence engine (step-executor / enrollment-engine) so the events
   *  they emit don't re-trigger enrollment — preventing an enroll → execute → emit → enroll feedback
   *  loop. Notifications + portal still fire. */
  suppressEnrollment?: boolean
}

/**
 * Fan one kernel event into the agentic reactor. Routes to (A) canonical campaign_sequences
 * enrollment and (C) the template-gated client portal — now centralized here so EVERY emitter (all
 * ~98, via processKernelEvent) gets them uniformly. (B) the legacy marketing-trigger enrollment is
 * retired. The portal writer is template-gated (internal events have no template → no client card)
 * and idempotent (no duplicate cards on retry/emit/overlap).
 */
export async function dispatchKernelEvent(params: DispatchKernelEventParams): Promise<ReactorResult> {
  const svc = createServiceClient()
  const isKnownEvent  = VALID_KERNEL_EVENTS.has(params.event)
  const enrollAllowed = !params.suppressEnrollment

  // (B) Marketing-trigger enrollment — RETIRED (fold step 2). System A (campaign_sequences via
  // enrollMatchingSequences, below) is now the SOLE enrollment spine; the legacy
  // marketing_campaign_triggers path + its marketing-trigger-engine cron are gone. The
  // marketing_campaign_touchpoints ledger that de-confliction / attribution / team-query read is
  // now fed by System A's own sends (lib/campaign-sequences/touchpoint-bridge.ts), so those
  // consumers keep working without the legacy enrollment path.

  let sequencesEnrolled = false
  let portalUpdated     = false

  // Sequence enrollment + portal are only meaningful for real KernelEvents (campaign_sequences and
  // PORTAL_UPDATE_TEMPLATES are both keyed by KernelEvent values). Skipping non-KernelEvent strings
  // here also avoids the wasted contact-resolution + sequence queries (code-review #4).
  if (isKnownEvent) {
    // Resolve the contact(s) once: prefer explicit ids forwarded by the emitter (buyer + seller for
    // two-sided deals); else use the shared resolver, which returns BOTH represented sides for a
    // transaction (code-review #2 — bare callers no longer drop the seller). Also enrich the
    // transaction/listing ids so the portal card links correctly.
    const explicit = [params.contactId, params.buyerContactId, params.sellerContactId].filter(Boolean) as string[]
    let contactIds = Array.from(new Set(explicit))
    let transactionId = params.transactionId
    let listingId     = params.listingId
    // Role hints passed to the portal writer so it can resolve buyer/seller WITHOUT depending on
    // contacts.contact_type (which is often null/"lead") — otherwise audience-gated seller/buyer cards
    // get silently skipped when the role can't be confirmed.
    let buyerHint  = params.buyerContactId
    let sellerHint = params.sellerContactId
    if (contactIds.length === 0) {
      try {
        const r = await resolveEventContacts(svc, params.entityType, params.entityId)
        contactIds = Array.from(new Set(
          [r.contactId, r.buyerContactId, r.sellerContactId].filter(Boolean) as string[],
        ))
        transactionId ??= r.transactionId
        listingId     ??= r.listingId
        buyerHint     ??= r.buyerContactId
        sellerHint    ??= r.sellerContactId
      } catch (err) {
        console.error("[event-reactor] contact resolution failed:", err)
      }
    }

    if (contactIds.length > 0) {
      // (A) CANONICAL campaign_sequences enrollment — idempotent (skips active enrollments); gated by
      // suppressEnrollment to break the sequence-engine feedback loop (code-review #3).
      if (enrollAllowed) {
        try {
          await enrollMatchingSequences(params.event as KernelEvent, params.brokerageId, contactIds, params.agentUserId)
          sequencesEnrolled = true
        } catch (err) {
          console.error("[event-reactor] sequence enrollment failed:", err)
        }
      }

      // (C) Client portal — template-gated (no template → no-op) + idempotent. Centralized here so a
      // templated event produces its card no matter which path emitted it.
      try {
        portalUpdated = await writePortalUpdate(
          {
            event:          params.event as KernelEvent,
            brokerageId:    params.brokerageId,
            entityType:     params.entityType,
            entityId:       params.entityId,
            contactId:      params.contactId,
            buyerContactId: buyerHint,
            sellerContactId:sellerHint,
            transactionId,
            listingId,
            agentUserId:    params.agentUserId,
            metadata:       (params.metadata ?? {}) as Record<string, any>,
          },
          contactIds,
        )
      } catch (err) {
        console.error("[event-reactor] portal update failed:", err)
      }
    }
  }

  // (C-bis) THE COOPERATING BUYER'S AGENT IS COPIED (wave 94, lane 94B). Owner:
  // the outside buyer's agent "will be copied on notifications of the
  // accepted/counter offer and any activity on the transaction". Placed HERE,
  // the one point every emitted deal event passes, so a new emitter is covered
  // without a new call site. The plan is pure and decided before any read
  // (cooperatingAgentCopyPlan), so a non-deal event costs nothing; the accept
  // moment is owned by the parties packet (notifyTransactionParties) and is not
  // copied twice. Email only — never SMS. Never throws into the reactor.
  if (params.brokerageId && isKnownEvent && cooperatingAgentCopyPlan(params.event, (params.metadata ?? {}) as Record<string, unknown>, params.entityId)) {
    try {
      const copy = await copyCooperatingAgentOnDealMoment(svc as any, {
        brokerageId:   params.brokerageId,
        event:         params.event,
        entityType:    params.entityType,
        entityId:      params.entityId,
        transactionId: params.transactionId ?? null,
        metadata:      (params.metadata ?? {}) as Record<string, unknown>,
      })
      if (copy.error) console.error(`[event-reactor] cooperating agent copy (${params.event}): ${copy.error}`)
    } catch (err) {
      console.error("[event-reactor] cooperating agent copy failed:", err)
    }
  }

  // (D) Managed-Agent spawner — three per-entity Anthropic Managed Agents that run
  // autonomously off the request path. EARLY-START semantics: per the canonical business
  // process, the per-side agents kick the MOMENT a contact becomes buyer/seller (not
  // post-BBA / post-publish). They run phase-aware so the pre-representation work
  // (lender intro, qualification, listing-appointment scheduling, pre-listing CMA)
  // happens autonomously alongside the human agent.
  //
  // Triggers:
  //   - Deal Coordinator   — per transaction; on OFFER_ACCEPTED + TRANSACTION_STAGE_CHANGED
  //   - Buyer Concierge    — per buyer contact (or 'both'); on CONTACT_CREATED + BUYER_STATE_CHANGED
  //   - Listing Concierge  — per seller contact (or 'both'); on CONTACT_CREATED + LISTING_STAGE_CHANGED
  //
  // All three post back via the Anthropic webhook (app/api/webhooks/anthropic-agent) and
  // the shared spawn-helper handles idempotency at both the agent + session layers. Never
  // throws — missing ANTHROPIC_API_KEY (dev/staging) skips silently.
  if (params.brokerageId) {
    try {
      // Transaction-side
      if (
        params.entityType === "transaction" &&
        (params.event === KernelEvent.OFFER_ACCEPTED || params.event === KernelEvent.TRANSACTION_STAGE_CHANGED)
      ) {
        // WAVE 155 (155R17, G04): spawning the Deal Coordinator starts AUTONOMOUS AI work for the deal — the DECISION is the
        // existing autonomy gate (lib/managers/autonomy-gate.ts autonomyDecision) over its two halts: the platform's god switch
        // (loadPlatformHalt) and platform staff's per-tenant pause (loadTenantAutonomyHalt). The posture itself is NOT consulted
        // here — `approval_required` governs the coordinator's SENDS (which reach the approval queue), not whether it drafts. A
        // held decision spawns nothing; either way ONE receipt names what happened. A refused claim keeps today's behavior.
        const { createServiceClient } = await import("@/lib/supabase/service")
        const svcDc = createServiceClient()
        const { withActionLedger } = await import("@/lib/kernel/action-ledger")
        const { autonomyDecision, loadTenantAutonomyHalt } = await import("@/lib/managers/autonomy-gate")
        const { loadPlatformHalt } = await import("@/lib/platform/platform-controls")
        const dcBrokerageId = params.brokerageId
        const dcDecision = autonomyDecision({ managerKey: "deal_coordinator", effective: null, platformHalt: await loadPlatformHalt(svcDc as never), tenantHalt: await loadTenantAutonomyHalt(dcBrokerageId, svcDc as never) })
        let dcSpawn: { ok: boolean; skipped?: string | null; error?: string } | null = null
        const runDc = async (): Promise<void> => {
          if (!dcDecision.allow) return
          const { spawnDealCoordinatorForTransaction } = await import("@/lib/agents/deal-coordinator")
          dcSpawn = await spawnDealCoordinatorForTransaction({ brokerageId: dcBrokerageId, transactionId: params.entityId })
        }
        await withActionLedger<void>({ brokerageId: dcBrokerageId, action: "agent.deal_coordinator.spawn", actor: { type: "manager", managerKey: "deal_coordinator" }, subject: { type: "transaction", id: params.entityId }, riskClass: "LOW_RISK_WRITE", systemSource: "event_reactor", detail: { event: params.event, autonomy: dcDecision.allow ? "allow" : "held" } }, runDc, {
          settle: () => {
            const s = dcSpawn as { ok: boolean; skipped?: string | null; error?: string } | null
            if (!dcDecision.allow) return { status: "skipped", outcome: "autonomy_held", error: dcDecision.reason }
            if (s?.ok) return { status: "executed", outcome: s.skipped ? `spawn_${s.skipped}` : "spawned" }
            if (s?.skipped) return { status: "skipped", outcome: `spawn_${s.skipped}`, error: s.error ?? null }
            return { status: "failed", outcome: "spawn_failed", error: s?.error ?? "no spawn result" }
          },
          replay: (claim) => (claim.kind === "refused" ? runDc() : undefined),
        }, { client: svcDc as never })
      }
      // Contact-side — early-start on CONTACT_CREATED + re-spawn on stage changes (idempotent).
      else if (
        params.entityType === "contact" &&
        (params.event === KernelEvent.CONTACT_CREATED ||
         params.event === KernelEvent.BUYER_STATE_CHANGED ||
         params.event === KernelEvent.BUYER_FINANCIALLY_VERIFIED ||
         params.event === KernelEvent.BUYER_SEARCH_CONFIGURED)
      ) {
        // WAVE 155 (lane 155R6, G04): the sweep below writes journey_states and spawns concierges — it now leaves ONE receipt per
        // run. A REFUSED claim keeps today's behavior (idempotent spawns, no spend, no send): the sweep still runs, unreceipted.
        const { withActionLedger } = await import("@/lib/kernel/action-ledger")
        const runSweep = async (): Promise<void> => {
        // Resolve contact_type to route to the right concierge. CONTACT_CREATED doesn't
        // carry contact_type in metadata; read from the row directly.
        const { createServiceClient } = await import("@/lib/supabase/service")
        const svc = createServiceClient()
        // DUAL-INTENT LINK — BEFORE the fan-out, so the contact_type read below sees
        // 'both' when this contact genuinely sells AND buys. linkDualJourneys had no
        // caller: the spine never writes contact_type='both' (motivationToContactType
        // maps it to buyer), so the Listing Concierge never woke for a move-up buyer
        // and the portal's dependency banner read a stamp nothing wrote. Idempotent
        // (upsert on journey_states.user_id, 24h card dedupe), an honest no-op when
        // only one side has signal; its failure is logged, never thrown — a broken
        // link must not stop the concierge that was going to spawn anyway.
        await linkDualIntentBestEffort(params.entityId, svc)
        const { data: c } = await svc
          .from("contacts").select("contact_type").eq("id", params.entityId).maybeSingle()
        const ct = (c?.contact_type as string | null) ?? null
        if (ct === "buyer" || ct === "both") {
          const { spawnShoppingAgentForBuyer } = await import("@/lib/agents/shopping-agent")
          await spawnShoppingAgentForBuyer({ brokerageId: params.brokerageId, contactId: params.entityId })
        }
        if (ct === "seller" || ct === "both") {
          const { spawnListingConciergeForSeller } = await import("@/lib/agents/listing-concierge")
          await spawnListingConciergeForSeller({ brokerageId: params.brokerageId, contactId: params.entityId })
        }
        }
        await withActionLedger<void>({ brokerageId: params.brokerageId, action: "agent.concierge.spawn", actor: { type: "manager", managerKey: "data_steward" }, subject: { type: "contact", id: params.entityId }, riskClass: "LOW_RISK_WRITE", systemSource: "event_reactor", detail: { event: params.event } }, runSweep, { settle: () => ({ status: "executed", outcome: "concierge_sweep_ran" }), replay: (claim) => (claim.kind === "refused" ? runSweep() : undefined) }, { client: svc })
      }
      // Listing-side — re-spawn the seller-side concierge when listing stage changes (idempotent;
      // helper resolves the seller_contact_id from the listing).
      else if (
        params.entityType === "listing" &&
        (params.event === KernelEvent.LISTING_PUBLISHED || params.event === KernelEvent.LISTING_STAGE_CHANGED)
      ) {
        const { createServiceClient } = await import("@/lib/supabase/service")
        const svc = createServiceClient()
        const { data: l } = await svc
          .from("listings").select("seller_contact_id").eq("id", params.entityId).maybeSingle()
        if (l?.seller_contact_id) {
          // A seller listing appearing is the OTHER half of dual intent — the
          // seller who is also shopping. Same best-effort link as the contact side.
          await linkDualIntentBestEffort(l.seller_contact_id as string, svc)
          const { spawnListingConciergeForSeller } = await import("@/lib/agents/listing-concierge")
          await spawnListingConciergeForSeller({ brokerageId: params.brokerageId, contactId: l.seller_contact_id as string })
        }
      }
    } catch (err) {
      console.error("[event-reactor] managed-agent spawn failed:", err)
    }
  }

  // (D-bis) Wave 55 — buyer tour-completed AUTO-handoff (deliverable-gated). Reaching the
  // `tour_completed` journey stage emits TOUR_COMPLETED but spawned/produced nothing before;
  // propose a concrete next-steps follow-up to the buyer into the client_message gate.
  if (params.brokerageId && params.entityType === "contact" && params.event === KernelEvent.TOUR_COMPLETED) {
    try {
      const { produceTourFollowUp } = await import("@/lib/agents/buyer-welcome-producer") // wave 159 (159P): the tour follow-up merged onto the buyer-milestone engine there
      // WAVE 155 (155R17, G04): ONE receipt per run. The decision stays where it was — the follow-up is only PROPOSED into the
      // client_message approval gate (proposeClientMessage); a human releases it. Still fire-and-forget; a refused claim
      // keeps today's behavior (the producer runs, unreceipted).
      const { withActionLedger } = await import("@/lib/kernel/action-ledger")
      const tourBrokerageId = params.brokerageId
      let tourResult: { proposed: number } | null = null
      const runTour = async (): Promise<void> => { tourResult = await produceTourFollowUp(tourBrokerageId, params.entityId, svc) }
      void withActionLedger<void>({ brokerageId: tourBrokerageId, action: "agent.tour_followup.propose", actor: { type: "manager", managerKey: "shopping_agent" }, subject: { type: "contact", id: params.entityId }, riskClass: "LOW_RISK_WRITE", systemSource: "event_reactor", detail: { event: params.event } }, runTour, {
        settle: () => ((tourResult as { proposed: number } | null)?.proposed ? { status: "executed", outcome: "followup_proposed" } : { status: "skipped", outcome: "nothing_proposed" }),
        replay: (claim) => (claim.kind === "refused" ? runTour() : undefined),
      }, { client: svc }).catch(() => null)
    } catch { /* auto-producer is best-effort */ }
  }

  // (D-ter) Wave 57 — buyer offer-strategy AUTO-handoff (deliverable-gated). Reaching the
  // `offer_strategy` stage emits OFFER_STRATEGY_RECOMMENDED but reacted to nothing; propose
  // the offer game-plan to the buyer into the client_message gate before they write.
  if (params.brokerageId && params.entityType === "contact" && params.event === KernelEvent.OFFER_STRATEGY_RECOMMENDED) {
    try {
      const { produceOfferStrategyBrief } = await import("@/lib/agents/offer-strategy-producer")
      void produceOfferStrategyBrief(params.brokerageId, params.entityId, svc)
    } catch { /* auto-producer is best-effort */ }
  }

  // (D-quater) EVENT-FIRED JUST-IN-TIME EDUCATION — the spec's core thesis: deliver the stage-matched
  // lesson AT the milestone moment, not on the weekly poll. On any client-facing milestone event, fire the
  // education producer for the touched contact(s) (idempotent per contact+module; the weekly cron remains a
  // safety net). Reuses produceEducationForEvent → produceEducationDelivery; best-effort, never blocks.
  const EDUCATION_FIRING_EVENTS: KernelEvent[] = [
    KernelEvent.OFFER_ACCEPTED,
    KernelEvent.TRANSACTION_STAGE_CHANGED,
    KernelEvent.BUYER_STATE_CHANGED,
    KernelEvent.BUYER_FINANCIALLY_VERIFIED,
    KernelEvent.LISTING_PUBLISHED,
    KernelEvent.LISTING_STAGE_CHANGED,
    KernelEvent.LISTING_UNDER_CONTRACT,
  ]
  if (params.brokerageId && EDUCATION_FIRING_EVENTS.includes(params.event as KernelEvent)) {
    try {
      const { produceEducationForEvent } = await import("@/lib/agents/education-delivery-producer")
      void produceEducationForEvent({ brokerageId: params.brokerageId, entityType: params.entityType, entityId: params.entityId }, svc)
    } catch { /* just-in-time education is best-effort */ }
  }

  // (D-quinquies) CONTACT ENRICHMENT — the owner's ruling, event-driven.
  //
  //   "contact enrichment should happen as soon as a new contact comes in and
  //    also check if a life change or other change happens for the contact but
  //    not if they have an active listing or an active transaction; just before
  //    or after."
  //
  // TWO TRIGGERS, ONE SUPPRESSION.
  //
  // 1. AS SOON AS A NEW CONTACT COMES IN. There is no single code-level
  //    chokepoint for contact creation — nineteen distinct `contacts` INSERT
  //    sites exist across app/ and lib/ (enumerated in docs/wave3-enrichment.md),
  //    and hooking each one would leave the twentieth unhooked the day someone
  //    adds it. The kernel EVENT BUS is the closest thing to a chokepoint that
  //    actually exists: CONTACT_CREATED and CONTACT_CAPTURED are the two events
  //    the intake paths emit, every emitter reaches this reactor through
  //    emitKernelEvent / processKernelEvent, and a new door that emits either
  //    one is covered without being edited. The doors that emit NEITHER are
  //    picked up by the nightly net (app/api/cron/contact-enrichment), which is
  //    why that cron was revived rather than retired.
  //
  // 2. A LIFE CHANGE OR OTHER CHANGE. The re-check fires when a DEAL ENDS —
  //    which is precisely the owner's "or after". A transaction closing or a
  //    listing leaving its active stages is the moment suppression LIFTS, and it
  //    is also the moment the contact's circumstances have most likely changed
  //    (they just moved). Firing here means the re-check happens on a real
  //    signal instead of only on a 30-day timer; the timer stays in the cron as
  //    the net for contacts with no deal activity at all.
  //
  // BEST-EFFORT, ALWAYS. Both branches only ENQUEUE — one row and one event, no
  // vendor call — so contact creation is never blocked by, and can never fail
  // because of, enrichment. The queue writer applies the live-deal suppression
  // itself, and the drain re-applies it before spending, because a contact can
  // enter a deal between being queued and being processed.
  if (params.brokerageId && params.entityType === "contact") {
    const isCreate =
      params.event === KernelEvent.CONTACT_CREATED || params.event === KernelEvent.CONTACT_CAPTURED

    if (isCreate) {
      try {
        const { queueContactEnrichment } = await import("@/lib/enrichment/contact-enrichment-core")
        const triggerType = params.event === KernelEvent.CONTACT_CREATED ? "contact_created" : "contact_captured"
        const enqueue = () => queueContactEnrichment({
          contactId:   params.entityId,
          brokerageId: params.brokerageId as string,
          triggerType,
          supabase:    svc,
        })
        // WAVE 159 (lane 159T, R-06 round 3 — law 5): the SAME receipt the lead branch below leaves (WAVE 155, lane 155R6), on the
        // same path (withActionLedger), for the contact side: who/what initiated (the capture event and its source), why
        // (auto-enrichment of a new contact — owner rulings OC-20/OC-21), which policy permitted the spend it leads to
        // (resource_allocation: the enrichment rail's purchase gate), the tenant. ONE receipt per created contact: the idempotency
        // key is tenant + contact + action + "create", so a replayed CONTACT_CAPTURED (or a CONTACT_CREATED for the same person)
        // finds the receipt and enqueues nothing. A REFUSED claim keeps the lead branch's behavior: the enqueue still runs (its
        // writer gates spend itself), unreceipted, and the refusal is logged.
        const { withActionLedger } = await import("@/lib/kernel/action-ledger")
        const meta = (params.metadata ?? {}) as Record<string, unknown>
        await withActionLedger<Awaited<ReturnType<typeof queueContactEnrichment>>>({
          brokerageId: params.brokerageId, action: "enrichment.contact.enqueue",
          actor: { type: "manager", managerKey: "data_steward" }, subject: { type: "contact", id: params.entityId },
          cycle: "create", riskClass: "LOW_RISK_WRITE", systemSource: "event_reactor", policyKey: "resource_allocation",
          detail: { event: params.event, trigger_type: triggerType, source: typeof meta.source === "string" ? meta.source : null, why: "auto_enrich_new_contact", owner_rulings: ["OC-20", "OC-21"] },
        }, enqueue, {
          settle: (r) => r.queued ? { status: "executed", outcome: "queued" } : r.error ? { status: "failed", outcome: r.reason ?? "refused", error: r.error } : { status: "skipped", outcome: r.reason ?? "not_queued" },
          replay: (claim) => { if (claim.kind === "refused") { console.error("[event-reactor] contact enrichment receipt refused — enqueued unreceipted:", claim.error); void enqueue().catch(() => null) } return { queued: false } },
        }, { client: svc })
      } catch (err) {
        console.error("[event-reactor] contact enrichment enqueue failed:", err)
      }
    }
  }

  // (D-sexies) DEAL ENDED → re-check the contact for a life change.
  // Listed separately from the block above because the entity here is the
  // transaction or the listing, not the contact. Both sides of a dual deal are
  // covered: the emitter's explicit buyer/seller ids are preferred, and
  // resolveEventContacts — the same resolver the portal/sequence path uses,
  // which returns BOTH represented sides of a transaction — fills in for bare
  // emitters that forward only an entity id.
  // A deal that ended LOST may leave a backup ready on its listing: propose it to the listing agent (seller opt-in only).
  if (params.brokerageId && params.event === KernelEvent.TRANSACTION_STAGE_CHANGED && params.entityType === "transaction") {
    try {
      const { data: ended } = await svc.from("transactions").select("listing_id, stage, status").eq("id", params.entityId).eq("brokerage_id", params.brokerageId).maybeSingle()
      const t = ended as { listing_id: string | null; stage: string | null; status: string | null } | null
      if (t?.listing_id && (t.stage === "LOST" || t.status === "lost")) {
        const { proposeBackupPromotion } = await import("@/lib/kernel/calendar-deadline-watcher")
        await proposeBackupPromotion(svc as never, params.brokerageId, t.listing_id)
      }
    } catch (e) { console.error("[event-reactor] backup proposal failed:", e) }
  }

  const DEAL_END_EVENTS: string[] = [
    KernelEvent.TRANSACTION_CLOSED,
    KernelEvent.TRANSACTION_STAGE_CHANGED,
    KernelEvent.LISTING_STAGE_CHANGED,
  ]
  if (params.brokerageId && DEAL_END_EVENTS.includes(params.event)) {
    try {
      const { queueContactLifeChangeRecheck } = await import("@/lib/enrichment/contact-enrichment-core")
      let dealContacts = [
        params.contactId,
        params.buyerContactId,
        params.sellerContactId,
      ].filter((id): id is string => typeof id === "string" && id.length > 0)

      if (dealContacts.length === 0) {
        const r = await resolveEventContacts(svc, params.entityType, params.entityId)
        dealContacts = [r.contactId, r.buyerContactId, r.sellerContactId].filter(
          (id): id is string => typeof id === "string" && id.length > 0,
        )
      }

      for (const contactId of [...new Set(dealContacts)]) {
        // The helper is the one that decides whether the deal has actually
        // ENDED — TRANSACTION_STAGE_CHANGED and LISTING_STAGE_CHANGED fire on
        // every stage move, most of which are mid-deal. It re-uses the same
        // isContactInLiveDeal predicate rather than parsing the event metadata,
        // so "the deal ended" means exactly "no live deal remains", which is the
        // condition the ruling actually names.
        await queueContactLifeChangeRecheck({
          contactId,
          brokerageId: params.brokerageId,
          triggerType: "deal_ended",
          supabase:    svc,
        })
      }
    } catch (err) {
      console.error("[event-reactor] deal-ended life-change re-check enqueue failed:", err)
    }
  }

  // (D-septies) LEAD ENRICHMENT — Track A. The owner's wave-5 ruling:
  //
  //   "enrichment also needs to still happen with raw leads"
  //
  // The DRAIN has always handled both tracks (enrichment-orchestrator.ts line 2:
  // "Processes BOTH lead_id rows (Track A) and contact_id rows (Track B)") and
  // lead_enrichment_queue carries both lead_id and contact_id. What was missing
  // was door coverage: enumerated the way wave 3 enumerated contacts, there are
  // exactly THREE `leads` INSERT sites in app/ + lib/ and not one of them queued
  // anything (docs/wave5-lead-enrichment.md).
  //
  // THE CHOKEPOINT. Only one of those three is live —
  // lib/lead-pipeline/pipeline-processor.ts — and it already emits
  // RAW_RECORD_PROMOTED with the new lead's id in metadata. So the event bus is
  // the lead-side chokepoint for the same reason it is the contact-side one: a
  // future promotion path that emits the event is covered without being edited.
  // LEAD_CAPTURED is listened for alongside it because
  // lib/kernel/lead-acquisition-handlers.ts:handleLeadCaptured emits it, and that
  // handler's own hand-rolled queue INSERT (no freshness check, no idempotency,
  // no identifier gate, no suppression, no budget gate) now routes through the
  // guarded writer instead. The two other doors emit nothing and are hooked
  // directly, by name, in the guard.
  //
  // ENTITY SHAPE. RAW_RECORD_PROMOTED's entity is the RAW RECORD, not the lead —
  // entityType 'raw_scraped_lead', entityId the raw_scraped_leads id — so the
  // lead id is read from metadata.lead_id. Using entityId here would hand a
  // raw_scraped_leads.id to a leads-keyed query: a different id space, and
  // exactly the substitution the enrichment lane refuses to make anywhere else.
  //
  // PARKED PLATFORM LEADS. A platform-origin lead is born with brokerage_id NULL
  // and only gains a tenant when Engine 1 distributes it, which happens AFTER
  // this emit. queueLeadEnrichment reads the lead `.eq("brokerage_id", …)`, so
  // such a lead returns `not_found` and is not queued — correct: nobody should
  // buy a record for a lead no tenant owns yet. The cron net
  // (listLeadsNeedingEnrichment) collects it once distribution gives it a home.
  //
  // BEST-EFFORT, ALWAYS. The branch only ENQUEUES — a few reads and one row, no
  // vendor call — and it is wrapped, so lead creation can never fail because of
  // enrichment. The writer applies suppression, freshness-by-evidence, the
  // identifier gate, the backlog cap and the budget pre-flight itself; the drain
  // re-checks before spending.
  const LEAD_CREATE_EVENTS: string[] = [
    KernelEvent.RAW_RECORD_PROMOTED,
    KernelEvent.LEAD_CAPTURED,
  ]
  if (params.brokerageId && LEAD_CREATE_EVENTS.includes(params.event)) {
    try {
      const metaLeadId = (params.metadata as Record<string, unknown> | null | undefined)?.lead_id
      const leadId =
        params.event === KernelEvent.LEAD_CAPTURED && params.entityType === "lead"
          ? params.entityId
          : typeof metaLeadId === "string" && metaLeadId.length > 0
            ? metaLeadId
            : null

      if (leadId) {
        const { queueLeadEnrichment } = await import("@/lib/enrichment/lead-enrichment-core")
        const { withActionLedger } = await import("@/lib/kernel/action-ledger") // WAVE 155 (lane 155R6, G04): one receipt per enqueue
        const enqueue = () => queueLeadEnrichment({
          leadId,
          brokerageId: params.brokerageId,
          triggerType:
            params.event === KernelEvent.LEAD_CAPTURED ? "lead_captured" : "raw_record_promoted",
          supabase: svc,
        })
        // a REFUSED claim keeps today's behavior: the enqueue still runs (its writer gates spend itself), unreceipted
        await withActionLedger<Awaited<ReturnType<typeof queueLeadEnrichment>>>({ brokerageId: params.brokerageId, action: "enrichment.lead.enqueue", actor: { type: "manager", managerKey: "ai_isa" }, subject: { type: "lead", id: leadId }, riskClass: "LOW_RISK_WRITE", systemSource: "event_reactor", detail: { event: params.event } }, enqueue, { settle: (r) => r.queued ? { status: "executed", outcome: "queued" } : r.error ? { status: "failed", outcome: r.reason ?? "refused", error: r.error } : { status: "skipped", outcome: r.reason ?? "not_queued" }, replay: (claim) => { if (claim.kind === "refused") void enqueue().catch(() => null); return { queued: false } } }, { client: svc })
      }
    } catch (err) {
      console.error("[event-reactor] lead enrichment enqueue failed:", err)
    }

    // SPEED TO LEAD, IMMEDIATELY (owner ruling 16 — wave 145, lane 145Z; lane 145E Outside-lane 2 / Still open 1): a fresh
    // eligible lead goes to the ARBITER now, not on the next 2-minute sweep. The same sweep the cron runs
    // (lib/ai-isa/speed-to-lead.ts runSpeedToLead — eligibility, the arbiter's decision, the one lead door), which now CLAIMS
    // each first touch before it sends, so this run and the cron's can never both touch one person. Best-effort: lead
    // creation never fails because of it, and the cron remains the safety net.
    try {
      const { runSpeedToLead } = await import("@/lib/ai-isa/speed-to-lead")
      await runSpeedToLead(params.brokerageId, { now: new Date() })
    } catch (err) {
      console.error("[event-reactor] immediate speed-to-lead failed (the cron sweep will run it):", err)
    }
  }

  // (E) Contact-agent-assignment intro video — when contacts.agent_id is set
  // (the canonical assignment moment per the app rule: raw_leads → platform,
  // leads → AI ISA + brokerage, contacts → agents), fire a personalized D-ID
  // + cloned-voice intro. Trigger event m122 emits CONTACT_AGENT_ASSIGNED from
  // a Postgres trigger so every assignment path lands here uniformly.
  //
  // Gated on contacts.video_opt_out + agent_voice_profiles configured.
  // Idempotent via agent_intro_videos (m121). Never throws.
  if (
    params.brokerageId &&
    params.event === KernelEvent.CONTACT_AGENT_ASSIGNED
  ) {
    try {
      // entity_id is the contact_id (per the trigger). agent_id (agents.id)
      // comes either from metadata.agent_id or from the contact row.
      const { createServiceClient } = await import("@/lib/supabase/service")
      const svc = createServiceClient()
      const contactId = params.entityId
      const metaAgentId = (params.metadata as { agent_id?: string } | null | undefined)?.agent_id ?? null
      let agentRecordId: string | null = metaAgentId
      if (!agentRecordId) {
        const { data: c } = await svc
          .from("contacts").select("agent_id").eq("id", contactId).maybeSingle()
        agentRecordId = (c?.agent_id as string | null) ?? null
      }
      if (agentRecordId) {
        const { dispatchAssignmentIntroVideo } = await import("@/lib/video/intro-video-reactor")
        void dispatchAssignmentIntroVideo({
          brokerageId:  params.brokerageId,
          contactId,
          agentId:      agentRecordId,
          delivery:     "both",
        })
      }
    } catch (err) {
      console.error("[event-reactor] intro-video dispatch failed:", err)
    }
  }

  // (F) Just Listed auto-promo video — on LISTING_PUBLISHED, generate a
  // social-format "Just Listed" avatar video (D-ID + cloned voice) and
  // queue draft social_posts for FB / IG / LinkedIn via the downstream
  // listing-promo-social-publish cron. Idempotent via listing_promo_videos
  // (m124). Skips silently if the listing has no agent_id or its
  // brokerage_id mismatch.
  if (
    params.brokerageId &&
    params.event === KernelEvent.LISTING_PUBLISHED &&
    params.entityType === "listing"
  ) {
    try {
      const { createServiceClient } = await import("@/lib/supabase/service")
      const svc = createServiceClient()
      // listings.agent_id stores agents.id (per the live FK), but
      // listing_promo_videos.agent_id + ai_video_projects.agent_id +
      // agent_voice_profiles.agent_id all FK to users.id. Resolve via agents.user_id.
      const { data: l } = await svc
        .from("listings")
        .select("agent_id")
        .eq("id", params.entityId)
        .maybeSingle()
      const listingAgentRecordId = (l?.agent_id as string | null) ?? null
      let agentUserId: string | null = params.agentUserId ?? null
      if (!agentUserId && listingAgentRecordId) {
        const { resolveAgentRecordToUserId } = await import("@/lib/kernel/agent-identity-resolver")
        agentUserId = await resolveAgentRecordToUserId(listingAgentRecordId)
      }
      if (agentUserId) {
        const { dispatchListingPromoVideo } = await import("@/lib/video/listing-promo-reactor")
        void dispatchListingPromoVideo({
          brokerageId: params.brokerageId,
          listingId:   params.entityId,
          agentUserId,
          eventType:   "just_listed",
        })
        // Wave 36 — parallel direct-mail dispatch. The mail reactor
        // reads lifecycle_promo_policy.mail_enabled per-(scope, event)
        // and skips cleanly when the brokerage hasn't opted in.
        const { dispatchLifecycleMail } = await import("@/lib/direct-mail/listing-lifecycle-mail-reactor")
        void dispatchLifecycleMail({
          brokerageId: params.brokerageId,
          listingId:   params.entityId,
          agentUserId,
          eventType:   "just_listed",
        })
      }
      // Wave 49 — cross-manager AUTO-handoff (deliverable-gated): auto-produce the
      // listing's paid-ad campaign + creative. Zero agent effort; the ONLY human gate
      // is the finished creative in the ad_creative approval queue.
      try {
        const { produceListingAdCampaign } = await import("@/lib/ads/listing-ad-producer")
        void produceListingAdCampaign(params.brokerageId, params.entityId, "just_listed", svc)
      } catch { /* auto-producer is best-effort */ }
    } catch (err) {
      console.error("[event-reactor] listing-promo dispatch failed:", err)
    }
  }

  // (F2) MARKETING HANDOFF made visible on the bus — on COMING_SOON_SENT / LISTING_PUBLISHED, announce
  // the Listing Concierge → Campaign Orchestrator handoff so the team coordination is LEGIBLE in the
  // managers-talking feed on EVERY transition path (voice/UI via transitionLifecycle AND the governance
  // layer via fanOutKernelEvent both land here). The kernel-event fanout already enrolled the marketing
  // sequences; this is the visible handoff, not a re-production. Idempotent per (listing, stage), so the
  // double-emit some callers do (direct processKernelEvent + transitionLifecycle) still publishes once.
  if (
    params.brokerageId &&
    params.entityType === "listing" &&
    (params.event === KernelEvent.COMING_SOON_SENT || params.event === KernelEvent.LISTING_PUBLISHED)
  ) {
    try {
      const { createServiceClient } = await import("@/lib/supabase/service")
      const svc = createServiceClient()
      const { data: lst } = await svc
        .from("listings")
        .select("address, city, state")
        .eq("id", params.entityId)
        .maybeSingle()
      const propertyAddress = [(lst as any)?.address, (lst as any)?.city, (lst as any)?.state]
        .filter(Boolean).join(", ") || null
      const targetStage = params.event === KernelEvent.LISTING_PUBLISHED ? "MLS_ACTIVE" : "COMING_SOON_ACTIVE"
      const { announceListingMarketingHandoff } = await import("@/lib/intelligence/listing-marketing-handoff-runner")
      await announceListingMarketingHandoff(
        { brokerageId: params.brokerageId, listingId: params.entityId, targetStage, propertyAddress },
        svc,
      )
    } catch (err) {
      console.error("[event-reactor] marketing handoff announce failed:", err)
    }
  }

  // (G) Wave 27 — extended lifecycle promo dispatcher. Each event below
  // routes through the same listing-promo-reactor with a different
  // event_type. The policy resolver inside the reactor gates auto-spawn
  // per (agent → team → brokerage → platform default), so this block is
  // safe to fan out: opted-out events return status='skipped' without
  // staging any render or spending render dollars.
  // NOTE: LISTING_PRICE_REDUCED is deliberately NOT auto-handled here. Advertising a
  // price drop is sensitive — many agents don't want it broadcast automatically — and
  // per the Lifecycle Event Contract §3 money-spending marketing must be AGENT-INITIATED,
  // not auto-fired by the system reactor. Price-reduction marketing is launched manually
  // via launchPriceReductionCampaign() (deliverable-gated in the ad_creative queue).
  if (
    params.brokerageId &&
    params.entityType === "listing" &&
    (
      params.event === KernelEvent.LISTING_STAGE_CHANGED ||
      params.event === KernelEvent.LISTING_UNDER_CONTRACT
    )
  ) {
    try {
      const { createServiceClient } = await import("@/lib/supabase/service")
      const svc = createServiceClient()
      const { data: l } = await svc
        .from("listings")
        .select("agent_id")
        .eq("id", params.entityId)
        .maybeSingle()
      const listingAgentRecordId = (l?.agent_id as string | null) ?? null
      let agentUserId: string | null = params.agentUserId ?? null
      if (!agentUserId && listingAgentRecordId) {
        const { resolveAgentRecordToUserId } = await import("@/lib/kernel/agent-identity-resolver")
        agentUserId = await resolveAgentRecordToUserId(listingAgentRecordId)
      }
      // THE STAGE KEY (2026-09-07). This block read `metadata.new_stage` from wave 27
      // on; no emitter ever wrote that key. executeListingTransition
      // (app/actions/listing-lifecycle-core.ts) writes `from_stage` / `to_stage`,
      // in the UPPERCASE ListingStage vocabulary (lib/listing-lifecycle/
      // lifecycle-definitions.ts), and it is the only LISTING_STAGE_CHANGED
      // emitter carrying a stage at all. So every STAGE_CHANGED landed here with
      // newStage=null and the coming-soon / under-contract / just-sold promo,
      // mail, ad and testimonial dispatch below fired ONLY on the separate
      // LISTING_UNDER_CONTRACT event. Reader moved onto the writer's key and
      // vocabulary (§6); the comparisons below are lower-cased once here.
      const meta = params.metadata as { to_stage?: string; from_stage?: string } | null | undefined
      const newStage = meta?.to_stage ? String(meta.to_stage).toLowerCase() : null
      // Saved-home nudges to the buyers who SAVED this listing — the kinds no bus
      // signal carries (back_on_market is published by executeListingTransition as
      // listing_back_on_market; price_drop by (G2) below). Not marketing spend: a
      // 1:1 gated reel / portal note per follower, so it needs no agent policy
      // gate and no agentUserId — commissionVideo resolves the presenter later.
      {
        let savedHomeKind: import("@/lib/ai-isa/saved-home-nudge").SavedHomeNudgeKind | null = null
        if (params.event === KernelEvent.LISTING_UNDER_CONTRACT || newStage === "under_contract") savedHomeKind = "under_contract"
        else if (newStage === "coming_soon") savedHomeKind = "coming_soon"
        if (savedHomeKind) {
          const { nudgeSaversOfListing } = await import("@/lib/kernel/manager-signals")
          void nudgeSaversOfListing({ brokerageId: params.brokerageId, supabase: svc }, { listingId: params.entityId, nudgeKind: savedHomeKind })
            .catch((e) => console.error("[event-reactor] saved-home nudges failed:", e))
        }
      }
      if (agentUserId) {
        // Map kernel event → lifecycle event_type. STAGE_CHANGED inspects
        // metadata.to_stage (lower-cased above) to pick the right promo variant.
        let eventType: import("@/lib/video/listing-promo-reactor").ListingPromoEventType | null = null
        if (params.event === KernelEvent.LISTING_UNDER_CONTRACT) {
          eventType = "under_contract"
        } else if (params.event === KernelEvent.LISTING_STAGE_CHANGED) {
          if (newStage === "coming_soon")    eventType = "coming_soon"
          else if (newStage === "under_contract") eventType = "under_contract"
          else if (newStage === "sold" || newStage === "closed") eventType = "just_sold"
          // 'active' is covered by LISTING_PUBLISHED above; don't double-fire.
        }
        if (eventType) {
          // OWNER RULING (2026-09-08): "no video nudges for under contract." The
          // under_contract promo VIDEO is never auto-dispatched from here; the
          // variant stays in listing-promo-reactor for an agent-initiated launch.
          // Direct mail below is unchanged (policy-gated, not video).
          if (eventType !== "under_contract") {
            const { dispatchListingPromoVideo } = await import("@/lib/video/listing-promo-reactor")
            void dispatchListingPromoVideo({
              brokerageId: params.brokerageId,
              listingId:   params.entityId,
              agentUserId,
              eventType,
            })
          }
          // Wave 36 — parallel direct-mail dispatch (policy-gated).
          const { dispatchLifecycleMail } = await import("@/lib/direct-mail/listing-lifecycle-mail-reactor")
          void dispatchLifecycleMail({
            brokerageId: params.brokerageId,
            listingId:   params.entityId,
            agentUserId,
            eventType,
          })
          // Wave 49 — cross-manager AUTO-handoff on close: auto-produce the just-sold
          // ad creative (deliverable-gated in the ad_creative queue).
          if (eventType === "just_sold" && params.brokerageId) {
            try {
              const { produceListingAdCampaign } = await import("@/lib/ads/listing-ad-producer")
              void produceListingAdCampaign(params.brokerageId, params.entityId, "just_sold", svc)
            } catch { /* auto-producer is best-effort */ }
            // Wave 50 — deal-closed AUTO-handoff: propose a review/testimonial request to
            // the buyer + seller into the client_message gate (consent-enforced on send).
            try {
              const { produceClosingTestimonials } = await import("@/lib/agents/closing-testimonial-producer")
              void produceClosingTestimonials(params.brokerageId, params.entityId, svc)
            } catch { /* auto-producer is best-effort */ }
          }
        }
      }
    } catch (err) {
      console.error("[event-reactor] lifecycle promo dispatch failed:", err)
    }
  }

  // (G2) 2026-09-07 — a price DROP still reaches the buyers who saved the home.
  // This is the one exception to the NOTE above and it is not the thing the
  // note forbids: no broadcast, no spend — a 1:1 gated avatar reel per saved
  // follower (nudgeSaversOfListing → routeSavedHomeNudge → saved_home_reel_handoff).
  // LISTING_PRICE_REDUCED had no emitter until this wave; updateListing
  // (app/actions/listings.ts) now emits it beside the price-change ledger row.
  // The agent-initiated campaign path (app/actions/price-reduction-campaign.ts
  // → bus signal price_reduced) nudges the same savers; the bus dedupes per
  // open (contact, type), so a buyer is never nudged twice for one drop.
  if (
    params.brokerageId &&
    params.entityType === "listing" &&
    params.event === KernelEvent.LISTING_PRICE_REDUCED
  ) {
    try {
      const { createServiceClient } = await import("@/lib/supabase/service")
      const { nudgeSaversOfListing } = await import("@/lib/kernel/manager-signals")
      void nudgeSaversOfListing({ brokerageId: params.brokerageId, supabase: createServiceClient() }, { listingId: params.entityId, nudgeKind: "price_drop" })
        .catch((e) => console.error("[event-reactor] saved-home price-drop nudges failed:", e))
    } catch (err) {
      console.error("[event-reactor] saved-home price-drop dispatch failed:", err)
    }
  }

  // (H) Wave 27 — open-house announcement on schedule. Reminder is fired
  // separately by app/api/cron/open-house-reminder on a T-24h window.
  if (
    params.brokerageId &&
    params.event === KernelEvent.OPEN_HOUSE_SCHEDULED &&
    params.entityType === "open_house"
  ) {
    try {
      const { createServiceClient } = await import("@/lib/supabase/service")
      const svc = createServiceClient()
      // open_house_events row → listing_id + start_time + event_date for context
      const { data: oh } = await svc
        .from("open_house_events")
        .select("listing_id, event_date, start_time, agent_id")
        .eq("id", params.entityId)
        .maybeSingle()
      const ohRow = oh as { listing_id: string | null; event_date: string | null; start_time: string | null; agent_id: string | null } | null
      if (ohRow?.listing_id) {
        // 2026-09-07 — tell the buyers who saved this home there is an open house
        // (saved_home_message → campaign_orchestrator, gated portal note).
        try {
          const { nudgeSaversOfListing } = await import("@/lib/kernel/manager-signals")
          void nudgeSaversOfListing({ brokerageId: params.brokerageId, supabase: svc }, { listingId: ohRow.listing_id, nudgeKind: "open_house" })
            .catch((e) => console.error("[event-reactor] saved-home open-house nudges failed:", e))
        } catch { /* best-effort */ }
        // Resolve users.id from open_house_events.agent_id (FK to agents.id
        // per live schema, same pattern as listings.agent_id).
        let agentUserId: string | null = null
        if (ohRow.agent_id) {
          const { resolveAgentRecordToUserId } = await import("@/lib/kernel/agent-identity-resolver")
          agentUserId = await resolveAgentRecordToUserId(ohRow.agent_id)
        }
        if (agentUserId) {
          const { dispatchListingPromoVideo } = await import("@/lib/video/listing-promo-reactor")
          const eventDateLine = [ohRow.event_date, ohRow.start_time].filter(Boolean).join(" ")
          void dispatchListingPromoVideo({
            brokerageId:  params.brokerageId,
            listingId:    ohRow.listing_id,
            agentUserId,
            eventType:    "open_house_announce",
            eventContext: eventDateLine ? { event_date: eventDateLine } : undefined,
          })
          // Wave 36 — parallel direct-mail dispatch for open-house
          // announce. (Open-house reminder direct mail fires from the
          // existing open-house-reminder cron once we add a mail
          // branch there in a follow-up commit.)
          const { dispatchLifecycleMail } = await import("@/lib/direct-mail/listing-lifecycle-mail-reactor")
          void dispatchLifecycleMail({
            brokerageId: params.brokerageId,
            listingId:   ohRow.listing_id,
            agentUserId,
            eventType:   "open_house_announce",
          })
        }
      }
    } catch (err) {
      console.error("[event-reactor] open-house announce dispatch failed:", err)
    }
  }

  // (D-octies) CROSS-MANAGER SIGNALS — kernel-event census round 3 (2026-09-09, lane EF).
  //
  // scripts/kernel-event-census-z1.ts classified these FIFTEEN KernelEvent members
  // "emitted only": a real emitter fires them (verified against each call site below),
  // and lifecycle_events records them, but nothing downstream ever reacted — the
  // insight was generated and then discarded. Per CLAUDE.md §1.2 (no duplicate exists,
  // the capability is wanted → BUILD) and the owner's ruling ("this OS runs autonomous
  // loops; every capability should run autonomously... rather than waiting for a
  // button"), each now publishes a manager_signals row (lib/kernel/manager-signals.ts,
  // the inter-manager bus) addressed to the manager whose domain should act on it. A
  // signal is NOT an outbound send and NOT spend — publishManagerSignal only inserts a
  // row the addressed manager's own loop later reads (consumeManagerSignals) and acts
  // on through its OWN gated deliverable path; nothing here dispatches anything.
  // Idempotent per (toManager, signalType, entityId) — publishManagerSignal dedupes any
  // still-open signal, so a re-emitted/retried event never doubles the inbox.
  //
  // Every block is best-effort and independently caught — a signal-publish failure must
  // never turn an event emission into a thrown error for whatever produced it.
  if (params.brokerageId) {
    // 1/2 — deal-health scan (app/api/cron/deal-health-scan/route.ts). Fires per scored
    // transaction; only signal when the score is not healthy, so a clean scan doesn't
    // spam Deal Coordinator's inbox every 6 hours. CADENCE, not an edge trigger — fires on
    // every scan of this transaction while unhealthy (see D-undecies #1 deal_health_changed,
    // the TIER-TRANSITION edge sibling, for the full three-way relationship with
    // DEAL_AT_RISK_DETECTED below).
    if (params.event === KernelEvent.DEAL_HEALTH_SCORE_UPDATED) {
      const riskLevel = (params.metadata as { risk_level?: string } | undefined)?.risk_level
      if (riskLevel && riskLevel !== "healthy") {
        try {
          await publishManagerSignal({
            brokerageId: params.brokerageId,
            fromManager: "data_steward",
            toManager:   "deal_coordinator",
            signalType:  "deal_health_score_updated",
            message:     `Transaction health score updated — risk level "${riskLevel}".`,
            entityType:  params.entityType,
            entityId:    params.entityId,
            payload:     params.metadata ?? {},
          }, svc)
        } catch { /* best-effort */ }
      }
    }
    if (params.event === KernelEvent.DEAL_AT_RISK_DETECTED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "data_steward",
          toManager:   "deal_coordinator",
          signalType:  "deal_at_risk_detected",
          message:     "A transaction crossed into at-risk/critical health.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // 3/4 — listing-health scan (lib/listing-health/health-scorer.ts). Same shape as the
    // deal-health pair above, addressed to Listing Concierge instead.
    if (params.event === KernelEvent.LISTING_HEALTH_SCORE_UPDATED) {
      const riskLevel = (params.metadata as { risk_level?: string } | undefined)?.risk_level
      if (riskLevel && riskLevel !== "healthy") {
        try {
          await publishManagerSignal({
            brokerageId: params.brokerageId,
            fromManager: "data_steward",
            toManager:   "listing_concierge",
            signalType:  "listing_health_score_updated",
            message:     `Listing health score updated — risk level "${riskLevel}".`,
            entityType:  params.entityType,
            entityId:    params.entityId,
            payload:     params.metadata ?? {},
          }, svc)
        } catch { /* best-effort */ }
      }
    }
    if (params.event === KernelEvent.LISTING_AT_RISK_DETECTED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "data_steward",
          toManager:   "listing_concierge",
          signalType:  "listing_at_risk_detected",
          message:     "A listing crossed into at-risk/critical health.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // 5 — SLA breach (lib/lead-governance/stale-lead-processor.ts). AI ISA owns lead
    // qualification/nurture and is the manager positioned to re-work a breached lead.
    if (params.event === KernelEvent.LEAD_SLA_BREACHED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "data_steward",
          toManager:   "ai_isa",
          signalType:  "lead_sla_breached",
          message:     "A lead SLA target was missed.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          contactId:   params.contactId ?? null,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // 6 — buyer fatigue (lib/fatigue/fatigue-calculator.ts). Shopping Agent owns the
    // buyer journey and should throttle/vary outreach before the buyer disengages.
    if (params.event === KernelEvent.BUYER_FATIGUE_DETECTED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "data_steward",
          toManager:   "shopping_agent",
          signalType:  "buyer_fatigue_detected",
          message:     "A buyer's engagement signals show fatigue.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          contactId:   params.contactId ?? null,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // 7/8 — video performance thresholds (app/api/video/engagement/route.ts). Wave 50
    // owner ruling ("video snippet should be asset manager from"): every video/asset-lane
    // moment is published FROM Asset Manager, the asset owner. FIXED (wave 51,
    // validSignalRoute forbids from===to — lib/kernel/manager-signals.ts:58 — so the old
    // asset_manager -> asset_manager self-address never actually published a row;
    // publishManagerSignal refused it silently and the catch swallowed the refusal): TO
    // Campaign Orchestrator, the manager that acts next on a distribution decision
    // (propose more reach for a high performer, pull back promotion for a low one).
    if (params.event === KernelEvent.VIDEO_HIGH_PERFORMER_DETECTED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "asset_manager",
          toManager:   "campaign_orchestrator",
          signalType:  "video_high_performer_detected",
          message:     "A video cleared the high-performer thresholds — consider repurposing it.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }
    if (params.event === KernelEvent.VIDEO_LOW_PERFORMER_DETECTED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "asset_manager",
          toManager:   "campaign_orchestrator",
          signalType:  "video_low_performer_detected",
          message:     "A video fell below the low-performer thresholds — consider retiring or re-cutting it.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // 9 — campaign ROI (lib/campaigns/roi-calculator.ts). Finance Manager tracks P&L and
    // hands the read to Campaign Orchestrator, who owns the campaign that earns/spends it.
    if (params.event === KernelEvent.CAMPAIGN_ROI_UPDATED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "finance_manager",
          toManager:   "campaign_orchestrator",
          signalType:  "campaign_roi_updated",
          message:     "A campaign's ROI figures were recalculated.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // 10 — subscription cancelled (app/actions/billing.ts). Finance Manager owns the
    // brokerage's books and subscription state — the billing action happens IN Finance's
    // own domain, so it is the FROM (wave 50: never a default data_steward stamp when a
    // domain-owning manager's own action caused the moment). FIXED (wave 51, from===to is
    // an invalid route — see lib/kernel/manager-signals.ts:58 validSignalRoute; the prior
    // self-address never published, silently refused): TO Data Steward, who stewards the
    // brokerage's own identity/status record and should see the tenant record change.
    if (params.event === KernelEvent.SUBSCRIPTION_CANCELLED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "finance_manager",
          toManager:   "data_steward",
          signalType:  "subscription_cancelled",
          message:     "This account's subscription was cancelled.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
      // WAVE 154 (lane 154A3, coverage-ledger gap row 2): the cancellation now STOPS outgoing work — Finance Manager re-reads the
      // entitlement (mayUseAndAfford) and, when authority is lost, pauses the tenant's active outreach enrollments; ledgered.
      try {
        const { reactToSubscriptionAuthority } = await import("@/lib/kernel/authority-reactions")
        const r = await reactToSubscriptionAuthority(svc, { event: params.event, brokerageId: params.brokerageId, entityType: params.entityType, entityId: params.entityId, metadata: params.metadata ?? null })
        if (!r.recorded || r.truncated) console.warn(`[event-reactor] subscription authority (${params.event}) for ${params.brokerageId}: ${r.decision}, paused ${r.paused}${r.truncated ? " (more queued — the egress billing gate holds the rest)" : ""}${r.recorded ? "" : ` — not recorded (${r.claim})`}`)
      } catch (err) {
        console.error(`[event-reactor] subscription authority recheck failed for ${params.brokerageId} (the egress billing gate still refuses sends):`, err)
      }
      // WAVE 157 (lane 157E, D13): the payer asked to cancel → every team / agent it paid for is offered its OWN plan (nothing is
      // charged; the seat stays until the paid-through date). A billing HANDOFF (a solo tenant adopted by a brokerage) has no
      // dependents to offer, so it is skipped. Idempotent per cycle; the daily billing sweep re-issues anything missed here.
      if ((params.metadata as Record<string, unknown> | undefined)?.reason !== "brokerage_handoff") {
        try {
          const { issueSponsorConversionOffers } = await import("@/lib/kernel/sponsor-conversion")
          const r = await issueSponsorConversionOffers(svc, { payerBrokerageId: params.brokerageId, trigger: "cancel_requested", actorUserId: ((params.metadata as Record<string, unknown> | undefined)?.cancelled_by as string | undefined) ?? null })
          if (!r.ok && r.code !== "payer_reinstated") console.warn(`[event-reactor] sponsor conversion offers for ${params.brokerageId} not issued: ${r.code} ${r.error ?? ""}`)
        } catch (err) {
          console.error(`[event-reactor] sponsor conversion offers failed for ${params.brokerageId} (the daily billing sweep retries):`, err)
        }
      }
    }

    // 10b — subscription authority CHANGED (wave 154, lane 154A3; coverage-ledger gap row 1). These five were emitted by the
    // Stripe write-through / lifecycle sweep (lib/billing/stripe-subscription-ops.ts emitSubscriptionTransition, the trial sweep)
    // and the superadmin tier change (app/actions/superadmin/brokerage-management.ts) with NO consumer: a tenant that went
    // past_due → expired / paused kept its outreach queue running until each step hit the egress billing gate. Finance Manager
    // re-reads the entitlement (never the event's own `to`); lost → pause active enrollments; current again → resume exactly
    // the ones a lapse paused. Lawful history is kept (no row deleted); the decision is on agent_action_ledger.
    if (params.event === KernelEvent.SUBSCRIPTION_STATUS_CHANGED || params.event === KernelEvent.SUBSCRIPTION_TRIAL_EXPIRED || params.event === KernelEvent.SUBSCRIPTION_DOWNGRADED || params.event === KernelEvent.SUBSCRIPTION_TRIAL_CONVERTED || params.event === KernelEvent.SUBSCRIPTION_UPGRADED) {
      try {
        const { reactToSubscriptionAuthority } = await import("@/lib/kernel/authority-reactions")
        const r = await reactToSubscriptionAuthority(svc, { event: params.event, brokerageId: params.brokerageId, entityType: params.entityType, entityId: params.entityId, metadata: params.metadata ?? null })
        if (!r.recorded || r.truncated) console.warn(`[event-reactor] subscription authority (${params.event}) for ${params.brokerageId}: ${r.decision}, paused ${r.paused}, resumed ${r.resumed}${r.recorded ? "" : ` — not recorded (${r.claim})`}`)
      } catch (err) {
        console.error(`[event-reactor] subscription authority recheck failed for ${params.brokerageId} (the egress billing gate still refuses sends):`, err)
      }
      // WAVE 157 (lane 157E, W157-33): a payer whose plan is live again closes its open conversion offers ONCE (nothing was charged;
      // no seat left, so no membership is re-added). It acts only when the payer's own row reads live — never on the event's word.
      try {
        const { reconcileSponsorReinstatement } = await import("@/lib/kernel/sponsor-conversion")
        const r = await reconcileSponsorReinstatement(svc, { payerBrokerageId: params.brokerageId })
        if (!r.ok) console.warn(`[event-reactor] sponsor reinstatement reconcile for ${params.brokerageId}: ${r.error}`)
      } catch (err) {
        console.error(`[event-reactor] sponsor reinstatement reconcile failed for ${params.brokerageId} (the daily billing sweep retries):`, err)
      }
    }

    // 10c — a seat changed (wave 154, lane 154A3; coverage-ledger gap row 3; directive A7.1 "Organization and membership").
    // USER_ROLE_CHANGED / USER_TEAM_ASSIGNED (lib/kernel/users.ts assignRole / assignUserToTeam) now fan out. The reaction
    // re-resolves the seat (users row + resolveViewerHierarchy); a seat that no longer sits in the tenant has its scheduled
    // social posts held for re-approval and the enrollments it started paused. Ledgered either way.
    if (params.event === KernelEvent.USER_ROLE_CHANGED || params.event === KernelEvent.USER_TEAM_ASSIGNED) {
      try {
        const { reactToMembershipChange } = await import("@/lib/kernel/authority-reactions")
        const r = await reactToMembershipChange(svc, { event: params.event, brokerageId: params.brokerageId, entityType: params.entityType, entityId: params.entityId, metadata: params.metadata ?? null })
        if (r.decision !== "live" || !r.recorded) console.warn(`[event-reactor] seat recheck (${params.event}) for user ${params.entityId}: ${r.decision} — held ${r.postsHeld} post(s), paused ${r.enrollmentsPaused} enrollment(s)${r.recorded ? "" : ` — not recorded (${r.claim})`}`)
      } catch (err) {
        console.error(`[event-reactor] seat recheck failed for user ${params.entityId}:`, err)
      }
    }

    // 11 — social post publish failure (app/api/cron/publish-social-posts/route.ts).
    // TOMBSTONE (m618) — was campaign_orchestrator (schedule owner) -> marketing_agent
    // (retired "brand/promotion channel" seat). Survivor campaign_orchestrator now owns
    // BOTH ends, so a same-manager route is invalid (validSignalRoute requires from !==
    // to); cron_manager (the scheduled-send infra that detected the failure — same shape
    // as CRON_FAILED and PODCAST_EPISODE_FAILED's infra-manager -> content-owner pattern)
    // reports it to campaign_orchestrator, who owns the channel and must retry or flag it.
    if (params.event === KernelEvent.SOCIAL_POST_FAILED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "cron_manager",
          toManager:   "campaign_orchestrator",
          signalType:  "social_post_failed",
          message:     "A scheduled social post failed to publish.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // 12 — agent license verification failure (lib/onboarding/license-verifier.ts).
    // Recruiting Manager owns onboarding; Compliance Officer owns regulatory governance
    // and is who can actually clear a license exception.
    if (params.event === KernelEvent.AGENT_LICENSE_FAILED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "recruiting_manager",
          toManager:   "compliance_officer",
          signalType:  "agent_license_failed",
          message:     "An agent's license verification failed and needs manual review.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // 13 — appointment no-show (lib/kernel/appointment-noshow-autopilot.ts). That module
    // already proposes a gated warm re-book message to the CONTACT; this additionally
    // tells AI ISA (lead re-engagement) at the manager level so the no-show shows up in
    // its queue even if the per-contact deliverable is never approved.
    if (params.event === KernelEvent.APPOINTMENT_NO_SHOW) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "data_steward",
          toManager:   "ai_isa",
          signalType:  "appointment_no_show",
          message:     "A scheduled appointment was a no-show.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          contactId:   params.contactId ?? null,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // 14 — listing stage transition refused (lib/listing-lifecycle/lifecycle-logger.ts).
    // Listing Concierge owns the seller side and the state machine that refused the move —
    // a listing-domain moment (wave 50), not a data-quality/ledger one, so it is the FROM.
    // FIXED (wave 51, from===to is invalid — manager-signals.ts:58 validSignalRoute; the
    // prior self-address never published): TO Compliance Officer, whose gates are the
    // usual reason a stage transition gets refused (missing disclosure/consent/approval).
    if (params.event === KernelEvent.LISTING_STAGE_TRANSITION_FAILED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "listing_concierge",
          toManager:   "compliance_officer",
          signalType:  "listing_stage_transition_failed",
          message:     "A listing stage transition was refused by the state machine.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // 15 — sequence auto-paused on an inbound reply (lib/communication-spine/ingest-message-service.ts).
    // Campaign Orchestrator owns the sequence that paused; AI ISA owns the live
    // conversation the reply just started and should pick it up.
    if (params.event === KernelEvent.SEQUENCE_PAUSED_ON_REPLY) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "campaign_orchestrator",
          toManager:   "ai_isa",
          signalType:  "sequence_paused_on_reply",
          message:     "A nurture sequence paused because the contact replied.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          contactId:   params.contactId ?? null,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }
  }

  // (154H) FOLLOW-ONS ANSWER TO REAL EVENTS (wave 154, lane 154H — directive H5 / H8 / H9.5; owner R8). A reply and an opt-out
  // RESHAPE the queued work for that person in that tenant: lib/ai-isa/followup-arbiter.ts supersedeFollowOnsForPerson consumes a
  // follow-on that waited for the reply (the live conversation owns the next step; the agent is told when the plan says so) and
  // cancels every stale scheduled item — next-action follow-ons and campaign-bundle pieces alike (orchestrator_tasks, counted,
  // status-guarded). Before this branch: ISA_REPLY_RECEIVED only published a feed signal, and CONTACT_CHANNEL_OPT_OUT /
  // CONTACT_DNC_SET had NO consumer at all (lib/ai-isa/opt-out-writer.ts says so) — a queued bundle piece waited for its send gate
  // to refuse. A single-channel opt-out carries no channel on the event, so the branch re-reads which channels are still LAWFUL
  // and cancels only the follow-ons riding one that is not. Best-effort: the executors re-read the same evidence before any send.
  const FOLLOW_ON_EVENTS: string[] = [KernelEvent.ISA_REPLY_RECEIVED, KernelEvent.CONTACT_CHANNEL_OPT_OUT, KernelEvent.CONTACT_DNC_SET]
  if (params.brokerageId && params.entityId && (params.entityType === "contact" || params.entityType === "lead") && FOLLOW_ON_EVENTS.includes(params.event)) {
    try {
      const fa = await import("@/lib/ai-isa/followup-arbiter")
      const subject = { type: params.entityType as "contact" | "lead", id: params.entityId }
      const now = new Date()
      if (params.event === KernelEvent.ISA_REPLY_RECEIVED) {
        await fa.supersedeFollowOnsForPerson(svc, { brokerageId: params.brokerageId, subject, reason: "recipient_replied", now, eventRef: `${params.event}:${params.entityId}` })
      } else if (params.event === KernelEvent.CONTACT_DNC_SET) {
        await fa.supersedeFollowOnsForPerson(svc, { brokerageId: params.brokerageId, subject, reason: "opt_out_all", now, eventRef: `${params.event}:${params.entityId}` })
      } else if (subject.type === "contact" && Array.isArray((params.metadata as { channels?: unknown } | null | undefined)?.channels) && ((params.metadata as { channels: unknown[] }).channels).length > 0) {
        // (154H2) the opt-out writer names the channels it suppressed on the event (lib/ai-isa/opt-out-writer.ts emit metadata) —
        // cancel exactly those; the lawfulness re-read below stays the fallback for an emitter that names none.
        for (const ch of new Set(((params.metadata as { channels: unknown[] }).channels).map(String))) {
          await fa.supersedeFollowOnsForPerson(svc, { brokerageId: params.brokerageId, subject, reason: "opt_out_channel", channel: ch, now, eventRef: `${params.event}:${params.entityId}` })
        }
      } else if (subject.type === "contact") {
        const lawful = await fa.lawfulChannelsForContact(svc, { brokerageId: params.brokerageId, contactId: subject.id })
        if (lawful.ok) {
          for (const ch of ["email", "sms", "phone", "direct_mail", "in_app"] as const) {
            if (!lawful.lawful.has(ch)) await fa.supersedeFollowOnsForPerson(svc, { brokerageId: params.brokerageId, subject, reason: "opt_out_channel", channel: ch, now, eventRef: `${params.event}:${params.entityId}` })
          }
        }
      }
    } catch (e) {
      console.error(`[event-reactor] follow-on reconcile on ${params.event} failed — the executors' own re-read still holds:`, e instanceof Error ? e.message : e)
    }
  }

  // (154H2) A PAUSED CAMPAIGN PAUSES ITS PERSONAL SENDS (wave 154, lane 154H2 — lane 154A3 coverage row: MARKETING_CAMPAIGN_PAUSED
  // was emitted with no consumer). The pause is the tenant's transitionCampaignStatus → transitionLifecycle (entity
  // 'marketing_campaign_machine'); a resume is the same door to 'live' (MARKETING_CAMPAIGN_LAUNCHED — a first launch has nothing held,
  // so it moves nothing). lib/ai-isa/followup-arbiter.ts holdCampaignSends holds / releases ONLY the queued bundle pieces and
  // follow-ons carrying that campaign id, tenant-pinned, status-guarded, ledgered. Best-effort: each executor re-reads before it sends.
  const CAMPAIGN_HOLD_EVENTS: string[] = [KernelEvent.MARKETING_CAMPAIGN_PAUSED, KernelEvent.MARKETING_CAMPAIGN_LAUNCHED]
  if (params.brokerageId && params.entityId && (params.entityType === "marketing_campaign" || params.entityType === "marketing_campaign_machine") && CAMPAIGN_HOLD_EVENTS.includes(params.event)) {
    try {
      const { holdCampaignSends } = await import("@/lib/ai-isa/followup-arbiter")
      const held = await holdCampaignSends(svc, { brokerageId: params.brokerageId, campaignId: params.entityId, action: params.event === KernelEvent.MARKETING_CAMPAIGN_PAUSED ? "pause" : "resume", now: new Date(), eventRef: `${params.event}:${params.entityId}:${new Date().toISOString().slice(0, 16)}` })
      if (held.errors.length) console.error(`[event-reactor] campaign send hold on ${params.event}:`, held.errors.slice(0, 3).join("; "))
    } catch (e) {
      console.error(`[event-reactor] campaign send hold on ${params.event} failed — each executor's own re-read still holds:`, e instanceof Error ? e.message : e)
    }
  }

  // (D-novies) DISCLOSURE COMPLIANCE — AUTONOMOUS, on a transaction document
  // arriving. Owner ruling: this OS runs autonomous loops; every capability
  // should run on a manager signal / cron / kernel event rather than waiting
  // for someone to open the transaction and press "Check Disclosures". Both
  // KernelEvent.DOCUMENT_RECEIVED (app/actions/documents.ts::uploadDocument,
  // the live client_documents upload+classify path) and
  // KernelEvent.DOCUMENT_UPLOADED carry a transactionId when the document
  // belongs to a deal; only that case runs the check — an untenanted or
  // transaction-less upload (e.g. a vendor job document) has nothing for a
  // disclosure checklist to grade.
  //
  // Runs the SAME implementation the manual action calls (§6) —
  // lib/compliance/disclosure-check-runner.ts — so there is exactly one
  // disclosure-check verdict, never two. Best-effort: a failed autonomous run
  // must never break the upload that triggered it.
  const DOCUMENT_UPLOAD_EVENTS: string[] = [KernelEvent.DOCUMENT_RECEIVED, KernelEvent.DOCUMENT_UPLOADED]
  if (params.brokerageId && DOCUMENT_UPLOAD_EVENTS.includes(params.event)) {
    try {
      const meta = (params.metadata as Record<string, unknown> | null | undefined) ?? {}
      const transactionId =
        params.transactionId ||
        (typeof meta.transaction_id === "string" && meta.transaction_id.length > 0 ? meta.transaction_id : null)

      if (transactionId) {
        const { data: txn } = await svc
          .from("transactions")
          .select("property_state")
          .eq("id", transactionId)
          .eq("brokerage_id", params.brokerageId)
          .maybeSingle()

        // No property_state on file — refuse rather than guess a jurisdiction
        // (§4 fail closed: "nobody checked" must never render as "checked and
        // fine", and a disclosure list for the wrong state is worse than none).
        if (txn?.property_state) {
          // WAVE 155 (lane 155R21, G04 — the 155R17 pattern): this reaction SPENDS on a model and WRITES compliance_checklists and
          // a manager signal with no decision or evidence of its own. The DECISION is the existing autonomy gate
          // (lib/managers/autonomy-gate.ts autonomyDecision) over its two halts — the platform's god switch and platform staff's
          // per-tenant pause — asked BEFORE the check; a held tenant gets no check and one 'skipped' receipt. ONE receipt per run
          // (actor the compliance_officer manager, tenant the emitted event's, subject the transaction). No key: a second document
          // on the same deal is a new reason to re-grade. A refused claim keeps today's behavior (the check still runs).
          const { withActionLedger } = await import("@/lib/kernel/action-ledger")
          const { autonomyDecision, loadTenantAutonomyHalt } = await import("@/lib/managers/autonomy-gate")
          const { loadPlatformHalt } = await import("@/lib/platform/platform-controls")
          const discBrokerageId = params.brokerageId
          const discState = txn.property_state
          const discDecision = autonomyDecision({ managerKey: "compliance_officer", effective: null, platformHalt: await loadPlatformHalt(svc as never), tenantHalt: await loadTenantAutonomyHalt(discBrokerageId, svc as never) })
          let discRun: { success: boolean; error?: string; incomplete?: boolean } | null = null
          const runDisclosure = async (): Promise<void> => {
          if (!discDecision.allow) return
          const { runDisclosureComplianceCheck } = await import("@/lib/compliance/disclosure-check-runner")
          const check = await runDisclosureComplianceCheck(svc, {
            transactionId,
            brokerageId: params.brokerageId,
            userId: params.agentUserId ?? null,
            state: discState,
          })
          discRun = { success: check.success, error: check.success ? undefined : check.error, incomplete: check.success && ((check.missingDisclosures?.length ?? 0) > 0 || (check.complianceScore ?? 100) < 100) }

          if (!check.success) {
            console.error(`[event-reactor] autonomous disclosure check failed for transaction ${transactionId}: ${check.error}`)
          } else if ((check.missingDisclosures?.length ?? 0) > 0 || (check.complianceScore ?? 100) < 100) {
            // Incomplete — signal deal_coordinator (owns the deal file/tasks)
            // rather than silently leaving the checklist for someone to find.
            // Never marks anything "ready" here; that verdict belongs to the
            // deal's own readiness gates, which read compliance_checklists.
            const { publishManagerSignal } = await import("@/lib/kernel/manager-signals")
            await publishManagerSignal(
              {
                brokerageId: params.brokerageId,
                fromManager: "compliance_officer",
                toManager: "deal_coordinator",
                signalType: "disclosure_check_incomplete",
                message:
                  `Disclosure compliance is at ${check.complianceScore ?? 0}% on this deal` +
                  (check.missingDisclosures?.length ? ` — missing: ${check.missingDisclosures.join(", ")}` : ""),
                entityType: "transaction",
                entityId: transactionId,
                payload: {
                  complianceScore: check.complianceScore ?? null,
                  missingDisclosures: check.missingDisclosures ?? [],
                  issues: check.issues ?? [],
                },
              },
              svc,
            )
          }
          }
          const discSubject = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(transactionId) ? { type: "transaction", id: transactionId } : { type: "transaction", ref: transactionId }
          await withActionLedger<void>({ brokerageId: discBrokerageId, action: "compliance.disclosure_check.run", actor: { type: "manager", managerKey: "compliance_officer" }, subject: discSubject, riskClass: "LOW_RISK_WRITE", systemSource: "event_reactor", detail: { event: params.event, state: discState, autonomy: discDecision.allow ? "allow" : "held" } }, runDisclosure, {
            settle: () => {
              const r = discRun as { success: boolean; error?: string; incomplete?: boolean } | null
              if (!discDecision.allow) return { status: "skipped", outcome: "autonomy_held", error: discDecision.reason }
              if (r?.success) return { status: "executed", outcome: r.incomplete ? "disclosures_incomplete" : "disclosures_complete" }
              return { status: "failed", outcome: "disclosure_check_failed", error: r?.error ?? "no check result" }
            },
            replay: (claim) => (claim.kind === "refused" ? runDisclosure() : undefined),
          }, { client: svc as never })
        }
      }
    } catch (err) {
      console.error("[event-reactor] autonomous disclosure check dispatch failed:", err)
    }
  }

  // (D-decies) CROSS-MANAGER SIGNALS — kernel-event census round 4 (2026-09-09, wave 47).
  //
  // scripts/kernel-event-census-z1.ts classified these TWENTY MORE KernelEvent members
  // "emitted only" after wave 46's fifteen (D-octies): a real emitter fires them and
  // lifecycle_events records them, but nothing downstream ever reacted. Same ruling as
  // D-octies (CLAUDE.md §1.2 + the owner's "every capability should run autonomously"):
  // each publishes a manager_signals row addressed to the manager whose domain should act
  // on it. EIGHT of the twenty are HANDLED — a real consumer proposes a gated deliverable
  // (a client message, a task-due reminder, a social post, an earnings notification)
  // through the SAME existing gated primitives D-octies and the rest of this file use
  // (proposeClientMessage / transaction task / notifications insert) — never an outbound
  // send, never spend. The rest are feed_only: visibility for the owning manager, same as
  // most of D-octies. Every block is best-effort and independently caught — a signal-
  // publish failure must never turn an event emission into a thrown error for whatever
  // produced it. Idempotent per (toManager, signalType, entityId) via publishManagerSignal's
  // own dedupe.
  if (params.brokerageId) {
    // 16 — AI ISA scheduled an appointment through the GENERAL booking path
    // (lib/ai-isa/appointment-scheduler.ts — self-serve/chat/link booking; distinct from
    // the dial-batch CALL outcome, which already fires isa_call_appointment above). Routed
    // by contact side so the right concierge preps the follow-up: seller contacts to
    // Listing Concierge, everyone else (buyer contacts; a lead defaults buyer-side until it
    // converts, since a lead has no contact_type to read) to Shopping Agent. HANDLED —
    // both consumers propose the same gated prep-follow-up message.
    if (params.event === KernelEvent.ISA_APPOINTMENT_SCHEDULED) {
      try {
        let toManager: "shopping_agent" | "listing_concierge" = "shopping_agent"
        if (params.entityType === "contact" && params.entityId) {
          const { data: c } = await svc
            .from("contacts").select("contact_type")
            .eq("id", params.entityId).eq("brokerage_id", params.brokerageId).maybeSingle()
          if ((c as { contact_type?: string } | null)?.contact_type === "seller") toManager = "listing_concierge"
        }
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "ai_isa",
          toManager,
          signalType:  "isa_appointment_scheduled",
          message:     "AI ISA scheduled an appointment.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          contactId:   params.entityType === "contact" ? params.entityId : (params.contactId ?? null),
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // 17 — a client portal message has gone past the reply SLA (app/api/cron/
    // message-needs-response). HANDLED — AI ISA notifies the assigned agent directly
    // (metadata.agent_id is an AGENTS id, resolved to the user in the handler) so the
    // overdue reply surfaces beyond the portal's own unread badge.
    if (params.event === KernelEvent.MESSAGE_NEEDS_RESPONSE) {
      try {
        const meta = (params.metadata as { agent_id?: string | null; sla_hours?: number } | null | undefined) ?? {}
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "data_steward",
          toManager:   "ai_isa",
          signalType:  "message_needs_response",
          message:     `A client portal message has gone unanswered past the ${meta.sla_hours ?? "SLA"}h target.`,
          entityType:  params.entityType,
          entityId:    params.entityId,
          contactId:   params.contactId ?? null,
          payload:     { agent_id: meta.agent_id ?? null },
        }, svc)
      } catch { /* best-effort */ }
    }

    // 18 — an agent finished onboarding + certification (lib/onboarding/
    // certification-engine.ts completeOnboarding). HANDLED — Recruiting Manager (owns
    // onboarding) hands it to Campaign Orchestrator (content/social owner), which
    // proposes a GATED welcome/congrats social post — the positive-milestone mirror of
    // the certification_issued handoff wave 46 already built.
    if (params.event === KernelEvent.ONBOARDING_COMPLETED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "recruiting_manager",
          toManager:   "campaign_orchestrator",
          signalType:  "onboarding_completed",
          message:     "An agent completed onboarding and certification.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // 19 — a scanned business card was APPROVED (app/actions/business-card/
    // business-card-actions.ts). Wave 48 (owner ruling 2026-09-10, verbatim): "the
    // kernel events scanned business card shouldn't be assumed contact ... sphere of
    // influence/other agent/potential contact ... card reader or agents notes can
    // determine." Wave 47's original body here ALWAYS routed to Sphere assuming a
    // contacts row existed — exactly the assumption this ruling forbids. Now routed
    // by metadata.card_subject_type (lib/contacts/card-classifier.ts classifyCardSubject,
    // folded with the action's own existing-user/contact/vendor match + review-surface
    // picker), one signal_type per class, each addressed to the manager that owns that
    // relationship shape:
    //   sphere / contact  → Sphere of Influence  (warm first-touch intro — unchanged)
    //   potential_contact → AI ISA               (gated first-touch, no outbound send)
    //   agent             → Recruiting Manager    (a recruiting prospect, never a CRM contact)
    //   vendor            → Asset Manager         (a bench candidate — most vendor families a
    //                                              card names, photographer/videographer/
    //                                              drone_pilot/3d_tour foremost, ARE Asset
    //                                              Manager's own content-creation supply chain)
    //   unknown           → Sphere of Influence, FEED-ONLY (ask the agent to classify — never
    //                                              silently treated as any of the above)
    if (params.event === KernelEvent.BUSINESS_CARD_APPROVED) {
      try {
        const meta = (params.metadata ?? {}) as { card_subject_type?: string | null }
        // Pre-wave-48 emitters (if any survive in a queued/replayed event) carried no
        // classification at all — NOT the same as a card the wave-48 action classified
        // 'unknown'; treat that absence as the legacy always-a-contact shape so an old
        // event still reaches Sphere, never a wrong new manager.
        const subjectType = meta.card_subject_type ?? "contact"
        // subject_user_type (owner ruling 2026-09-10: "should be a userid user
        // type") rides through untouched below — business-card-actions.ts
        // resolved it from the REAL matched users.user_type row, not a reader
        // guess, and payload:params.metadata forwards it to the receiving
        // manager (e.g. recruiting_manager sees the actual seat type, not just
        // that a card LOOKED like an agent's).
        const ROUTE: Record<string, { toManager: ManagerKey; signalType: string; message: string }> = {
          sphere: {
            toManager: "sphere_of_influence", signalType: "business_card_approved",
            message: "A scanned business card was classified SPHERE OF INFLUENCE — a warm first-touch intro, not a CRM contact.",
          },
          contact: {
            toManager: "sphere_of_influence", signalType: "business_card_approved",
            message: "A scanned business card was approved into a contact.",
          },
          potential_contact: {
            toManager: "ai_isa", signalType: "business_card_potential_contact_candidate",
            message: "A scanned business card was classified a POTENTIAL contact — propose a gated first-touch (no outbound send).",
          },
          agent: {
            toManager: "recruiting_manager", signalType: "business_card_recruit_candidate",
            message: "A scanned business card was classified AGENT (a fellow real-estate agent) — a recruiting prospect, never a CRM contact.",
          },
          vendor: {
            toManager: "asset_manager", signalType: "business_card_vendor_candidate",
            message: "A scanned business card was classified VENDOR — a bench candidate for the content-creation vendors (photographer/videographer/drone/3D-tour) Asset Manager sources.",
          },
          unknown: {
            toManager: "sphere_of_influence", signalType: "business_card_classification_needed",
            message: "A scanned business card could not be classified from the reader or the agent's notes — classify it on the card review surface.",
          },
        }
        const picked = ROUTE[subjectType] ?? ROUTE.unknown
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "data_steward",
          toManager:   picked.toManager,
          signalType:  picked.signalType,
          message:     picked.message,
          entityType:  params.entityType,
          entityId:    params.entityId,
          contactId:   params.entityType === "contact" ? params.entityId : (params.contactId ?? null),
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // 20 — a task is due within 24h (app/api/cron/task-due). HANDLED — Deal Coordinator
    // reminds the assigned agent directly (metadata.assigned_to_agent_id is an AGENTS id,
    // resolved to the user in the handler) rather than leaving it to be found on a board.
    if (params.event === KernelEvent.TASK_DUE) {
      try {
        const meta = (params.metadata as { assigned_to_agent_id?: string | null; title?: string | null } | null | undefined) ?? {}
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "data_steward",
          toManager:   "deal_coordinator",
          signalType:  "task_due",
          message:     `"${meta.title ?? "A task"}" is due within 24 hours.`,
          entityType:  params.entityType,
          entityId:    params.entityId,
          contactId:   params.contactId ?? null,
          payload:     { assigned_to_agent_id: meta.assigned_to_agent_id ?? null, title: meta.title ?? null },
        }, svc)
      } catch { /* best-effort */ }
    }

    // 21 — a commission was recorded (lib/kernel/financial.ts createCommissionRecord —
    // canonical table agent_commissions). HANDLED — flags the earnings ledger to the
    // producing agent (resolved through agent_commissions.agent_id in the handler) so the
    // new commission is visible beyond the financials page. Money moment (wave 50) —
    // Finance Manager's own books recorded it, so it is the FROM, not a data_steward
    // stamp. FIXED (wave 51, from===to is invalid — manager-signals.ts:58
    // validSignalRoute; the prior self-address never published): TO Deal Coordinator, who
    // owns the transaction the commission closes out (SIGNAL_HANDLERS key moved to
    // "deal_coordinator:commission_paid" to match).
    if (params.event === KernelEvent.COMMISSION_PAID) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "finance_manager",
          toManager:   "deal_coordinator",
          signalType:  "commission_paid",
          message:     "A commission was recorded.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
      // WAVE 154 (lane 154A3, coverage-ledger gap row 5): Finance Manager reads the payment BACK (commissionPayoutStanding —
      // status 'paid' with paid_at) and the reaction is ledgered; it used to publish the signal with no decision and no evidence.
      try {
        const { reactToCommissionDecision } = await import("@/lib/kernel/authority-reactions")
        const r = await reactToCommissionDecision(svc, { event: params.event, brokerageId: params.brokerageId, entityType: params.entityType, entityId: params.entityId, metadata: params.metadata ?? null })
        if (r.decision !== "paid_verified" && r.decision !== "not_applicable") console.warn(`[event-reactor] commission_paid ${params.entityId}: ${r.decision} — ${r.detail}`)
      } catch (err) {
        console.error(`[event-reactor] commission_paid readback failed for ${params.entityId}:`, err)
      }
    }

    // 21b — commission DISPUTED / APPROVED (wave 154, lane 154A3; coverage-ledger gap row 4). lib/kernel/financial.ts emitted
    // both as audit echoes only, so nothing reacted to a dispute. They fan out now; Finance Manager decides on the payout
    // standing: a dispute holds the payout (the payout writers already refuse it), opens ONE deal task and escalates a payout
    // already in flight; an approval records releasable-or-held and closes the dispute task. Ledgered.
    if (params.event === KernelEvent.COMMISSION_DISPUTED || params.event === KernelEvent.COMMISSION_APPROVED) {
      try {
        const { reactToCommissionDecision } = await import("@/lib/kernel/authority-reactions")
        const r = await reactToCommissionDecision(svc, { event: params.event, brokerageId: params.brokerageId, entityType: params.entityType, entityId: params.entityId, metadata: params.metadata ?? null })
        if (r.decision === "escalated" || r.decision === "unreadable" || !r.recorded) console.warn(`[event-reactor] ${params.event} ${params.entityId}: ${r.decision} — ${r.detail}`)
      } catch (err) {
        console.error(`[event-reactor] ${params.event} reaction failed for ${params.entityId}:`, err)
      }
    }

    // 21c — CDA approved (wave 154, lane 154A3; coverage-ledger gap row 6). app/actions/cda-portal.ts approves through
    // transitionLifecycle → this reactor, which had no branch. The approval now RECHECKS closing readiness through the one
    // loader (loadClosingReadiness); an unready list or a stale closing review opens ONE deal task before the broker signs.
    if (params.event === KernelEvent.CDA_APPROVED) {
      try {
        const { reactToCdaApproved } = await import("@/lib/kernel/authority-reactions")
        const r = await reactToCdaApproved(svc, { event: params.event, brokerageId: params.brokerageId, entityType: params.entityType, entityId: params.entityId, metadata: params.metadata ?? null })
        if (r.decision !== "ready") console.warn(`[event-reactor] cda_approved ${params.entityId}: closing readiness ${r.decision} (${r.blocking} blocking)${r.taskOpened ? " — task opened" : ""}`)
      } catch (err) {
        console.error(`[event-reactor] cda_approved readiness recheck failed for ${params.entityId}:`, err)
      }
    }

    // 21d — listing agreement signed (wave 155, lane 155B2; wave 154 gap row 12). app/actions/seller-listing/execution-engine.ts
    // emits KernelEvent.LISTING_AGREEMENT_SIGNED (twice: transitionLifecycle + a direct processKernelEvent); the go-live
    // checklist, the photography procurement and the agent card lived only on the dotted "listing.signed" orchestrator path,
    // which nothing emits. ONE survivor (lib/orchestrator/internal.ts reactToListingAgreementSigned), once per listing.
    if (params.event === KernelEvent.LISTING_AGREEMENT_SIGNED && (params.entityType === "listing_stage_machine" || params.entityType === "listing")) {
      try {
        const { reactToListingAgreementSigned } = await import("@/lib/orchestrator/internal")
        const meta = (params.metadata ?? {}) as { planned_mls_live_date?: string | null }
        const r = await reactToListingAgreementSigned(svc, { brokerageId: params.brokerageId, listingId: params.entityId, plannedMlsLiveDate: meta.planned_mls_live_date ?? null })
        if (r.decision === "unreadable") console.warn(`[event-reactor] listing_agreement_signed ${params.entityId}: ${r.detail}`)
      } catch (err) {
        console.error(`[event-reactor] listing_agreement_signed follow-up failed for ${params.entityId}:`, err)
      }
    }

    // 22 — a review landed (lib/reputation/review-landed.ts). HANDLED — Sphere of
    // Influence proposes a gated thank-you to the reviewer when the rating is positive
    // (or unrated); a lower rating is left feed-visible for a human to follow up
    // personally rather than an automated thank-you.
    if (params.event === KernelEvent.REVIEW_RECEIVED) {
      try {
        const meta = (params.metadata as { platform?: string | null; rating?: number | null } | null | undefined) ?? {}
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "data_steward",
          toManager:   "sphere_of_influence",
          signalType:  "review_received",
          message:     `A ${meta.platform ?? ""} review landed${typeof meta.rating === "number" ? ` (${meta.rating}★)` : ""}.`.replace("  ", " "),
          entityType:  params.entityType,
          entityId:    params.entityId,
          contactId:   params.contactId ?? null,
          payload:     { platform: meta.platform ?? null, rating: meta.rating ?? null },
        }, svc)
      } catch { /* best-effort */ }
    }

    // 23 — a known website visitor was identified (app/api/track/identify). HANDLED —
    // Campaign Orchestrator ensures they're enrolled in the passive newsletter channel
    // (the same idempotent, unsubscribe/opt-out-honoring enrollment newsletter_touch_handoff
    // uses) — a known visitor returning to the site is a nurture signal, not a page view
    // to discard.
    if (params.event === KernelEvent.WEBSITE_VISITOR_IDENTIFIED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "data_steward",
          toManager:   "campaign_orchestrator",
          signalType:  "website_visitor_identified",
          message:     "A known website visitor was identified.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // ── feed_only from here — visibility for the owning manager, same shape as most of
    // D-octies. No automated consumer by design (see each `what` in signal-registry.ts).

    // 24 — a transaction task was completed (app/actions/tasks.ts completeTask). A deal-
    // domain action, not a sweep (wave 50) — Deal Coordinator's own task board is the FROM.
    if (params.event === KernelEvent.TASK_COMPLETED) {
      try {
        const meta = (params.metadata as { title?: string | null } | null | undefined) ?? {}
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "deal_coordinator",
          toManager:   "finance_manager",
          signalType:  "task_completed",
          message:     `"${meta.title ?? "A task"}" was completed.`,
          entityType:  params.entityType,
          entityId:    params.entityId,
          contactId:   params.contactId ?? null,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // 25/26 — a listing was archived / restored from the archive (app/actions/listings.ts).
    // Listing-domain actions (wave 50), not a data sweep — Listing Concierge is the FROM.
    if (params.event === KernelEvent.LISTING_ARCHIVED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "listing_concierge",
          toManager:   "data_steward",
          signalType:  "listing_archived",
          message:     "A listing was archived.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }
    if (params.event === KernelEvent.LISTING_UNARCHIVED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "listing_concierge",
          toManager:   "data_steward",
          signalType:  "listing_unarchived",
          message:     "A listing was restored from the archive.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 27 — a lead was scored (lib/kernel/lead-acquisition-handlers.ts). The ISA
    // qualification loop already runs synchronously right after this fires
    // (handleISAQualificationStarted) — this signal is purely visibility so AI ISA's own
    // feed shows the score that drove its next move, not a duplicate action.
    if (params.event === KernelEvent.LEAD_SCORED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "data_steward",
          toManager:   "ai_isa",
          signalType:  "lead_scored",
          message:     "A lead was scored.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 28 — a contact was (re-)scored (lib/contact-pipeline/contact-capture.ts).
    if (params.event === KernelEvent.CONTACT_SCORED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "data_steward",
          toManager:   "sphere_of_influence",
          signalType:  "contact_scored",
          message:     "A contact's relationship score was recomputed.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 29 — auto-assignment failed for a lead (lib/lead-assignment/assignment-engine.ts —
    // the sole assignment path per its own header, so this covers every caller).
    if (params.event === KernelEvent.LEAD_ASSIGNMENT_FAILED) {
      try {
        const meta = (params.metadata as { reason?: string | null } | null | undefined) ?? {}
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "data_steward",
          toManager:   "ai_isa",
          signalType:  "lead_assignment_failed",
          message:     `A lead could not be auto-assigned${meta.reason ? ` (${meta.reason})` : ""}.`,
          entityType:  params.entityType,
          entityId:    params.entityId,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // 30 — a bulk lead import finished (app/actions/lead-import/import-actions.ts).
    if (params.event === KernelEvent.LEAD_IMPORT_COMPLETED) {
      try {
        const meta = (params.metadata as { created?: number; merged?: number; failed?: number } | null | undefined) ?? {}
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "data_steward",
          toManager:   "ai_isa",
          signalType:  "lead_import_completed",
          message:     `A lead import finished — ${meta.created ?? 0} created, ${meta.merged ?? 0} merged, ${meta.failed ?? 0} failed.`,
          entityType:  params.entityType,
          entityId:    params.entityId,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // 31 — two contact records were merged (lib/contact-pipeline/contact-capture.ts).
    if (params.event === KernelEvent.CONTACT_DEDUP_MERGED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "data_steward",
          toManager:   "sphere_of_influence",
          signalType:  "contact_dedup_merged",
          message:     "A duplicate contact was merged into the surviving record.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 32 — a newsletter campaign send completed (app/api/cron/publish-newsletters).
    // TOMBSTONE (m618) — was campaign_orchestrator -> marketing_agent (retired). Survivor
    // campaign_orchestrator owns both ends now, so this follows the same shape as the other
    // "infra observed a content-lane outcome" signals: cron_manager (the publish-newsletters
    // cron that performed the send — the same infra→owner shape as SOCIAL_POST_FAILED) reports
    // completion to campaign_orchestrator (the content owner). Not data_steward: wave-50 ruling,
    // the FROM manager owns the moment and data_steward is reserved for data-quality moments.
    if (params.event === KernelEvent.NEWSLETTER_SENT) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "cron_manager",
          toManager:   "campaign_orchestrator",
          signalType:  "newsletter_sent",
          message:     "A newsletter campaign finished sending.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 33 — a brokerage subscribed (app/actions/auth/signup-brokerage.ts). A money moment
    // (wave 50) landing in Finance Manager's own books — Finance Manager is the FROM.
    if (params.event === KernelEvent.SUBSCRIPTION_CREATED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "finance_manager",
          toManager:   "data_steward",
          signalType:  "subscription_created",
          message:     "A new brokerage subscription was created.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // 34 — an AI negotiation strategy finished drafting for an offer
    // (lib/negotiation/strategy-writer.ts). Named negotiation_strategy_drafted (not the
    // event's own "ready" spelling) so the feed-render kind stays "update" — the strategy
    // is a customer-mirror artifact for the portal, not a manager hand-off (the portal
    // already carries the live "ready" moment via KERNEL_EVENT_TO_PORTAL).
    if (params.event === KernelEvent.NEGOTIATION_STRATEGY_READY) {
      try {
        const meta = (params.metadata as { side?: string | null; recommended_action?: string | null } | null | undefined) ?? {}
        // A deal-domain artifact (wave 50) — Deal Coordinator's own negotiation drafted it.
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "deal_coordinator",
          toManager:   "compliance_officer",
          signalType:  "negotiation_strategy_drafted",
          message:     `An AI negotiation strategy is ready to review${meta.side ? ` (${meta.side} side)` : ""}.`,
          entityType:  params.entityType,
          entityId:    params.entityId,
          contactId:   params.contactId ?? null,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // 35 — a scheduled cron job failed (lib/kernel/cron-logging.ts logCronComplete). That
    // module stamps brokerageId as the literal string "system" for a platform-wide cron
    // with no single tenant (`logEntry.brokerage_id || "system"`) — manager_signals is
    // tenant-anchored (brokerage_id NOT NULL, a real FK), so "system" is skipped rather
    // than attempted and silently swallowed by the catch below.
    if (params.event === KernelEvent.CRON_FAILED && params.brokerageId !== "system") {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "cron_manager",
          toManager:   "data_steward",
          signalType:  "cron_failed",
          message:     "A scheduled job failed.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }
  }

  // (D-undecies) CROSS-MANAGER SIGNALS — kernel-event census round 5 (2026-09-10, wave 48,
  // lane EF). scripts/kernel-event-census-z1.ts classified these TWENTY-FIVE KernelEvent
  // members "emitted only" after wave 47's twenty (D-decies) — a real emitter fires each
  // (verified against its call site below), lifecycle_events records it, but nothing
  // downstream ever reacted. Same ruling as D-octies/D-decies (CLAUDE.md §1.2 + the owner's
  // "every capability should run autonomously"): each publishes a manager_signals row
  // addressed to the manager whose domain should act on it. NINE are HANDLED — a real
  // SIGNAL_HANDLERS consumer proposes a gated deliverable (a client portal message, a
  // transaction task, a compliance-ledger/notification record) through the SAME existing
  // gated primitives the rest of this file uses — never an outbound send, never spend. The
  // rest are feed_only, same shape as most of D-octies/D-decies. Every block is best-effort
  // and independently caught; publishManagerSignal's own (toManager, signalType, entityId)
  // dedupe makes a retried/re-emitted event never double an inbox.
  //
  // Four events census flagged as emitted-only are DELIBERATELY NOT wired here because the
  // capability already exists under a different name (CLAUDE.md §1.3 — functionality already
  // lives elsewhere, no new signal minted to avoid a second spelling): OFFER_AI_EXTRACTED
  // (lib/offers/offer-extractor.ts) already publishes offers_compare_handoff synchronously
  // right after this same emit — a reader here would double that inbox. OFFER_COMPARISON_
  // GENERATED (lib/offers/offer-analyzer.ts) is the RESULT of that same offers_compare_handoff
  // handler running runOfferNetSheets, which already proposes the gated seller comparison — a
  // reader here would propose it twice. HOME_VALUE_CONTACT_CREATED (#13 below) is the one
  // exception that reuses rather than skips: it is the SAME "homeowner requested a value"
  // moment as the public lead-magnet's home_value_seller_intent (lib/intelligence/
  // inbound-seller-intent-runner.ts), just reached through the authenticated portal tool
  // instead of the anonymous form — so it publishes the EXISTING signal type onto the
  // EXISTING listing_concierge:home_value_seller_intent handler rather than mint a twin.
  // LEAD_CONVERTED_TO_CONTACT is the FOURTH such exception, added wave 49 (owner ruling
  // 2026-09-10: the lead→contact welcome comes from listing_concierge or shopping_agent by
  // CONTACT TYPE, with portal credentials + welcome video + a situational message — never a
  // generic one). What stood here as case "3" — a generic, always-sphere_of_influence,
  // hardcoded "Hi ${firstName} — welcome!" proposeClientMessage call — is DELETED. TOMBSTONE:
  // survivor is lib/contact-promotion/conversion-welcome.ts:342 `deliverConversionWelcome`,
  // which already runs the CORRECT sequence (portal grant → avatar-video commission →
  // situational, generatePersonaCopy-authored send, owned by listing_concierge for a seller /
  // shopping_agent for a buyer / both for `both`, per lib/kernel/client-welcome.ts
  // `resolveWelcomeManagers`) and is called SYNCHRONOUSLY, in-process, by the ONLY code path
  // that ever dispatches this KernelEvent — lib/kernel/lead-acquisition-handlers.ts's
  // `handleLeadAssigned`, at line 680-698, moments before it calls `processKernelEvent` for
  // this very event at line 598-603. So the deleted case ran the WRONG welcome a few
  // milliseconds AFTER the RIGHT one had already gone out for the same contact — a second,
  // generic, sphere-routed message the ruling forbids, on every single conversion. Verified
  // there is no other emitter that reaches this reader without also reaching the survivor:
  // `grep -rn "event:\s*KernelEvent\.LEAD_CONVERTED_TO_CONTACT" -- '*.ts'` has exactly the one
  // call site named above. (lib/kernel/crm.ts's manual lead-desk `convertLeadToContact` writes
  // `lifecycle_events` directly and never calls `processKernelEvent` for this event, so it was
  // never reachable here either way — wave 49 wired it onto the SAME survivor separately; see
  // the tombstone at lib/kernel/crm.ts's welcome call.)
  if (params.brokerageId) {
    // 1 — deal-health TIER TRANSITION (lib/deal-health/health-scorer.ts:967, `if
    // (tierChanged)`). CADENCE RESOLUTION (CLAUDE.md §6 — flagged overlap with
    // DEAL_HEALTH_SCORE_UPDATED, already read by D-octies #1): these are two MOMENTS, not
    // two spellings. SCORE_UPDATED fires every scan (gated to "not healthy" before it
    // signals); DEAL_AT_RISK_DETECTED (also D-octies) fires every scan while AT the bad
    // state; DEAL_HEALTH_CHANGED fires ONLY on the tier actually flipping, in EITHER
    // direction — the only one of the three that reports a RECOVERY. Feed-only: Deal
    // Coordinator already runs the deal-save huddle / stand-down directly off this same
    // tierChanged branch (lib/kernel/deal-save-huddle.ts) — this signal is the visibility
    // trail of the tier-flip moment itself, not a second trigger for that huddle.
    if (params.event === KernelEvent.DEAL_HEALTH_CHANGED) {
      try {
        const meta = (params.metadata as { previous_risk_level?: string; new_risk_level?: string } | null | undefined) ?? {}
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "data_steward",
          toManager:   "deal_coordinator",
          signalType:  "deal_health_changed",
          message:     `A transaction's health tier changed${meta.previous_risk_level && meta.new_risk_level ? ` (${meta.previous_risk_level} → ${meta.new_risk_level})` : ""}.`,
          entityType:  params.entityType,
          entityId:    params.entityId,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // ── HANDLED — a real SIGNAL_HANDLERS consumer proposes a gated deliverable ──

    // 2 — TCPA consent captured on a lead-first track (lib/kernel/lead-acquisition-
    // handlers.ts:319, handleConsentReceived). HANDLED — Compliance Officer records the
    // consent capture as a low-priority audit notification (the contact-side sibling,
    // contact_consent_events, already has its own writer; this is the lead-side moment).
    if (params.event === KernelEvent.CONSENT_RECEIVED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "ai_isa",
          toManager:   "compliance_officer",
          signalType:  "consent_received",
          message:     "TCPA consent was captured on a lead.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // 3 — REMOVED (wave 49). TOMBSTONE: see the LEAD_CONVERTED_TO_CONTACT exception
    // paragraph above this `if (params.brokerageId)` block — survivor is
    // lib/contact-promotion/conversion-welcome.ts:342 `deliverConversionWelcome`.

    // 4 — the buyer-side "you're under contract" moment (lib/transactions/offer-
    // bridge.ts:614, only when we represent the buyer). HANDLED — Deal Coordinator opens a
    // gated closing-prep task for the deal's agent (earnest money + inspection deadlines).
    if (params.event === KernelEvent.BUYER_UNDER_CONTRACT) {
      try {
        // A deal-domain moment (wave 50) — Deal Coordinator's own offer bridge caused it.
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "shopping_agent",
          toManager:   "deal_coordinator",
          signalType:  "buyer_under_contract",
          message:     "A buyer went under contract.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // 5 — earnest money milestone completed (app/actions/transaction-inspections.ts:604).
    // HANDLED — Finance Manager proposes a gated buyer confirmation message ("your earnest
    // money was received and processed") — a real money moment the buyer should hear about.
    if (params.event === KernelEvent.EARNEST_MONEY_MILESTONE_COMPLETED) {
      try {
        // A money moment (wave 50) — earnest money is Finance Manager's own ledger.
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "finance_manager",
          toManager:   "deal_coordinator",
          signalType:  "earnest_money_milestone_completed",
          message:     "An earnest money milestone was completed.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // 6 — an agent submitted their license for onboarding (app/actions/onboarding/
    // license.ts:396). HANDLED — Compliance Officer records the pending review on the
    // compliance ledger (compliance_flags), same ledger license_lapsing already uses, so a
    // submitted-but-not-yet-verified license is tracked rather than silently pending.
    if (params.event === KernelEvent.AGENT_LICENSE_SUBMITTED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "recruiting_manager",
          toManager:   "compliance_officer",
          signalType:  "agent_license_submitted",
          message:     "An agent submitted a license for verification.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // 7 — an AI CMA finished generating (lib/cma/ai-cma-engine.ts:238). HANDLED — Listing
    // Concierge proposes a gated seller message sharing the fresh comps-grounded valuation.
    if (params.event === KernelEvent.CMA_GENERATED) {
      try {
        // A listing-domain valuation tool (wave 50) — Listing Concierge is the FROM.
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "listing_concierge",
          toManager:   "campaign_orchestrator",
          signalType:  "cma_generated",
          message:     "A CMA finished generating for a listing.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // 8 — a referral was received (lib/referrals/referral-record.ts recordReferral — every referral door). HANDLED —
    // Sphere of Influence proposes a warm welcome message to the referred contact (mirrors
    // business_card_approved; referral_reciprocity stays the separate partner-payback signal).
    if (params.event === KernelEvent.REFERRAL_RECEIVED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "data_steward",
          toManager:   "sphere_of_influence",
          signalType:  "referral_received",
          message:     "A referral was received.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          contactId:   params.contactId ?? null,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // 9 — a lead was auto-assigned to an agent (lib/kernel/lead-acquisition-
    // handlers.ts:445-449, fires alongside LEAD_CONVERTED_TO_CONTACT from the same call,
    // AFTER the lead has already been converted to a contact in that same call). HANDLED
    // — owner ruling (wave 49, 2026-09-10, verbatim): "if a lead gets assigned it is the
    // ai isa to nurture which is a system agent". This USED TO directly notify the
    // resolved agent ("A new lead was assigned to you") — wrong on two counts: it named a
    // LEAD to an agent (agents never see leads, only contacts — §5), and it duplicated the
    // agent-facing heads-up that ALREADY exists on the acknowledge-handoff path
    // (app/actions/lead-assignment/assign-lead.ts acknowledgeLeadHandoffAction +
    // new-contact-handoff-panel.tsx). The handler now hands the newly-assigned contact to
    // AI ISA, whose speed-to-lead cron (lib/ai-isa/speed-to-lead.ts) already owns first-
    // touch nurture for every newly-assigned contact after the agent's grace window — this
    // signal is that ownership becoming visible, not a second nurture trigger (§6: the
    // grace-window decision is NOT re-implemented here, avoiding a second spelling of
    // lib/ai-isa/speed-to-lead-policy.ts firstTouchDecision).
    if (params.event === KernelEvent.LEAD_ASSIGNED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "data_steward",
          toManager:   "ai_isa",
          signalType:  "lead_assigned",
          message:     "A lead was auto-assigned to an agent.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // 10 — a vendor was assigned to a transaction (app/actions/vendor-marketplace.ts:1329).
    // HANDLED — Deal Coordinator opens a gated confirm-scope task for the deal's agent.
    if (params.event === KernelEvent.VENDOR_ASSIGNED_TO_TRANSACTION) {
      try {
        // A deal-domain action (wave 50) — Deal Coordinator's own transaction assigned it.
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "data_steward",
          toManager:   "deal_coordinator",
          signalType:  "vendor_assigned_to_transaction",
          message:     "A vendor was assigned to a transaction.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // 11 — an existing portal contact requested an in-app AI home valuation (app/actions/
    // home-value.ts:616). REUSES the existing home_value_seller_intent signal type + its
    // listing_concierge handler (see header note above) rather than minting a near-duplicate
    // spelling — the same strongest-inbound-seller-signal moment, a different entry door.
    if (params.event === KernelEvent.HOME_VALUE_CONTACT_CREATED && params.contactId) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "ai_isa",
          toManager:   "listing_concierge",
          signalType:  "home_value_seller_intent",
          message:     "A homeowner requested a home value estimate.",
          entityType:  "contact",
          entityId:    params.contactId,
          contactId:   params.contactId,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // ── feed_only from here — visibility for the owning manager, same shape as most of
    // D-octies/D-decies. No automated consumer by design (see each `what` in signal-registry.ts).

    // 12 — TOMBSTONE (owner ruling, wave 49, 2026-09-10): "no kernel event for
    // agent claiming a lead" — KernelEvent.LEAD_CLAIMED is retired (see the
    // tombstone at lib/kernel/events.ts). This reader used to publish
    // "lead_claimed" here; the underlying acknowledgement still happens
    // (lib/lead-assignment/assignment-engine.ts claimLead flips
    // assignment_log.claimed directly, no event).

    // 13 — a lead cleared consent and is ready for the assignment engine (lib/kernel/
    // lead-acquisition-handlers.ts:346). Visibility only — the assignment engine already
    // acts off this same event (mirrors the D-decies lead_scored precedent).
    if (params.event === KernelEvent.LEAD_READY_FOR_ASSIGNMENT) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "data_steward",
          toManager:   "ai_isa",
          signalType:  "lead_ready_for_assignment",
          message:     "A lead is ready for assignment.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 14 — a transaction inspection was marked complete (app/actions/transaction-
    // inspections.ts:261, kept separate from the generic MILESTONE_COMPLETED alias).
    if (params.event === KernelEvent.INSPECTION_COMPLETED) {
      try {
        // A deal-domain action (wave 50) — Deal Coordinator's own transaction inspection.
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "deal_coordinator",
          toManager:   "finance_manager",
          signalType:  "inspection_completed",
          message:     "A transaction inspection was completed.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // 15 — an agent's submitted license was verified (lib/onboarding/license-verifier.ts:394)
    // — closes the loop #6 opened; visibility only (the compliance_flags row from #6 is not
    // auto-resolved here, left for a human review to close deliberately).
    if (params.event === KernelEvent.AGENT_LICENSE_VERIFIED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "recruiting_manager",
          toManager:   "compliance_officer",
          signalType:  "agent_license_verified",
          message:     "An agent's license was verified.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 16 — a governance sweep found a lead going stale (lib/lead-governance/stale-lead-
    // processor.ts:205-217, a DIFFERENT module from the AI ISA's own ghost-detection loop —
    // wave 47 ruled GHOST_LEAD_DETECTED a double-signal duplicate of REENGAGEMENT_STARTED;
    // this is the governance-side dwell alert, not a second outreach trigger, so it stays
    // feed_only rather than proposing a second automated touch on the same lead).
    if (params.event === KernelEvent.STALE_LEAD_ALERT) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "data_steward",
          toManager:   "ai_isa",
          signalType:  "stale_lead_alert",
          message:     "A lead has gone stale.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // 17 — the predictive-pricing engine flagged a listing's list price vs its AI-predicted
    // price (lib/pricing/predictive-pricing.ts:210-224). Listing Concierge sees the
    // price-strategy signal (mirrors listing_stall_predicted's early-warning shape).
    if (params.event === KernelEvent.PRICE_ALERT_TRIGGERED) {
      try {
        // A listing-domain pricing-strategy tool (wave 50) — Listing Concierge is the FROM.
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "listing_concierge",
          toManager:   "campaign_orchestrator",
          signalType:  "price_alert_triggered",
          message:     "A predictive-pricing alert fired for a listing.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // 18 — a seller started the listing-agreement paperwork stage (app/actions/seller-
    // listing/execution-engine.ts:515).
    if (params.event === KernelEvent.LISTING_AGREEMENT_INITIATED) {
      try {
        // A listing-domain action (wave 50) — Listing Concierge's own paperwork stage.
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "listing_concierge",
          toManager:   "compliance_officer",
          signalType:  "listing_agreement_initiated",
          message:     "A listing agreement was initiated.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 18b — the seller-agreed MLS live date changed under the executed listing agreement / an executed amendment
    // (lib/listings/mls-live-date.ts followSellerAgreedMlsLiveDate; owner ruling 2, wave 145 lane 145Z). Listing
    // Concierge tells the Campaign Orchestrator, whose scheduled Coming Soon / launch marketing names the date.
    if (params.event === KernelEvent.LISTING_MLS_LIVE_DATE_CHANGED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "listing_concierge",
          toManager:   "campaign_orchestrator",
          signalType:  "listing_mls_live_date_changed",
          message:     "The seller-agreed MLS live date changed (a planned date, not a verified MLS status).",
          entityType:  params.entityType,
          entityId:    params.entityId,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // 19 — a buyer requested a showing from the public listing landing page (app/actions/
    // listing-landing.ts:840).
    if (params.event === KernelEvent.SHOWING_REQUESTED) {
      try {
        // A listing-domain moment (wave 50) — a showing request against THIS listing.
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "listing_concierge",
          toManager:   "ai_isa",
          signalType:  "showing_requested",
          message:     "A showing was requested from a listing page.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          contactId:   params.contactId ?? null,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // 20 — an e-sign envelope was requested for a form submission (lib/kernel/
    // forms.ts:715, provider-resolved per wave-47's "never assume dotloop" ruling).
    if (params.event === KernelEvent.ESIGN_ENVELOPE_REQUESTED) {
      try {
        // A compliance moment (wave 50) — the e-sign envelope is Compliance's own record.
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "compliance_officer",
          toManager:   "deal_coordinator",
          signalType:  "esign_envelope_requested",
          message:     "An e-sign envelope was requested.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // 21 — an AI-ISA campaign was marked ended (app/actions/ai-isa.ts:487). Owner ruling
    // (wave 49, 2026-09-10): routes TO Campaign Orchestrator — the campaign manager — NOT
    // Finance Manager, who has nothing to do with a campaign ending (fixed from the
    // original wiring, which sent it there). Wave 50 FROM fix: the entity that ended is an
    // AI-ISA nurture campaign (app/actions/ai-isa.ts owns it), a lead/ISA moment — AI ISA
    // is the FROM (the mover), Campaign Orchestrator the cross-manager TO, not a default
    // data_steward stamp.
    if (params.event === KernelEvent.MARKETING_CAMPAIGN_ENDED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "ai_isa",
          toManager:   "campaign_orchestrator",
          signalType:  "marketing_campaign_ended",
          message:     "A marketing campaign ended.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // 22 — an accounting sync run completed. Emitter (wave 155, lane 155B2): lib/finance/accounting-egress.ts logSync →
    // announceSyncCompleted, once per landed 'completed' accounting_sync_log row (the retired fake route no longer writes it).
    if (params.event === KernelEvent.SYSTEM_SYNC_COMPLETED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "data_steward",
          toManager:   "finance_manager",
          signalType:  "system_sync_completed",
          message:     "An accounting sync run completed.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // 23 — a human agent claimed an AI-ISA qualified contact from the handoff queue
    // (app/actions/ai-isa/claim-handoff.ts:75). Owner ruling (wave 49, 2026-09-10):
    // routes by the CONTACT's type — Listing Concierge for a seller, Shopping Agent for a
    // buyer, never a generic "agent handoff" manager (deal_coordinator, the original
    // wiring, has no reason to own this). Same branch shape as ISA_APPOINTMENT_SCHEDULED
    // above (#16) — contacts.contact_type read once, one dynamic toManager. Unknown/unset
    // type: AI ISA keeps the handoff and asks, rather than guess — it does NOT fall through
    // to either agent-side manager. FIXED (wave 51 audit): the unresolved case used to leave
    // toManager "ai_isa" and publish anyway — fromManager===toManager===ai_isa is an invalid
    // route (manager-signals.ts:58 validSignalRoute), so publishManagerSignal silently
    // refused it and the "holding the routing and asking" message never actually reached
    // anyone. TO Data Steward for the unresolved case instead — the contact-type field gap
    // is exactly Data Steward's stewardship domain, and it is never ai_isa's own FROM value.
    if (params.event === KernelEvent.AI_ISA_HANDOFF_TO_AGENT) {
      try {
        let toManager: "listing_concierge" | "shopping_agent" | "data_steward" = "data_steward"
        if (params.contactId) {
          const { data: c } = await svc
            .from("contacts").select("contact_type")
            .eq("id", params.contactId).eq("brokerage_id", params.brokerageId).maybeSingle()
          const contactType = (c as { contact_type?: string | null } | null)?.contact_type ?? null
          if (contactType === "seller") toManager = "listing_concierge"
          else if (contactType === "buyer") toManager = "shopping_agent"
          // any other value (null / unset / unrecognised) leaves toManager "data_steward"
        }
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "ai_isa",
          toManager,
          signalType:  "ai_isa_handoff_to_agent",
          message:     toManager === "data_steward"
            ? "AI ISA handed a qualified contact to an agent, but the contact's buyer/seller type is unset — AI ISA is holding the routing and asking."
            : "AI ISA handed a qualified contact off to an agent.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          contactId:   params.contactId ?? null,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // 24 — an AI concierge session escalated to a human (lib/intelligence/multi-agent-
    // router.ts:378-391, which already writes its own smart_assistant_suggestions row for
    // the assigned agent — this is the cross-manager visibility trail beside it). Owner
    // ruling (wave 49, 2026-09-10): routes to Recruiting Manager (not deal_coordinator, the
    // original wiring) — an escalation to a human is a coaching/staffing moment Recruiting
    // owns, HANDLED by notifying the escalating agent's team lead (metadata.agent_id is an
    // AGENTS id, same convention as #17 MESSAGE_NEEDS_RESPONSE — the emitter now also mirrors
    // it into metadata so this reader can resolve it).
    if (params.event === KernelEvent.AGENT_ESCALATED_TO_HUMAN) {
      try {
        const meta = (params.metadata as { agent_id?: string | null; urgency?: string; reason?: string } | null | undefined) ?? {}
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "ai_isa",
          toManager:   "recruiting_manager",
          signalType:  "agent_escalated_to_human",
          message:     "An AI concierge session escalated to a human.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          payload:     { agent_id: meta.agent_id ?? null, urgency: meta.urgency ?? null, reason: meta.reason ?? null },
        }, svc)
      } catch { /* best-effort */ }
    }

    // 25 — an AI neighborhood report finished generating for a listing (app/actions/
    // neighborhood-reports.ts:497).
    if (params.event === KernelEvent.NEIGHBORHOOD_REPORT_GENERATED) {
      try {
        // A listing-domain report tool (wave 50) — Listing Concierge is the FROM.
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "listing_concierge",
          toManager:   "campaign_orchestrator",
          signalType:  "neighborhood_report_generated",
          message:     "A neighborhood report finished generating.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }
  }

  // (D-duodecies) CROSS-MANAGER SIGNALS — kernel-event census round 6 (2026-09-10, wave 49,
  // lane HC). scripts/kernel-event-census-z1.ts classified these TWENTY KernelEvent members
  // "emitted only" in the video/podcast/social/onboarding/intelligence lanes: a real emitter
  // fires each (verified against its call site below), lifecycle_events records it, but nothing
  // downstream ever reacted. Same ruling as D-octies through D-undecies (CLAUDE.md §1.2 + the
  // owner's "every capability should run autonomously"): each publishes a manager_signals row
  // addressed to the manager whose domain should act on it. EIGHT are HANDLED — a real
  // SIGNAL_HANDLERS consumer (lib/kernel/manager-signals.ts) proposes a gated deliverable (a
  // notification to the creator, a gated social-snippet post) through the SAME existing gated
  // primitives the rest of this file uses — never an outbound send, never spend. The rest are
  // feed_only, same shape as most of D-octies/D-decies/D-undecies. Every block is best-effort
  // and independently caught; publishManagerSignal's own (toManager, signalType, entityId)
  // dedupe makes a retried/re-emitted event never double an inbox.
  if (params.brokerageId) {
    // ── HANDLED — a real SIGNAL_HANDLERS consumer proposes a gated deliverable ──

    // 1 — an AI video script finished generating (app/api/video-scripts/route.ts /
    // app/actions/video-generation.ts, entityType "video_script"). HANDLED — Asset Manager
    // notifies the script's author it's ready for review before it becomes a video. Wave 50
    // owner ruling ("video snippet should be asset manager from"): every video/asset-lane
    // moment publishes FROM Asset Manager, the asset owner, never a default data_steward
    // stamp.
    if (params.event === KernelEvent.SCRIPT_GENERATED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "asset_manager",
          toManager:   "campaign_orchestrator",
          signalType:  "script_generated",
          message:     "An AI video script finished generating.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // 2 — a cloned voice passed quality and is ready to use (app/actions/video-voice.ts,
    // entityType "voice_profile", quality gated >=70 before this fires). HANDLED — Asset
    // Manager notifies the owning agent their voice clone is ready for video generation.
    if (params.event === KernelEvent.VOICE_CLONE_READY) {
      try {
        // Video/asset lane (wave 50) — FROM Asset Manager, the asset owner.
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "asset_manager",
          toManager:   "campaign_orchestrator",
          signalType:  "voice_clone_ready",
          message:     "A cloned voice passed quality and is ready to use.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // 3 — a platform video snippet was cut (app/actions/video-repurposing.ts createSnippet,
    // entityType "video_snippet", approval_status "pending_review" at insert). HANDLED —
    // Campaign Orchestrator (the distribution-channel owner) notifies the creator it's
    // waiting for review before it can be scheduled. Video/asset lane (wave 50) — the
    // snippet was CUT by Asset Manager's own pipeline, so Asset Manager is the FROM;
    // Campaign Orchestrator (who acts next, scheduling it) stays the TO.
    if (params.event === KernelEvent.SNIPPET_CREATED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "asset_manager",
          toManager:   "campaign_orchestrator",
          signalType:  "snippet_created",
          message:     "A video snippet was cut and is pending review.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // 4 — a piece of content finished being repurposed into a new format
    // (app/actions/video-repurposing.ts logRepurposedContent, entityType
    // "repurposed_content" — the manual repurposer, distinct from the Omni-Presence
    // pipeline's own internal log, which carries no kernel event). HANDLED — Campaign
    // Orchestrator notifies the creator the new asset is ready for review.
    if (params.event === KernelEvent.CONTENT_REPURPOSED) {
      try {
        // Video/asset lane (wave 50) — Asset Manager's own pipeline repurposed it; FROM
        // Asset Manager, TO Campaign Orchestrator (who acts next).
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "asset_manager",
          toManager:   "campaign_orchestrator",
          signalType:  "content_repurposed",
          message:     "Content finished being repurposed into a new format.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // 5 — an Omni-Presence repurpose pipeline finished a run (lib/repurpose/actions.ts,
    // entityType "repurpose_pipeline" — distributable formats are already scheduled as
    // social_posts inside the run itself; this is the run's completion). HANDLED — Campaign
    // Orchestrator notifies the pipeline's owner the run is done.
    if (params.event === KernelEvent.OMNIPRESENCE_PIPELINE_COMPLETED) {
      try {
        // Video/asset lane (wave 50) — Asset Manager's own repurpose pipeline ran it; FROM
        // Asset Manager, TO Campaign Orchestrator (who acts next).
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "asset_manager",
          toManager:   "campaign_orchestrator",
          signalType:  "omnipresence_pipeline_completed",
          message:     "An omni-presence repurpose pipeline finished running.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // 6 — a podcast episode finished generating (app/actions/podcast-generation.ts /
    // lib/kernel/marketing.ts, entityType "podcast_episode"). HANDLED — Asset Manager
    // (the podcast/video creator) hands it to Campaign Orchestrator (m618: survivor of
    // the retired marketing_agent seat), which proposes a GATED social snippet post
    // teasing the new episode — a rendered asset should not sit undistributed just
    // because nobody remembered to cross-post it.
    if (params.event === KernelEvent.PODCAST_EPISODE_GENERATED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "asset_manager",
          toManager:   "campaign_orchestrator",
          signalType:  "podcast_episode_generated",
          message:     "A podcast episode finished generating.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // 7 — a podcast episode failed to generate or distribute (app/actions/podcast-
    // generation.ts / app/api/cron/distribute-podcast-episodes, entityType
    // "podcast_episode", status already flipped to "failed"/error_message set before this
    // fires). HANDLED — Asset Manager notifies the owning agent so a failed episode is
    // never silently left in "failed" with nobody told.
    if (params.event === KernelEvent.PODCAST_EPISODE_FAILED) {
      try {
        // Video/asset lane (wave 50) — Asset Manager's own podcast pipeline failed.
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "asset_manager",
          toManager:   "campaign_orchestrator",
          signalType:  "podcast_episode_failed",
          message:     "A podcast episode failed.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // 8 — an agent completed all required onboarding TRAINING videos (app/api/onboarding/
    // training/progress/route.ts, entityType "agent", entityId is agents.id per
    // getAgentContext). HANDLED — Recruiting Manager (owns onboarding) sends the
    // next-step nudge (congrats + point at certification) rather than leaving the agent
    // to notice on their own the training tab went green.
    if (params.event === KernelEvent.TRAINING_COURSE_COMPLETED) {
      try {
        // Onboarding/training moment (wave 50) — Recruiting Manager owns onboarding.
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "recruiting_manager",
          toManager:   "compliance_officer",
          signalType:  "training_course_completed",
          message:     "An agent completed all required onboarding training.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // ── feed_only from here — visibility for the owning manager, same shape as most of
    // D-octies/D-decies/D-undecies. No automated consumer by design (see each `what` in
    // signal-registry.ts).

    // 9 — an AI-generated script variation was created (app/actions/video-generation.ts,
    // entityType "video_script"). Video/asset lane (wave 50) — FROM Asset Manager.
    if (params.event === KernelEvent.SCRIPT_VARIATION_CREATED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "asset_manager",
          toManager:   "campaign_orchestrator",
          signalType:  "script_variation_created",
          message:     "A script variation was created.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 10 — a voice clone profile was created for an agent (app/actions/video-voice.ts,
    // entityType "voice_profile", before training starts).
    if (params.event === KernelEvent.VOICE_CLONE_PROFILE_CREATED) {
      try {
        // Video/asset lane (wave 50) — FROM Asset Manager.
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "asset_manager",
          toManager:   "campaign_orchestrator",
          signalType:  "voice_clone_profile_created",
          message:     "A voice clone profile was created.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 11 — voice clone training started with a provider (app/actions/video-voice.ts,
    // entityType "voice_training").
    if (params.event === KernelEvent.VOICE_CLONE_TRAINING_STARTED) {
      try {
        // Video/asset lane (wave 50) — FROM Asset Manager.
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "asset_manager",
          toManager:   "campaign_orchestrator",
          signalType:  "voice_clone_training_started",
          message:     "Voice clone training started.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 12 — an agent set their default voice clone (app/actions/video-voice.ts, entityType
    // "voice_profile").
    if (params.event === KernelEvent.VOICE_CLONE_DEFAULT_SET) {
      try {
        // Video/asset lane (wave 50) — FROM Asset Manager.
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "asset_manager",
          toManager:   "campaign_orchestrator",
          signalType:  "voice_clone_default_set",
          message:     "An agent set a default voice clone.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 13 — a video snippet was scheduled for publish (app/actions/video-repurposing.ts,
    // entityType "video_snippet" — the scheduling half beside snippet_created's HANDLED
    // creation-review notice above).
    if (params.event === KernelEvent.SNIPPET_SCHEDULED) {
      try {
        // Video/asset lane (wave 50) — Asset Manager is the FROM; Campaign Orchestrator
        // (the distribution-channel owner) stays the TO.
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "asset_manager",
          toManager:   "campaign_orchestrator",
          signalType:  "snippet_scheduled",
          message:     "A video snippet was scheduled for publish.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 14 — a repurpose batch (multiple snippets/formats from one source) finished
    // (app/actions/video-repurposing.ts, entityType-varies per caller).
    if (params.event === KernelEvent.REPURPOSE_BATCH_COMPLETED) {
      try {
        // Video/asset lane (wave 50) — FROM Asset Manager.
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "asset_manager",
          toManager:   "campaign_orchestrator",
          signalType:  "repurpose_batch_completed",
          message:     "A repurpose batch finished.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 15 — a delivered video's performance metrics were refreshed (app/api/video/
    // engagement/route.ts / app/actions/video-generation.ts, entityType "video_project" —
    // the video_high_performer_detected / video_low_performer_detected alerts (D-octies)
    // already fire off the SAME underlying scan; this is the raw metrics-refreshed moment
    // beside them, visibility only so Asset Manager sees every tick, not just the outliers).
    if (params.event === KernelEvent.VIDEO_PERFORMANCE_UPDATED) {
      try {
        // Video/asset lane (wave 50) — FROM Asset Manager.
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "asset_manager",
          toManager:   "campaign_orchestrator",
          signalType:  "video_performance_updated",
          message:     "A video's performance metrics were refreshed.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 16 — a podcast episode finished distributing to its publish channels (app/api/cron/
    // distribute-podcast-episodes, entityType "podcast_episode" — the success mirror of
    // the HANDLED podcast_episode_failed above). Wave 50: marketing_agent retired — organic
    // distribution routes to Campaign Orchestrator.
    if (params.event === KernelEvent.PODCAST_EPISODE_DISTRIBUTED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "asset_manager",
          toManager:   "campaign_orchestrator",
          signalType:  "podcast_episode_distributed",
          message:     "A podcast episode finished distributing.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 17 — a newsletter campaign was scheduled to send (app/actions/ai-newsletter.ts,
    // entityType "newsletter_campaign" — newsletter_sent (D-decies) already covers the
    // completed-send moment; this is the scheduling moment ahead of it). Campaign
    // Orchestrator owns the scheduling action, so — same shape as SOCIAL_POST_FAILED /
    // NEWSLETTER_SENT (from===to is invalid, manager-signals.ts:58 validSignalRoute) —
    // Cron Manager (the scheduling infra) reports it TO Campaign Orchestrator, who owns
    // the channel; marketing_agent retired, organic newsletter stays Campaign
    // Orchestrator's, never Ads Manager (no spend here).
    if (params.event === KernelEvent.NEWSLETTER_SCHEDULED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "cron_manager",
          toManager:   "campaign_orchestrator",
          signalType:  "newsletter_scheduled",
          message:     "A newsletter campaign was scheduled to send.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 18 — an agent's AI daily briefing was generated and delivered (lib/intelligence/
    // daily-briefing-generator.ts, entityType "ai_daily_briefing" — the function already
    // notifications-inserts straight to the agent in the SAME call; this is the
    // cross-manager visibility trail beside that direct delivery, not a second notice).
    if (params.event === KernelEvent.DAILY_BRIEFING_GENERATED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "cron_manager",
          toManager:   "data_steward",
          signalType:  "daily_briefing_generated",
          message:     "An agent's daily briefing was generated.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 19 — the onboarding AI assistant escalated a question it couldn't answer
    // (app/api/onboarding/assistant/route.ts, entityType "agent" — a
    // smart_assistant_suggestions row already reaches the agent directly in the same
    // call; this is Recruiting Manager's cross-manager visibility into the gap).
    if (params.event === KernelEvent.SETUP_ASSISTANT_ESCALATED) {
      try {
        // Onboarding moment (wave 50) — Recruiting Manager owns onboarding, FROM. FIXED
        // (wave 51, from===to is invalid — manager-signals.ts:58 validSignalRoute; the
        // prior self-address never published): TO Data Steward — an unanswered onboarding
        // question is a knowledge-base gap, which is Data Steward's stewardship domain.
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "recruiting_manager",
          toManager:   "data_steward",
          signalType:  "setup_assistant_escalated",
          message:     "The onboarding AI assistant escalated a question it could not answer.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // 20 — the onboarding-health sweep found an agent's onboarding has stalled
    // (app/api/cron/onboarding-health, entityType "agent_onboarding" — a
    // smart_assistant_suggestions row already reaches the agent directly in the same
    // sweep; this is Recruiting Manager's cross-manager visibility into who is stalling).
    if (params.event === KernelEvent.ONBOARDING_STALLED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "data_steward",
          toManager:   "recruiting_manager",
          signalType:  "onboarding_stalled",
          message:     "An agent's onboarding has stalled.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }
  }

  // (D-terdecies) CROSS-MANAGER SIGNALS — kernel-event census round 7 (2026-09-10, wave 50,
  // lane HD). scripts/kernel-event-census-z1.ts classified these TWENTY KernelEvent members
  // "emitted only" in the open-house/ISA/lead-capture/deal/video/campaign lanes: a real
  // emitter fires each (verified against its call site below), lifecycle_events records it,
  // but nothing downstream ever reacted. Same ruling as D-octies through D-duodecies
  // (CLAUDE.md §1.2 + the owner's "every capability should run autonomously"): each publishes
  // a manager_signals row addressed to the manager whose domain should act on it. Routed per
  // the wave-50 rulings: FROM is the manager that OWNS the moment (never a default
  // data_steward stamp) — listing_concierge for the open-house lane, ai_isa for the ISA/lead
  // lane, deal_coordinator for the buyer-offer lane, asset_manager for the video lane,
  // campaign_orchestrator for the campaign/form-capture lane, compliance_officer for the
  // authority gate, data_steward ONLY for the two genuine data-quality moments (contact
  // enrichment, the business-card OCR extraction). NEVER marketing_agent — it is being
  // retired onto campaign_orchestrator/ads_manager this wave (lane IA) and no new signal
  // routes through it. EIGHT are HANDLED — a real SIGNAL_HANDLERS consumer (lib/kernel/
  // manager-signals.ts) proposes a gated deliverable (a notification to the responsible
  // agent) through the SAME existing gated primitives the rest of this file uses — never an
  // outbound send, never spend. Two (isa_outreach_paused, isa_qualified_lead) branch
  // EXPLICITLY on the contact's/lead's buyer-vs-seller side per the wave-50 "branch where an
  // event has multiple use cases" ruling, mirroring D-undecies' ai_isa_handoff_to_agent. The
  // rest are feed_only, same shape as most of D-octies through D-duodecies. Every block is
  // best-effort and independently caught; publishManagerSignal's own (toManager, signalType,
  // entityId) dedupe makes a retried/re-emitted event never double an inbox.
  if (params.brokerageId) {
    // ── HANDLED — a real SIGNAL_HANDLERS consumer proposes a gated deliverable ──

    // 1 — open house marketing was approved and the listing entered the OPEN_HOUSE_MARKETING
    // stage (app/actions/seller-listing/execution-engine.ts approveOpenHouseMarketing,
    // entityType "listing_stage_machine", entityId the listings.id). HANDLED — Listing
    // Concierge (owns the listing lifecycle) hands it to Campaign Orchestrator, which
    // notifies the listing's agent that open-house marketing is live.
    if (params.event === KernelEvent.OPEN_HOUSE_MARKETING_STARTED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "listing_concierge",
          toManager:   "campaign_orchestrator",
          signalType:  "open_house_marketing_started",
          message:     "Open house marketing was approved for a listing.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 2 — a resolved open-house attendee's contact record was linked to the open house for
    // source attribution (lib/kernel/open-house.ts attachOpenHouseSourceAttribution,
    // entityType "contact", metadata.agent_id is the working agent's AGENTS id — same
    // convention as D-undecies' agent_escalated_to_human). HANDLED — Listing Concierge hands
    // the attribution to AI ISA, which notifies the working agent for follow-up. ALSO (owner
    // ruling 2026-09-10, wave 51): "contact came from open house — same welcome email but
    // mentions the open house with welcome video/portal invite" — this is the attendee's
    // BECOMES-A-CONTACT moment, so it hands deliverConversionWelcome (THE ONE welcome path)
    // its shot, with `origin` resolved from metadata.open_house_id. Deduped by contact id:
    // ensureClientWelcome's per-contact ledger tag makes the email exactly once regardless of
    // which of this reader / the OPEN_HOUSE_ATTENDEE_CAPTURED reader below / a direct caller
    // (app/actions/seller-open-house.ts convertAttendeeToContact) reaches the contact first.
    if (params.event === KernelEvent.OPEN_HOUSE_CONTACT_RESOLVED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "listing_concierge",
          toManager:   "ai_isa",
          signalType:  "open_house_contact_resolved",
          message:     "An open-house attendee was attributed to a contact.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          contactId:   params.contactId ?? params.entityId,
          payload:     params.metadata ?? {},
        }, svc)

        const contactId = params.contactId ?? (params.entityType === "contact" ? params.entityId : null)
        if (contactId) {
          const { data: c } = await svc
            .from("contacts")
            .select("agent_id, contact_type, first_name, last_name")
            .eq("id", contactId).eq("brokerage_id", params.brokerageId).maybeSingle()
          const row = c as {
            agent_id?: string | null; contact_type?: string | null
            first_name?: string | null; last_name?: string | null
          } | null
          if (row?.agent_id) {
            const { resolveOpenHouseWelcomeOrigin } = await import("@/lib/kernel/open-house")
            const openHouseId = (params.metadata as { open_house_id?: string | null } | null)?.open_house_id ?? null
            const origin = await resolveOpenHouseWelcomeOrigin(svc, openHouseId)
            const { deliverConversionWelcome } = await import("@/lib/contact-promotion/conversion-welcome")
            await deliverConversionWelcome(svc, {
              contactId, agentId: row.agent_id, brokerageId: params.brokerageId,
              contactType: row.contact_type ?? null,
              firstName: row.first_name ?? null, lastName: row.last_name ?? null,
              origin,
            })
          }
        }
      } catch { /* best-effort */ }
    }

    // 3 — a compliance/TCPA authority gate BLOCKED an outreach step in a nurture sequence
    // (lib/campaign-sequences/step-executor.ts, entityType "contact" — only fires when a
    // contactId is present). HANDLED — Compliance Officer (the gate's owner) hands it to
    // Campaign Orchestrator, which notifies the contact's assigned agent that automated
    // outreach did not go out.
    if (params.event === KernelEvent.AUTHORITY_BLOCKED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "compliance_officer",
          toManager:   "campaign_orchestrator",
          signalType:  "authority_blocked",
          message:     "An authority gate blocked an automated outreach step.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          contactId:   params.contactId ?? params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 4 — a direct-call contact enrichment attempt FAILED (app/api/cron/contact-enrichment,
    // the direct-call lane distinct from the frozen lead-pipeline queue orchestrator,
    // entityType "contact"). Data-quality moment — HANDLED, data_steward hands it to AI ISA,
    // which notifies the contact's assigned agent that auto-enrichment came up short.
    if (params.event === KernelEvent.CONTACT_ENRICHMENT_FAILED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "data_steward",
          toManager:   "ai_isa",
          signalType:  "contact_enrichment_failed",
          message:     "A contact's automatic enrichment attempt failed.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          contactId:   params.contactId ?? params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 5 — AI ISA nurture PAUSED because the contact/lead has a transaction UNDER_CONTRACT
    // (lib/ai-isa/isa-outreach-logger.ts isaTouchGovernor). Branches explicitly per wave-50:
    // only a real CONTACT (a lead has no contact_type yet) routes by contacts.contact_type —
    // seller to Listing Concierge, buyer to Shopping Agent — so the side-appropriate agent
    // picks up direct communication; an unresolved/lead-side case publishes nothing (mirrors
    // D-undecies' ai_isa_handoff_to_agent "hold and ask" shape). HANDLED on both resolved
    // sides — a real notification, never a send.
    if (params.event === KernelEvent.ISA_OUTREACH_PAUSED) {
      try {
        if (params.entityType === "contact" && params.entityId) {
          const { data: c } = await svc
            .from("contacts").select("contact_type")
            .eq("id", params.entityId).eq("brokerage_id", params.brokerageId).maybeSingle()
          const contactType = (c as { contact_type?: string | null } | null)?.contact_type ?? null
          const toManager: "listing_concierge" | "shopping_agent" | null =
            contactType === "seller" ? "listing_concierge" : contactType === "buyer" ? "shopping_agent" : null
          if (toManager) {
            await publishManagerSignal({
              brokerageId: params.brokerageId,
              fromManager: "ai_isa",
              toManager,
              signalType:  "isa_outreach_paused",
              message:     "AI ISA nurture paused — the contact is now under contract.",
              entityType:  params.entityType,
              entityId:    params.entityId,
              contactId:   params.entityId,
            }, svc)
          }
        }
      } catch { /* best-effort */ }
    }

    // 6 — TRACK B lead capture: a public form was submitted and captureContact() created a
    // consented CONTACT directly (app/api/forms/submit/route.ts, entityType "contact"; "No
    // lead created" per the file's own header comment — there is no lead-side branch for this
    // event, unlike D-terdecies once read it). OWNER RULING (2026-09-10, wave 51): "if a form
    // was submitted, then the welcome message with login to their portal/welcome video should
    // be going out" — and separately, "never a generic draft" for a converted contact. The
    // handler this replaced staged a hardcoded "Thanks for reaching out!" through ai_isa —
    // exactly the generic draft the ruling forbids, and NOT the welcome (captureContact's own
    // inline `ensureClientWelcome` call already either sent the real welcome or, for a contact
    // with no declared type, correctly sent nothing — this handler was ADDING a wrong message
    // beside that, never fixing its absence).
    //
    // HANDLED — resolve the contact's OWN type and hand deliverConversionWelcome (THE ONE
    // welcome path, lib/contact-promotion/conversion-welcome.ts) its shot: Campaign
    // Orchestrator (owns the form as a marketing asset) hands the new, consented contact to
    // whichever manager resolveWelcomeManagers names for it — listing_concierge (seller),
    // shopping_agent (buyer), or both (both). deliverConversionWelcome is safe to call a
    // second time here even though captureContact's own inline `ensureClientWelcome` may
    // already have run: `ensureClientWelcome`'s per-contact ledger tag makes the EMAIL exactly
    // once regardless of caller, `grantPortalAccessForPromotedContact` reuses the existing
    // portal_contact_invites row, and `ensureWelcomeAvatarVideo`'s idempotency ledger dedupes
    // the render before any spend — so this call is what ADDS video commissioning (captureContact's
    // inline path never commissions one; lib/kernel/welcome-personal-video.ts only reads an
    // already-finished clip) rather than risking a duplicate of anything.
    //
    // A contact with NO declared type (the common case for a generic admin-built "contact us"
    // form with no persona field) legitimately gets NO agent-signed welcome —
    // resolveWelcomeManagers returns [] for that exactly as it does for a lifetime customer —
    // and this handler does nothing rather than invent one. UNRESOLVED for that case: nothing
    // upstream of app/api/forms/submit/route.ts's `settings.default_contact_type` (added this
    // wave) lets an admin declare a legacy form's persona; a guessed contact_type here would be
    // exactly the invention CLAUDE.md §1 forbids. Signal disposition is FEED_ONLY (Command
    // Center visibility trail) — the actual send already happened via deliverConversionWelcome,
    // so there is nothing left for a manager-signal handler to act on.
    if (params.event === KernelEvent.FORM_SUBMISSION_RECEIVED) {
      try {
        const contactId = params.contactId ?? (params.entityType === "contact" ? params.entityId : null)
        if (contactId) {
          const { data: c } = await svc
            .from("contacts")
            .select("agent_id, contact_type, first_name, last_name")
            .eq("id", contactId).eq("brokerage_id", params.brokerageId).maybeSingle()
          const row = c as {
            agent_id?: string | null; contact_type?: string | null
            first_name?: string | null; last_name?: string | null
          } | null
          const { resolveWelcomeManagers } = await import("@/lib/kernel/client-welcome")
          const managers = resolveWelcomeManagers(row?.contact_type ?? null)
          if (managers.length > 0 && row?.agent_id) {
            const { deliverConversionWelcome } = await import("@/lib/contact-promotion/conversion-welcome")
            await deliverConversionWelcome(svc, {
              contactId,
              agentId: row.agent_id,
              brokerageId: params.brokerageId,
              contactType: row.contact_type ?? null,
              firstName: row.first_name ?? null,
              lastName: row.last_name ?? null,
            })
            await publishManagerSignal({
              brokerageId: params.brokerageId,
              fromManager: "campaign_orchestrator",
              toManager:   managers[0],
              signalType:  "form_submission_received",
              message:     "A public form submission captured a new consented contact — the welcome went out.",
              entityType:  params.entityType,
              entityId:    params.entityId,
              contactId,
              payload: { welcomeManagers: managers },
            }, svc)
          }
        }
      } catch { /* best-effort */ }
    }

    // 7 — a buyer started drafting an offer (app/actions/buyer-offers.ts startOfferDraft,
    // entityType "buyer_lifecycle", entityId the buyer contact's id; listingId forwarded when
    // the draft is tied to an in-house listing). HANDLED — Deal Coordinator hands it to
    // Listing Concierge, which notifies the LISTING's agent a buyer is drafting an offer;
    // no-op (left open) when the draft has no listingId to resolve an agent from.
    if (params.event === KernelEvent.BUYER_OFFER_DRAFT_STARTED) {
      try {
        if (params.listingId) {
          await publishManagerSignal({
            brokerageId: params.brokerageId,
            fromManager: "deal_coordinator",
            toManager:   "listing_concierge",
            signalType:  "buyer_offer_draft_started",
            message:     "A buyer started drafting an offer on a listing.",
            entityType:  "listing",
            entityId:    params.listingId,
            contactId:   params.contactId ?? params.entityId,
            payload:     { listing_id: params.listingId },
          }, svc)
        }
      } catch { /* best-effort */ }
    }

    // 7b — a BUYER hit "submit an offer" in their portal (app/actions/buyer-offer-tools.ts
    // requestOfferHelp, entityType "buyer_lifecycle", entityId the buyer contact's id;
    // metadata.offer_intent_id names the offer_intents row; listingId forwarded when the
    // property is one of OUR OWN listings). OWNER RULING (2026-09-10): the buyer does NOT get
    // the forms — their AGENT is notified to start the offer. Distinct from
    // BUYER_OFFER_DRAFT_STARTED above (that one fires when STAFF open the agent-side wizard
    // and correctly tells the LISTING's agent an offer is coming; this one is the buyer's own
    // moment and must ALSO reach the buyer's OWN assigned agent, which the sibling reader never
    // did). TWO EXPLICIT CASES, per CLAUDE.md wave 51 ("a reader with several use cases routes
    // each case explicitly"):
    //   · ALWAYS: Deal Coordinator (moment detector, matching the sibling event's FROM) hands it
    //     to Shopping Agent (the buyer-side manager) — notifies the buyer's OWN assigned agent +
    //     opens a "Prepare offer" task carrying the agent-side wizard link.
    //   · ONLY when the property is IN-HOUSE (listings.brokerage_id matches this tenant): a
    //     SECOND signal to Listing Concierge — the listing's agent is told an offer is coming,
    //     same as BUYER_OFFER_DRAFT_STARTED already does for the staff-initiated case.
    // entityId is the offer_intents row id (not the contact) so two intents from the same buyer
    // on two different homes never dedupe against each other (publishManagerSignal dedupes per
    // (toManager, signalType, entityId)).
    // WAVE 155 (lane 155R6): the SAME owner-ruled moment through the portal card's "Request offer" (lib/kernel/forms.ts
    // recordBuyerPropertyAction, interest_level offer_requested → BUYER_OFFER_ELIGIBLE, our listings only, entity = the
    // buyer contact). It reached only the default bell; now the buyer's own agent gets the prepare-offer task too.
    if (params.event === KernelEvent.BUYER_OFFER_SUBMIT_REQUESTED || params.event === KernelEvent.BUYER_OFFER_ELIGIBLE) {
      try {
        const intentId = (params.metadata as Record<string, unknown> | undefined)?.offer_intent_id as string | undefined
        const signalEntityId = intentId ?? params.entityId
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "deal_coordinator",
          toManager:   "shopping_agent",
          signalType:  "buyer_offer_submit_requested",
          message:     "A buyer asked to submit an offer — their own agent needs to prepare it.",
          entityType:  "buyer_lifecycle",
          entityId:    signalEntityId,
          contactId:   params.contactId ?? params.entityId,
          payload:     { listing_id: params.listingId ?? null, offer_intent_id: intentId ?? null },
        }, svc)

        if (params.listingId) {
          const { data: listing } = await svc
            .from("listings").select("brokerage_id").eq("id", params.listingId).maybeSingle()
          const listingBrokerageId = (listing as { brokerage_id?: string | null } | null)?.brokerage_id ?? null
          if (listingBrokerageId === params.brokerageId) {
            await publishManagerSignal({
              brokerageId: params.brokerageId,
              fromManager: "deal_coordinator",
              toManager:   "listing_concierge",
              signalType:  "buyer_offer_submit_requested",
              message:     "A buyer asked to submit an offer on your listing.",
              entityType:  "listing",
              entityId:    params.listingId,
              contactId:   params.contactId ?? params.entityId,
              payload:     { listing_id: params.listingId, offer_intent_id: intentId ?? null },
            }, svc)
          }
        }
      } catch { /* best-effort */ }
    }

    // 8 — a business card was scanned and OCR-extracted (app/actions/business-card/business-
    // card-actions.ts, entityType "business_card", entityId business_card_scans.id). The raw
    // OCR extraction (confidence score, viability gate) IS a data-quality moment — HANDLED,
    // data_steward hands it to Sphere of Influence (the eventual default owner once
    // classified — business_card_approved, wave 47), which notifies the scanning agent their
    // card is ready for review/classification. Classification itself stays on
    // business_card_approved/business_card_*_candidate (D-decies/D-undecies) — this is only
    // the pre-classification "it's ready to look at" moment.
    if (params.event === KernelEvent.BUSINESS_CARD_UPLOADED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "data_steward",
          toManager:   "sphere_of_influence",
          signalType:  "business_card_uploaded",
          message:     "A business card was scanned and is ready for review.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // ── feed_only from here — visibility for the owning manager, same shape as most of
    // D-octies through D-duodecies. No automated consumer by design (see each `what` in
    // signal-registry.ts).

    // 9 — an open-house attendee was captured and walked in (app/api/open-house/attend/
    // route.ts, entityType "listing_stage_machine" — the instant 90-second greeting already
    // fires directly in the same call; this is Listing Concierge's cross-manager visibility
    // trail into AI ISA beside that direct greeting, not a second one). ALSO (owner ruling
    // 2026-09-10, wave 51): when this capture created or resolved a CONTACT — carried in
    // metadata.contactId, since the entity itself is the listing — hand it to
    // deliverConversionWelcome with `origin` resolved from metadata.eventId (the
    // open_house_events row this reader has no other reference to). Deduped by contact id:
    // a returning attendee who already has a welcome gets SKIPPED by ensureClientWelcome's
    // ledger tag, exactly like the OPEN_HOUSE_CONTACT_RESOLVED reader above.
    if (params.event === KernelEvent.OPEN_HOUSE_ATTENDEE_CAPTURED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "listing_concierge",
          toManager:   "ai_isa",
          signalType:  "open_house_attendee_captured",
          message:     "An open-house attendee was captured.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)

        const meta = (params.metadata as { contactId?: string | null; eventId?: string | null } | null) ?? null
        const contactId = params.contactId ?? meta?.contactId ?? null
        if (contactId) {
          const { data: c } = await svc
            .from("contacts")
            .select("agent_id, contact_type, first_name, last_name")
            .eq("id", contactId).eq("brokerage_id", params.brokerageId).maybeSingle()
          const row = c as {
            agent_id?: string | null; contact_type?: string | null
            first_name?: string | null; last_name?: string | null
          } | null
          if (row?.agent_id) {
            const { resolveOpenHouseWelcomeOrigin } = await import("@/lib/kernel/open-house")
            const origin = await resolveOpenHouseWelcomeOrigin(svc, meta?.eventId ?? null)
            const { deliverConversionWelcome } = await import("@/lib/contact-promotion/conversion-welcome")
            await deliverConversionWelcome(svc, {
              contactId, agentId: row.agent_id, brokerageId: params.brokerageId,
              contactType: row.contact_type ?? null,
              firstName: row.first_name ?? null, lastName: row.last_name ?? null,
              origin,
            })
          }
        }
      } catch { /* best-effort */ }
    }

    // 10 — a contact's enrichment was queued (lib/enrichment/contact-enrichment-core.ts,
    // entityType "contact"). Data-quality moment — data_steward's queue-side visibility trail
    // beside the HANDLED contact_enrichment_failed outcome above.
    if (params.event === KernelEvent.CONTACT_ENRICHMENT_QUEUED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "data_steward",
          toManager:   "ai_isa",
          signalType:  "contact_enrichment_queued",
          message:     "A contact's enrichment was queued.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 11 — AI ISA began qualifying a lead (lib/kernel/lead-acquisition-handlers.ts, entityType
    // 'lead').
    if (params.event === KernelEvent.ISA_QUALIFICATION_STARTED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "ai_isa",
          toManager:   "data_steward",
          signalType:  "isa_qualification_started",
          message:     "AI ISA began qualifying a lead.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 12 — AI ISA sent an outreach touch through a nurture sequence step (lib/campaign-
    // sequences/step-executor.ts, entityType "contact" — the SEND already happened via the
    // provider dispatch in the same call; this is visibility only, never a second send).
    if (params.event === KernelEvent.ISA_OUTREACH_SENT) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "ai_isa",
          toManager:   "data_steward",
          signalType:  "isa_outreach_sent",
          message:     "AI ISA sent a nurture outreach touch.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 13 — an inbound reply was routed to AI ISA (app/api/providers/inbound/route.ts,
    // entityType "lead" | "contact" — the SAME call already runs AI ISA's own inbound-intent
    // classification synchronously right after this; this is cross-manager visibility beside
    // that real-time handling, not a second reaction).
    if (params.event === KernelEvent.ISA_REPLY_RECEIVED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "ai_isa",
          toManager:   "data_steward",
          signalType:  "isa_reply_received",
          message:     "An inbound reply was routed to AI ISA.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 14 — AI ISA qualified a lead (lib/ai-isa/qualification-evaluator.ts, entityType 'lead'
    // — fires regardless of whether auto-assignment succeeds afterward). Branches explicitly
    // per wave-50: leads.motivation_type/lead_type run through the SAME canonical
    // motivationToContactType classifier lib/contact-promotion/contact-creator.ts already
    // uses for the real lead→contact conversion (never a second, hand-rolled classifier) —
    // seller-leaning routes to Listing Concierge, buyer-leaning to Shopping Agent; unresolved
    // is left as visibility to data_steward rather than guessing. Feed-only: the qualification
    // loop itself already runs synchronously off this same event (mirrors D-decies'
    // lead_scored precedent) — this is the side-appropriate manager's early look, not a second
    // trigger.
    if (params.event === KernelEvent.ISA_QUALIFIED_LEAD) {
      try {
        let toManager: "listing_concierge" | "shopping_agent" | "data_steward" = "data_steward"
        if (params.entityId) {
          const { data: l } = await svc
            .from("leads").select("motivation_type, lead_type")
            .eq("id", params.entityId).eq("brokerage_id", params.brokerageId).maybeSingle()
          const lead = l as { motivation_type?: string | null; lead_type?: string | null } | null
          if (lead) {
            const { motivationToContactType } = await import("@/lib/contact-promotion/contact-creator")
            const contactType = motivationToContactType(lead.motivation_type) ?? motivationToContactType(lead.lead_type)
            if (contactType === "seller") toManager = "listing_concierge"
            else if (contactType === "buyer") toManager = "shopping_agent"
          }
        }
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "ai_isa",
          toManager,
          signalType:  "isa_qualified_lead",
          message:     "AI ISA qualified a lead.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          contactId:   params.contactId ?? null,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // 15 — AI ISA's nurture sequence exhausted its touches with no engagement (lib/campaign-
    // sequences/step-executor.ts, entityType "contact" — GHOST_LEAD_DETECTED already covers
    // the ghost-detection verdict itself; this is the raw exhaustion moment beside it).
    if (params.event === KernelEvent.ISA_MAX_TOUCHES_REACHED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "ai_isa",
          toManager:   "data_steward",
          signalType:  "isa_max_touches_reached",
          message:     "AI ISA's nurture sequence exhausted its touches.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 16 — a QR code was scanned (app/api/qr/scan/route.ts, entityType 'qr_scan' — the scan is
    // still anonymous, no contact yet; fanOutKernelEvent already runs the staff alert +
    // campaign_sequences auto-enroll in the same call).
    if (params.event === KernelEvent.QR_SCAN_RECEIVED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "campaign_orchestrator",
          toManager:   "data_steward",
          signalType:  "qr_scan_received",
          message:     "A QR code was scanned.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }

    // 17 — a video generation was requested. FIVE emitters (app/actions/video/create-
    // video-project.ts, app/api/did/generate-video/route.ts, app/api/internal/remotion/
    // render-just-listed/route.ts, lib/video/intro-video-reactor.ts, lib/video/chapter-
    // video-generator.ts) — entityId is always the ai_video_projects.id regardless of the
    // "video_project"/"ai_video_project" entityType spelling a given emitter uses. Owner
    // ruling (wave 51, verbatim): "the 17 kernel event a video generation was requested
    // shouldn't signal data steward, research then reassign." Reassigned via
    // routeForEvent → routeVideoGenerationRequested (lib/kernel/signal-routing.ts): FROM Asset Manager
    // always, TO branches on what the render is FOR — read straight off the
    // ai_video_projects row (never trust an emitter's own metadata shape; two of the five
    // emitters call processKernelEvent directly with none at all) via resolveVideoKind,
    // the SAME kind classifier the completed-side coordinator uses (lib/kernel/video-
    // coordination.ts) — never a second, hand-rolled one (§6). `to: null` (an agent's own
    // generic project) publishes nothing — that is the correct outcome, not a skipped case.
    if (params.event === KernelEvent.VIDEO_GENERATION_REQUESTED) {
      try {
        const { data: project } = await svc
          .from("ai_video_projects")
          .select("listing_id, contact_id, video_type, video_metadata")
          .eq("id", params.entityId)
          .maybeSingle()
        const row = project as { listing_id?: string | null; contact_id?: string | null; video_type?: string | null; video_metadata?: Record<string, unknown> | null } | null
        const { resolveVideoKind } = await import("@/lib/kernel/video-coordination")
        // routeForEvent is THE dispatcher (registry-derived FROM/TO — owner ruling wave 51:
        // "all kernel signals need to understand the signal and determine which managers
        // from the registry"); it delegates to routeVideoGenerationRequested for this event.
        const { routeForEvent } = await import("@/lib/kernel/signal-routing")
        const route = routeForEvent("video_generation_requested", {
          listingId: row?.listing_id ?? null,
          contactId: row?.contact_id ?? null,
          kind: row ? resolveVideoKind(row) : null,
        })
        if (route?.to) {
          await publishManagerSignal({
            brokerageId: params.brokerageId,
            fromManager: route.from,
            toManager:   route.to,
            signalType:  "video_generation_requested",
            message:     "A video generation was requested.",
            entityType:  params.entityType,
            entityId:    params.entityId,
            payload:     { kind: row ? resolveVideoKind(row) : null, listing_id: row?.listing_id ?? null, contact_id: row?.contact_id ?? null, route_reason: route.reason },
          }, svc)
        }
      } catch { /* best-effort */ }
    }

    // 18 — a video finished generating (two emitters: app/api/cron/poll-did-videos,
    // app/api/cron/listing-promo-hybrid-composite). Owner ruling (wave 51): same
    // reassignment as #17 — FROM Asset Manager, never data_steward. UNLIKE #17, the
    // completed-side routing decision is NOT a flat pair: it is kind-aware and sometimes
    // multi-target (organic distribution always, paid promotion for promotable kinds, or a
    // gated 1:1 lead/contact outreach email, or a compliance-failure escalation) — that
    // branching is ALREADY BUILT in publishVideoCoordinationSignals
    // (lib/kernel/video-coordination.ts), which poll-did-videos already calls directly for
    // its own completions. Re-publishing a flattened "asset_manager -> campaign_orchestrator"
    // stand-in here would be a second, cruder spelling of the same decision (§6) — orphan
    // doctrine §1.3, the functionality already lives elsewhere — so this reader DELEGATES to
    // the same publisher instead. That also makes it the ONLY coordination call for
    // listing-promo-hybrid-composite; for poll-did-videos it is a harmless idempotent
    // re-invocation (publishManagerSignal's own (toManager, signalType, entityId) dedupe,
    // reused inside the coordinator).
    //
    // TOMBSTONE (D-quindecies, kernel-event census tranche 7, 2026-09-10): lib/events/
    // event-helpers.ts's logVideoGenerated used to be this event's THIRD emitter, firing
    // VIDEO_GENERATION_COMPLETED for a plain SCRIPT insert into video_scripts_library — an
    // id this coordinator's `.from("ai_video_projects").eq("id", …)` lookup never matched,
    // so it silently no-opped every time. RENAMED to logScriptGenerated, which now emits
    // KernelEvent.SCRIPT_GENERATED instead (its own D-terdecies reader below, already
    // HANDLED by SIGNAL_HANDLERS["campaign_orchestrator:script_generated"]) — SURVIVOR:
    // that existing SCRIPT_GENERATED pipeline, not a second VIDEO_GENERATION_COMPLETED
    // emitter. See lib/events/event-helpers.ts logScriptGenerated for the full account.
    if (params.event === KernelEvent.VIDEO_GENERATION_COMPLETED) {
      try {
        const { publishVideoCoordinationSignals } = await import("@/lib/kernel/video-coordination")
        await publishVideoCoordinationSignals(params.entityId, svc)
      } catch { /* best-effort */ }
    }

    // 19 — a marketing campaign was created in draft (app/actions/marketing-studio.ts,
    // entityType "marketing_campaign" — nothing to act on until it launches).
    if (params.event === KernelEvent.MARKETING_CAMPAIGN_CREATED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "campaign_orchestrator",
          toManager:   "data_steward",
          signalType:  "marketing_campaign_created",
          message:     "A marketing campaign was created.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 20 — a marketing campaign LAUNCHED (lib/marketing/campaign-publisher.ts, entityType
    // "marketing_campaign" — an organic channel campaign: newsletter/email/sms/direct_mail/
    // social/blog/podcast/video; paid ad spend is the separate AD_CAMPAIGN_LAUNCHED event, not
    // this one).
    if (params.event === KernelEvent.MARKETING_CAMPAIGN_LAUNCHED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "campaign_orchestrator",
          toManager:   "data_steward",
          signalType:  "marketing_campaign_launched",
          message:     "A marketing campaign launched.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          payload:     params.metadata ?? {},
        }, svc)
      } catch { /* best-effort */ }
    }
  }

  // (D-quaterdecies) CROSS-MANAGER SIGNALS — kernel-event census round 8 (2026-09-10, tranche
  // 6, scripts/kernel-event-census-z1.ts). TWENTY more KernelEvent members classified "emitted
  // only" in the content/campaign/onboarding lanes: a real emitter fires each (verified against
  // its call site below), lifecycle_events records it, but nothing downstream ever reacted. Same
  // ruling as D-octies through D-terdecies (CLAUDE.md §1.2 + the owner's "every capability
  // should run autonomously"): each publishes a manager_signals row addressed to the manager
  // whose domain should act on it. Routed per the wave-50/51 rulings: FROM is the manager that
  // OWNS the moment (never a default data_steward stamp) — campaign_orchestrator for the
  // social/blog/email/direct-mail/listing-tier content lane, ads_manager for competitor ad
  // monitoring, asset_manager for the video/repurpose lane, listing_concierge for the listing-
  // tier moment, recruiting_manager for onboarding (brand setup + training + tech-stack
  // integration connect — both connect call sites redirect through the onboarding wizard),
  // compliance_officer for the final-compliance defer branch. NEVER marketing_agent — retired onto
  // campaign_orchestrator/ads_manager this wave (lane IA). ELEVEN are HANDLED — a real
  // SIGNAL_HANDLERS consumer (lib/kernel/manager-signals.ts) proposes a gated notification to
  // the responsible human/seat through the same primitives the rest of this file uses — never an
  // outbound send, never spend. newsletter_send_deferred branches EXPLICITLY on its own `reason`
  // field (video-pending / final-compliance-blocked / other, left open) per the wave-50 "branch
  // where an event has multiple use cases" ruling. The rest are feed_only, same shape as most of
  // D-octies through D-terdecies. Every block is best-effort and independently caught.
  if (params.brokerageId) {
    // ── HANDLED — a real SIGNAL_HANDLERS consumer proposes a gated deliverable ──

    // 1 — an agent shared an EXISTING social post (app/actions/social-share.ts, entityType
    // "agent_social_share", entityId agent_social_shares.id). HANDLED — Campaign Orchestrator
    // hands it to Listing Concierge, whose handler resolves whether the shared post promotes an
    // in-house listing (agent_social_shares → social_posts → listings, since this emitter
    // forwards no metadata) and notifies that listing's own agent; no-op otherwise.
    if (params.event === KernelEvent.SOCIAL_POST_SHARED_BY_AGENT) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "campaign_orchestrator",
          toManager:   "listing_concierge",
          signalType:  "social_post_shared_by_agent",
          message:     "An agent shared a social post.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 2 — the competitor/ad monitor flagged a HIGH-severity competitor content trend
    // (lib/ads/ad-monitor.ts, entityType "ad_insight", entityId trend_alerts.id). HANDLED — Ads
    // Manager (owns competitor ad monitoring) hands it to Campaign Orchestrator, which notifies
    // broker/admin before the next campaign is planned.
    if (params.event === KernelEvent.COMPETITOR_CONTENT_ALERTED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "ads_manager",
          toManager:   "campaign_orchestrator",
          signalType:  "competitor_content_alerted",
          message:     "A high-severity competitor content trend was detected.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 3 — an AI blog post finished generating (app/actions/blog.ts generateBlogPost, entityType
    // "blog_post"). HANDLED — Campaign Orchestrator hands it to Compliance Officer for a
    // fair-housing/compliance pass before it publishes (CLAUDE.md §5 compliance-first content).
    if (params.event === KernelEvent.BLOG_POST_GENERATED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "campaign_orchestrator",
          toManager:   "compliance_officer",
          signalType:  "blog_post_generated",
          message:     "An AI blog post finished generating.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 4 — a newsletter send was DEFERRED (app/api/cron/publish-newsletters deferCampaign,
    // entityType "newsletter_campaign", metadata.reason forwarded by this emitter). Branches
    // EXPLICITLY on the reason prefix: a video-pending defer is owned by Asset Manager (the
    // video render), a final-compliance defer by Compliance Officer (the gate) — both HANDED to
    // Campaign Orchestrator (the campaign owner), whose handler notifies the campaign's agent.
    // Any other reason (broadcast_cap / sections_missing / seo_score_low) is content mechanics
    // Campaign Orchestrator already owns and the cron itself retries — left open rather than
    // guessing a second manager (CLAUDE.md §1 "unresolved beats a guess").
    if (params.event === KernelEvent.NEWSLETTER_SEND_DEFERRED) {
      try {
        const reason = (params.metadata?.reason as string | undefined) ?? ""
        if (reason.startsWith("video_")) {
          await publishManagerSignal({
            brokerageId: params.brokerageId,
            fromManager: "asset_manager",
            toManager:   "campaign_orchestrator",
            signalType:  "newsletter_deferred_video_pending",
            message:     "A newsletter send was deferred waiting on a video render.",
            entityType:  params.entityType,
            entityId:    params.entityId,
            payload:     params.metadata ?? {},
          }, svc)
        } else if (reason.startsWith("final_compliance")) {
          await publishManagerSignal({
            brokerageId: params.brokerageId,
            fromManager: "compliance_officer",
            toManager:   "campaign_orchestrator",
            signalType:  "newsletter_deferred_compliance_blocked",
            message:     "A newsletter send was deferred by the final compliance gate.",
            entityType:  params.entityType,
            entityId:    params.entityId,
            payload:     params.metadata ?? {},
          }, svc)
        }
      } catch { /* best-effort */ }
    }

    // 5 — a new email campaign was created, pending brand-compliance approval
    // (app/actions/email-campaigns.ts / lib/kernel/marketing.ts, approval_status='pending',
    // brand_compliance_passed=false). HANDLED — Campaign Orchestrator hands the pending review
    // to Compliance Officer.
    if (params.event === KernelEvent.EMAIL_CAMPAIGN_CREATED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "campaign_orchestrator",
          toManager:   "compliance_officer",
          signalType:  "email_campaign_created",
          message:     "A new email campaign awaits brand-compliance approval.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 6 — a direct-mail campaign actually SENT (app/actions/direct-mail.ts, entityType
    // "direct_mail_campaign" — real per-piece spend incurred). HANDLED — Campaign Orchestrator
    // hands the spend to Finance Manager (BROKERAGE_FINANCE_ADMIN_USER_TYPES seats) to record.
    if (params.event === KernelEvent.DIRECT_MAIL_SENT) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "campaign_orchestrator",
          toManager:   "finance_manager",
          signalType:  "direct_mail_sent",
          message:     "A direct-mail campaign was sent.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 7 — a listing was assigned a marketing TIER + budget (lib/listings/tier-assigner.ts,
    // entityType "listing"). HANDLED — Listing Concierge hands it to Campaign Orchestrator,
    // which notifies the listing's own agent to plan the campaign to that budget.
    if (params.event === KernelEvent.LISTING_TIER_ASSIGNED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "listing_concierge",
          toManager:   "campaign_orchestrator",
          signalType:  "listing_tier_assigned",
          message:     "A listing's marketing tier and budget were assigned.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 8 — an agent completed brand voice/identity SETUP during onboarding
    // (app/actions/onboarding/brand.ts, entityType "brokerage_brand_settings", entityId is the
    // brokerage — not a specific agent). HANDLED — Recruiting Manager (owns onboarding) hands it
    // to Campaign Orchestrator, which notifies broker/admin the agent is ready for personalized
    // campaign content.
    if (params.event === KernelEvent.BRAND_SETUP_COMPLETED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "recruiting_manager",
          toManager:   "campaign_orchestrator",
          signalType:  "brand_setup_completed",
          message:     "An agent completed brand setup.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 9 — a new external INTEGRATION was connected (app/api/integrations/oauth/[provider]/
    // route.ts — its own callback redirects back to /dashboard/onboarding/tech-stack, so BOTH
    // call sites are the onboarding tech-stack step, not a generic settings action — + app/
    // actions/onboarding/tech-stack.ts, entityId the brokerage). HANDLED — Recruiting Manager
    // (owns onboarding) hands it to Compliance Officer to review for data-sharing implications.
    if (params.event === KernelEvent.INTEGRATION_CONNECTED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "recruiting_manager",
          toManager:   "compliance_officer",
          signalType:  "integration_connected",
          message:     "A new external integration was connected.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 10 — an agent watched their FIRST required onboarding TRAINING video (course enrollment,
    // app/actions/onboarding/training.ts markVideoStarted, entityType "agent", entityId
    // agents.id — distinct from the wave-49 HANDLED course-COMPLETED moment). HANDLED —
    // Recruiting Manager (owns onboarding) hands the audit-trail entry to Compliance Officer.
    if (params.event === KernelEvent.TRAINING_COURSE_ENROLLED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "recruiting_manager",
          toManager:   "compliance_officer",
          signalType:  "training_course_enrolled",
          message:     "An agent enrolled in required onboarding training.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // ── feed_only from here — visibility for the owning manager, same shape as most of
    // D-octies through D-terdecies. No automated consumer by design (see each `what` in
    // signal-registry.ts).

    // 11 — a social post was SCHEDULED (app/actions/social-media-automation.ts, entityType
    // "social_post").
    if (params.event === KernelEvent.SOCIAL_POST_SCHEDULED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "campaign_orchestrator",
          toManager:   "asset_manager",
          signalType:  "social_post_scheduled",
          message:     "A social post was scheduled.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 12 — a scheduled social post actually PUBLISHED (app/api/cron/publish-social-posts,
    // app/actions/ai-content-generation.tsx, entityType "social_post").
    if (params.event === KernelEvent.SOCIAL_POST_PUBLISHED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "campaign_orchestrator",
          toManager:   "asset_manager",
          signalType:  "social_post_published",
          message:     "A social post published.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 13 — the AI content-performance predictor scored a piece of content pre-publish
    // (lib/content/performance-predictor.ts, entityType "content_performance_predictions").
    if (params.event === KernelEvent.CONTENT_PERFORMANCE_PREDICTED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "campaign_orchestrator",
          toManager:   "asset_manager",
          signalType:  "content_performance_predicted",
          message:     "Content performance was predicted.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 14 — a blog post PUBLISHED (app/actions/blog.ts updateBlogPost, entityType "blog_post").
    if (params.event === KernelEvent.BLOG_POST_PUBLISHED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "campaign_orchestrator",
          toManager:   "asset_manager",
          signalType:  "blog_post_published",
          message:     "A blog post published.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 15 — an email campaign was SENT (app/actions/ai-content-generation.tsx,
    // lib/marketing/email-campaign-sender.ts).
    if (params.event === KernelEvent.EMAIL_CAMPAIGN_SENT) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "campaign_orchestrator",
          toManager:   "asset_manager",
          signalType:  "email_campaign_sent",
          message:     "An email campaign was sent.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 16 — a direct-mail campaign was CREATED/submitted (app/actions/direct-mail.ts,
    // lib/kernel/marketing.ts, entityType "direct_mail_campaign" — the design/creative stage,
    // distinct from the HANDLED direct_mail_sent spend moment above).
    if (params.event === KernelEvent.DIRECT_MAIL_CAMPAIGN_CREATED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "campaign_orchestrator",
          toManager:   "asset_manager",
          signalType:  "direct_mail_campaign_created",
          message:     "A direct-mail campaign was created.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 17 — an Omni-Presence repurpose pipeline run STARTED (lib/repurpose/actions.ts, entityType
    // "repurpose_pipeline" — paired with the wave-49 HANDLED omnipresence_pipeline_completed).
    if (params.event === KernelEvent.OMNIPRESENCE_PIPELINE_STARTED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "asset_manager",
          toManager:   "campaign_orchestrator",
          signalType:  "omnipresence_pipeline_started",
          message:     "An Omni-Presence repurpose pipeline started.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 18 — a QR code was linked to a marketing asset (lib/marketing/qr-asset-linker.ts,
    // entityType "marketing_asset").
    if (params.event === KernelEvent.QR_ATTACHED_TO_ASSET) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "asset_manager",
          toManager:   "campaign_orchestrator",
          signalType:  "qr_attached_to_asset",
          message:     "A QR code was linked to a marketing asset.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 19 — an agent STARTED a required-onboarding training video (app/actions/onboarding/
    // training.ts, entityType "training_video" — video-level, distinct from the HANDLED
    // course-level training_course_enrolled above).
    if (params.event === KernelEvent.TRAINING_VIDEO_STARTED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "recruiting_manager",
          toManager:   "compliance_officer",
          signalType:  "training_video_started",
          message:     "An agent started a required onboarding training video.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 20 — an agent COMPLETED a single required-onboarding training video (app/api/onboarding/
    // training/progress/route.ts, entityType "training_video" — video-level, distinct from the
    // wave-49 HANDLED course-level training_course_completed).
    if (params.event === KernelEvent.TRAINING_VIDEO_COMPLETED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "recruiting_manager",
          toManager:   "compliance_officer",
          signalType:  "training_video_completed",
          message:     "An agent completed a required onboarding training video.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }
  }

  // (D-quindecies) CROSS-MANAGER SIGNALS — kernel-event census round 9 (2026-09-10, tranche
  // 7, scripts/kernel-event-census-z1.ts). TWENTY more KernelEvent members classified
  // "emitted only" in the offer/wire-fraud/ISA-cadence/onboarding-intelligence/multi-agent/
  // market lanes. ONE is HANDLED with a real SIGNAL_HANDLERS consumer (a gated seller
  // message); the rest are feed_only visibility, same shape as most of D-octies through
  // D-quaterdecies. Routed per the wave-50/51/52 rulings: FROM is the manager that OWNS the
  // moment (never a default data_steward stamp — data_steward appears below ONLY for
  // genuine data-quality/ledger moments: an AI-extraction pipeline, a record-type
  // transition, a raw data refresh, an automated pattern-detection scan), NEVER
  // marketing_agent. Every literal pair matches its lib/kernel/signal-routing.ts
  // STATIC_ROUTES entry exactly (scripts/manager-routing-simulator.ts §12); the one
  // multi-use-case reader (behavioral_pattern_detected) branches explicitly on the
  // detector's own entity_type field, declared on BRANCHING_EVENTS. Every block is
  // best-effort and independently caught; publishManagerSignal's own (toManager,
  // signalType, entityId) dedupe makes a retried/re-emitted event never double an inbox.
  if (params.brokerageId) {
    // ── HANDLED — a real SIGNAL_HANDLERS consumer proposes a gated deliverable ──

    // 1 — an AI net-sheet comparison finished ranking multiple offers on an in-house listing
    // (lib/offers/offer-analyzer.ts analyzeAndCompareOffers, entityType
    // "listing_stage_machine", entityId the listings.id — same convention D-terdecies #1
    // uses). Distinct from the extraction-triggered offers_compare_handoff (published
    // directly by lib/offers/offer-extractor.ts): this is the finished COMPARISON itself.
    // HANDLED — Listing Concierge (owns the seller-side listing decision) hands it to
    // Campaign Orchestrator, which proposes a gated seller message sharing the ranked
    // comparison, mirroring cma_generated's shape exactly.
    if (params.event === KernelEvent.OFFER_COMPARISON_GENERATED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "listing_concierge",
          toManager:   "campaign_orchestrator",
          signalType:  "offer_comparison_generated",
          message:     "An AI offer comparison finished ranking multiple offers.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // ── feed_only from here — visibility for the owning manager, same shape as most of
    // D-octies through D-quaterdecies. No automated consumer by design (see each `what` in
    // signal-registry.ts).

    // 2 — an offer document finished AI extraction (lib/offers/offer-extractor.ts
    // extractOfferFromPdf, entityType "offer", entityId the offers.id). Data Steward (the
    // AI-extraction/parse pipeline owner, same class as contact_enrichment_queued) hands the
    // parse-complete moment to Listing Concierge — distinct from offers_compare_handoff
    // (already published directly by the same function when a listing is tied), which is an
    // ACTION proposal ("run the comparison"), not this raw completion notice.
    if (params.event === KernelEvent.OFFER_AI_EXTRACTED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "data_steward",
          toManager:   "listing_concierge",
          signalType:  "offer_ai_extracted",
          message:     "An offer document finished AI extraction.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 3 — the Wire-Fraud Sentinel flagged a real risk on a closing wire (app/api/cron/
    // wire-fraud-sentinel, entityType "document"/"transaction_document", entityId the
    // document id, contactId the endangered buyer). lib/wire-fraud/wire-fraud-runner.ts
    // already fires a CRITICAL notification to the agent + its own deal_coordinator ->
    // campaign_orchestrator "wire_fraud_risk" bus signal in the SAME call — this is a
    // SECOND, distinct line: Deal Coordinator hands the regulatory exposure to Compliance
    // Officer's audit trail, beside the immediate agent alert.
    if (params.event === KernelEvent.WIRE_FRAUD_RISK_DETECTED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "deal_coordinator",
          toManager:   "compliance_officer",
          signalType:  "wire_fraud_compliance_flag",
          message:     "A wire-fraud risk was detected on a closing — verify by phone before any funds move.",
          entityType:  params.entityType,
          entityId:    params.entityId,
          contactId:   params.contactId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 4 — a lead was converted to a contact on the AUTOMATIC lead-assignment lane
    // (lib/kernel/lead-acquisition-handlers.ts handleLeadAssigned, entityType "lead",
    // entityId the leadId). The SAME function already calls deliverConversionWelcome
    // synchronously later in its own body (the ONE welcome path, CLAUDE.md wave-51 ruling)
    // and LEAD_ASSIGNED (fired moments earlier in this same call) already notifies AI ISA to
    // nurture the new contact — so this is a THIRD, distinct data point: Data Steward (a
    // record-type-transition moment, same class as contact_dedup_merged) tells Sphere of
    // Influence a lead became a contact, in case it becomes a future lifetime relationship.
    // Deliberately a FRESH signal_type, not the TOMBSTONED "lead_converted_to_contact"
    // (signal-registry.ts) — that one was retired because its handler duplicated the welcome
    // that already runs synchronously; this is feed-only visibility with no handler, so it
    // cannot repeat that defect.
    if (params.event === KernelEvent.LEAD_CONVERTED_TO_CONTACT) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "data_steward",
          toManager:   "sphere_of_influence",
          signalType:  "lead_conversion_recorded",
          message:     "A lead was converted to a contact.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 5 — the AI ISA's ghost-reengagement loop actually SENT a fresh outreach touch on a
    // ghosted lead (lib/ai-isa/ghost-reengagement.ts, entityType "lead" — despite the name,
    // this fires per SEND, not per detection). AI ISA's own cadence-loop visibility, beside
    // the sequence-engine's isa_outreach_sent (a different track).
    if (params.event === KernelEvent.GHOST_LEAD_DETECTED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "ai_isa",
          toManager:   "data_steward",
          signalType:  "ghost_lead_outreach_sent",
          message:     "AI ISA sent a fresh ghost-reengagement outreach touch.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 6 — a ghosted lead's cadence RESUMED to active after a seasonal downshift
    // (lib/ai-isa/ghost-reengagement.ts, entityType "lead").
    if (params.event === KernelEvent.REENGAGEMENT_STARTED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "ai_isa",
          toManager:   "data_steward",
          signalType:  "lead_cadence_resumed",
          message:     "A ghosted lead's reengagement cadence resumed to active.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 7 — the ghost-reengagement loop STOPPED for a lead (opted out / replied / non-handoff
    // exhaustion — lib/ai-isa/ghost-reengagement.ts, entityType "lead"). The year+
    // handed-to-sphere case is a SEPARATE, already-HANDLED long_horizon_nurture_handoff
    // published directly by the same branch; this covers every other stop reason.
    if (params.event === KernelEvent.REENGAGEMENT_COMPLETED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "ai_isa",
          toManager:   "data_steward",
          signalType:  "lead_cadence_stopped",
          message:     "A lead's ghost-reengagement cadence stopped.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 8 — an agent asked the onboarding setup assistant a question (app/api/onboarding/
    // assistant/route.ts, entityType "agent"). Recruiting Manager (owns onboarding) hands the
    // raw query moment to Data Steward, beside the HANDLED setup_assistant_escalated case
    // that covers only the questions the assistant could not answer.
    if (params.event === KernelEvent.SETUP_ASSISTANT_QUERY_MADE) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "recruiting_manager",
          toManager:   "data_steward",
          signalType:  "setup_assistant_query_made",
          message:     "An agent asked the onboarding setup assistant a question.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 9 — an agent earned an onboarding certification (lib/onboarding/certification-engine.ts,
    // entityType "agent_certification"). The SAME function already publishes the marketing
    // handoff "certification_issued" (recruiting_manager -> campaign_orchestrator) in this
    // same call; this is the DISTINCT compliance/training-audit-trail line, mirroring
    // training_course_completed's own recruiting_manager -> compliance_officer shape.
    if (params.event === KernelEvent.CERTIFICATION_AWARDED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "recruiting_manager",
          toManager:   "compliance_officer",
          signalType:  "certification_awarded",
          message:     "An agent earned an onboarding certification.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 10 — a conversation message's intent was AI-classified (lib/intelligence/
    // intent-classifier.ts, entityType "conversation"). AI ISA's own visibility; urgent
    // intents (unsubscribe/ready_to_offer) already raise their own smart_assistant_
    // suggestions in the same call.
    if (params.event === KernelEvent.INTENT_CLASSIFIED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "ai_isa",
          toManager:   "data_steward",
          signalType:  "intent_classified",
          message:     "A conversation message's intent was classified.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 11 — a knowledge-base article finished embedding and is now searchable
    // (lib/intelligence/kb-search.ts embedAndStore, entityType "kb_article"). Recruiting
    // Manager (owns the onboarding KB content) hands the pipeline-complete moment to Data
    // Steward, beside setup_assistant_escalated's own gap-finding line.
    if (params.event === KernelEvent.KB_ARTICLE_EMBEDDED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "recruiting_manager",
          toManager:   "data_steward",
          signalType:  "kb_article_embedded",
          message:     "A knowledge-base article finished embedding.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 12 — a conversation's AI memory/context summary was recomputed (lib/intelligence/
    // conversation-insights.ts, entityType "conversation"). AI ISA's own visibility trail.
    if (params.event === KernelEvent.MEMORY_CONTEXT_UPDATED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "ai_isa",
          toManager:   "data_steward",
          signalType:  "memory_context_updated",
          message:     "A conversation's AI memory context was recomputed.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 13-17 — the internal multi-agent dispatch router (lib/intelligence/multi-agent-router.ts,
    // agent_state_machine) is an OPERATIONS mechanism that routes lead/contact/transaction/
    // showing/task work to specialist AI capabilities — no single customer-facing manager owns
    // it, so FROM Cron Manager (the operations seat), mirroring voice_command_dispatched's own
    // "carried onto the bus by the Cron Manager" precedent. signal_types are renamed off
    // "handoff"/"reengage"-matching words so classifyCoordination reads them as "update"
    // (feed-only, no silent-drop risk under signal-integrity guard 6).
    if (params.event === KernelEvent.AGENT_SESSION_STARTED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "cron_manager",
          toManager:   "data_steward",
          signalType:  "agent_session_started",
          message:     "An internal AI agent session started.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }
    if (params.event === KernelEvent.AGENT_TASK_DISPATCHED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "cron_manager",
          toManager:   "data_steward",
          signalType:  "agent_task_dispatched",
          message:     "An internal AI agent was dispatched a task.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }
    if (params.event === KernelEvent.AGENT_HANDOFF_INITIATED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "cron_manager",
          toManager:   "data_steward",
          signalType:  "ai_agent_relay_started",
          message:     "An internal AI agent relay started.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }
    if (params.event === KernelEvent.AGENT_HANDOFF_COMPLETED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "cron_manager",
          toManager:   "data_steward",
          signalType:  "ai_agent_relay_completed",
          message:     "An internal AI agent relay completed.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }
    if (params.event === KernelEvent.AGENT_SESSION_ENDED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "cron_manager",
          toManager:   "data_steward",
          signalType:  "agent_session_ended",
          message:     "An internal AI agent session ended.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 18 — an AI market insight (narrative headline/summary/buyer-seller indicators) finished
    // generating for an area (lib/intelligence/market-insight-generator.ts generateMarketInsight,
    // entityType "market_insights"). Listing Concierge (pricing-strategy owner) hands the
    // marketing-content artifact to Campaign Orchestrator, mirroring neighborhood_report_generated.
    if (params.event === KernelEvent.MARKET_INSIGHT_GENERATED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "listing_concierge",
          toManager:   "campaign_orchestrator",
          signalType:  "market_insight_generated",
          message:     "An AI market insight finished generating.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 19 — raw market data was refreshed for an area (lib/intelligence/market-insight-
    // generator.ts, entityType "market_data", entityId the market area). Data Steward (a
    // data-ingestion moment, same class as system_sync_completed) hands the fresh feed to
    // Listing Concierge, beside price_alert_triggered's own per-listing alert.
    if (params.event === KernelEvent.MARKET_DATA_REFRESHED) {
      try {
        await publishManagerSignal({
          brokerageId: params.brokerageId,
          fromManager: "data_steward",
          toManager:   "listing_concierge",
          signalType:  "market_data_refreshed",
          message:     "Fresh market data landed for an area.",
          entityType:  params.entityType,
          entityId:    params.entityId,
        }, svc)
      } catch { /* best-effort */ }
    }

    // 20 — the AI behavioral-pattern detector flagged a buyer/seller/negotiation pattern
    // (lib/intelligence/pattern-detector.ts, entityType "buyer" | "seller" | "negotiation" —
    // the detector's OWN field, no DB lookup needed). BRANCHING_EVENTS
    // (lib/kernel/signal-routing.ts): Data Steward (the pattern-detection scan owner, same
    // class as deal_health_score_updated/listing_health_score_updated/buyer_fatigue_detected)
    // hands each detection to the side-appropriate manager. The agent is already notified
    // directly by emitKernelEvent's own reactor fan-out + a smart_assistant_suggestions row
    // in the same call, so this is feed-only cross-manager visibility, never a second alert.
    if (params.event === KernelEvent.BEHAVIORAL_PATTERN_DETECTED) {
      try {
        const toManager: ManagerKey | null =
          params.entityType === "buyer" ? "shopping_agent" :
          params.entityType === "seller" ? "listing_concierge" :
          params.entityType === "negotiation" ? "deal_coordinator" : null
        if (toManager) {
          await publishManagerSignal({
            brokerageId: params.brokerageId,
            fromManager: "data_steward",
            toManager,
            signalType:  "behavioral_pattern_detected",
            message:     "The AI behavioral-pattern detector flagged a pattern.",
            entityType:  params.entityType,
            entityId:    params.entityId,
          }, svc)
        }
      } catch { /* best-effort */ }
    }

    // (D-sedecies) CROSS-MANAGER SIGNALS — kernel-event census round 10 (2026-09-10, tranche 8,
    // FINAL tranche, scripts/kernel-event-census-z1.ts). TWENTY-EIGHT more KernelEvent members
    // classified "emitted only" in the AI-learning-loop/gamification/portal-engagement/wealth/
    // vendor-bench/accounting/offer-negotiation lanes — the LAST remaining "emitted only" events
    // whose emitter is not a frozen scraping file (CONTACT_ENRICHMENT_COMPLETED's only emitter is
    // lib/lead-pipeline/enrichment-orchestrator.ts, inside the frozen scraping set — left
    // untouched, "unresolved — frozen"). ONE is HANDLED with a real SIGNAL_HANDLERS consumer (a
    // gated social-proof post); the rest are feed_only visibility, same shape as D-octies through
    // D-quindecies. Routed per the wave-50/51/52 rulings: FROM is the manager that OWNS the moment
    // (never a default data_steward stamp — data_steward appears below ONLY for genuine
    // data-quality/ledger moments: an AI-prediction/feedback ledger write, a wealth-signal scan, a
    // portal engagement/view-tracking write, a vendor bench/roster intake or assignment moment, a
    // sync-run ledger entry), NEVER marketing_agent (retired this wave). Every literal pair matches
    // its lib/kernel/signal-routing.ts STATIC_ROUTES entry exactly (scripts/manager-routing-
    // simulator.ts §12); the five multi-use-case readers (prediction_created, portal_accessed,
    // portal_module_viewed, client_portal_message_sent, portal_education_viewed) branch explicitly
    // on the contact's contact_type (or, for portal_module_viewed, the emitter's own entityType —
    // "contact" vs "vendor_job", no DB lookup needed) and are declared on BRANCHING_EVENTS. Every
    // block is best-effort and independently caught; publishManagerSignal's own (toManager,
    // signalType, entityId) dedupe makes a retried/re-emitted event never double an inbox.

    // ── HANDLED — a real SIGNAL_HANDLERS consumer proposes a gated deliverable ──

    // 1 — an agent earned a gamification badge (app/actions/gamification.ts:237). The agent is
      // already notified directly in the SAME call (a `notifications` insert just above this
      // emit) — this is the DISTINCT cross-manager line. HANDLED — Recruiting Manager (owns
      // agent_badges/gamification, lib/kernel/manager-registry.ts:1767) hands the achievement to
      // Campaign Orchestrator (content/social owner), which proposes a gated "congrats on your
      // badge" social-proof post fronted by the agent — the exact shape certification_issued
      // already established for the sibling onboarding-achievement moment.
      if (params.event === KernelEvent.GAMIFICATION_BADGE_AWARDED) {
        try {
          const meta = (params.metadata as { agent_id?: string | null; badge_name?: string | null; badge_tier?: string | null } | null | undefined) ?? {}
          await publishManagerSignal({
            brokerageId: params.brokerageId,
            fromManager: "recruiting_manager",
            toManager:   "campaign_orchestrator",
            signalType:  "gamification_badge_awarded",
            message:     "An agent earned a gamification badge.",
            entityType:  params.entityType,
            entityId:    params.entityId,
            payload:     { agent_id: meta.agent_id ?? null, badge_name: meta.badge_name ?? null, badge_tier: meta.badge_tier ?? null },
          }, svc)
        } catch { /* best-effort */ }
      }

      // ── feed_only from here — visibility for the owning manager, same shape as most of
      // D-octies through D-quindecies. No automated consumer by design (see each `what` in
      // signal-registry.ts).

      // 2 — the AI behavioral-pattern scan produced a companion PREDICTION artifact on the SAME
      // call as its sibling BEHAVIORAL_PATTERN_DETECTED (lib/intelligence/pattern-detector.ts,
      // entityType "contact" | "listing" — fetchEntitySignals' own discriminator, no DB lookup
      // needed). Data Steward (the pattern-detection scan owner, same class as its sibling) hands
      // it to AI ISA (contact — feeds lead/contact nurture) or Listing Concierge (listing).
      if (params.event === KernelEvent.PREDICTION_CREATED) {
        try {
          const toManager: ManagerKey | null =
            params.entityType === "contact" ? "ai_isa" :
            params.entityType === "listing" ? "listing_concierge" : null
          if (toManager) {
            await publishManagerSignal({
              brokerageId: params.brokerageId,
              fromManager: "data_steward",
              toManager,
              signalType:  "prediction_created",
              message:     "The AI pattern detector recorded a new prediction.",
              entityType:  params.entityType,
              entityId:    params.entityId,
            }, svc)
          }
        } catch { /* best-effort */ }
      }

      // 3 — an agent confirmed whether a prior AI prediction was correct (app/actions/
      // pattern-actions.ts:209, via lib/intelligence/pattern-detector.ts recordPredictionOutcome,
      // entityType "prediction"). Data Steward (owns the prediction ledger, same family as #2)
      // hands the closed-loop outcome to Cron Manager — the ops seat that runs the weekly
      // ai-metrics/prompt-calibration crons this outcome ledger feeds.
      if (params.event === KernelEvent.PREDICTION_OUTCOME_RECORDED) {
        try {
          await publishManagerSignal({
            brokerageId: params.brokerageId,
            fromManager: "data_steward",
            toManager:   "cron_manager",
            signalType:  "prediction_outcome_recorded",
            message:     "An agent recorded the outcome of a prior AI prediction.",
            entityType:  params.entityType,
            entityId:    params.entityId,
          }, svc)
        } catch { /* best-effort */ }
      }

      // 4 — an agent rated an AI output thumbs up/down, across any AI source system (app/api/
      // intelligence/feedback/route.ts:99, entityType "ai_feedback_log"). No single
      // customer-facing manager owns this generic cross-system ledger write (daily_briefing /
      // coaching_report / market_insight / behavioral_pattern / smart_suggestion / isa_response /
      // content_generation / intent_classifier all funnel through this ONE endpoint) — Data
      // Steward (the feedback-ledger writer) hands it to Cron Manager, the same ops seat #3 uses.
      if (params.event === KernelEvent.AI_FEEDBACK_RECEIVED) {
        try {
          await publishManagerSignal({
            brokerageId: params.brokerageId,
            fromManager: "data_steward",
            toManager:   "cron_manager",
            signalType:  "ai_feedback_received",
            message:     "An agent rated an AI output.",
            entityType:  params.entityType,
            entityId:    params.entityId,
          }, svc)
        } catch { /* best-effort */ }
      }

      // 5 — the weekly AI-improvement-metrics cron finished computing approval rates
      // (lib/intelligence/feedback-aggregator.ts computeWeeklyMetrics, via app/api/cron/
      // weekly-ai-metrics, entityType "brokerage"). Cron Manager (the schedule owner) reports the
      // aggregate to Data Steward — mirrors daily_briefing_generated's own cron_manager ->
      // data_steward shape exactly.
      if (params.event === KernelEvent.AI_METRICS_COMPUTED) {
        try {
          await publishManagerSignal({
            brokerageId: params.brokerageId,
            fromManager: "cron_manager",
            toManager:   "data_steward",
            signalType:  "ai_metrics_computed",
            message:     "The weekly AI-improvement metrics finished computing.",
            entityType:  params.entityType,
            entityId:    params.entityId,
          }, svc)
        } catch { /* best-effort */ }
      }

      // 6 — the weekly prompt-calibration cron finished recalibrating underperforming AI systems
      // (lib/intelligence/prompt-calibrator.ts calibrateSystemPrompts, via app/api/cron/
      // prompt-calibration, entityType "prompt_calibration"). Same cron-ops shape as #5.
      if (params.event === KernelEvent.PROMPT_CALIBRATION_UPDATED) {
        try {
          await publishManagerSignal({
            brokerageId: params.brokerageId,
            fromManager: "cron_manager",
            toManager:   "data_steward",
            signalType:  "prompt_calibration_updated",
            message:     "The weekly prompt-calibration cron recalibrated an underperforming AI system.",
            entityType:  params.entityType,
            entityId:    params.entityId,
          }, svc)
        } catch { /* best-effort */ }
      }

      // 7 — a cron run completed successfully (lib/kernel/cron-logging.ts recordCronSuccess,
      // entityType "cron"). Cron Manager reports the run to Data Steward — mirrors the existing
      // cron_failed STATIC_ROUTES pair (cron_manager -> data_steward), the success counterpart.
      if (params.event === KernelEvent.CRON_COMPLETED_SUCCESS) {
        try {
          await publishManagerSignal({
            brokerageId: params.brokerageId,
            fromManager: "cron_manager",
            toManager:   "data_steward",
            signalType:  "cron_completed_success",
            message:     "A scheduled cron run completed successfully.",
            entityType:  params.entityType,
            entityId:    params.entityId,
          }, svc)
        } catch { /* best-effort */ }
      }

      // 8-9 — the equity-trigger wealth scan found a cash-out-equity milestone or a
      // rate-improvement refinance opportunity for a LIFETIME contact (lib/kernel/
      // equity-trigger.ts runEquityTrigger, via app/api/cron/equity-trigger, entityType
      // "contact"). Data Steward (the wealth-signal SCAN owner, same class as
      // deal_health_score_updated/buyer_fatigue_detected) hands each to Sphere of Influence
      // (owns lifetime/past-client relationships) — the agent-facing transparency_updates card +
      // portal-stream wealth.* translation already fire synchronously in the same call; this is
      // the cross-manager visibility line.
      if (params.event === KernelEvent.EQUITY_MILESTONE) {
        try {
          await publishManagerSignal({
            brokerageId: params.brokerageId,
            fromManager: "data_steward",
            toManager:   "sphere_of_influence",
            signalType:  "equity_milestone",
            message:     "A lifetime contact crossed a cash-out equity milestone.",
            entityType:  params.entityType,
            entityId:    params.entityId,
            contactId:   params.contactId ?? null,
            // wave 144 (lane 144Z): the scan's context rides the line the Sphere's handler answers (the responder's provenance).
            payload:     { transaction_id: ((params.metadata ?? {}) as Record<string, unknown>).transaction_id ?? null, quarter: ((params.metadata ?? {}) as Record<string, unknown>).quarter ?? null },
          }, svc)
        } catch { /* best-effort */ }
      }
      if (params.event === KernelEvent.REFINANCE_OPPORTUNITY) {
        try {
          await publishManagerSignal({
            brokerageId: params.brokerageId,
            fromManager: "data_steward",
            toManager:   "sphere_of_influence",
            signalType:  "refinance_opportunity",
            message:     "A lifetime contact has a rate-improvement refinance opportunity.",
            entityType:  params.entityType,
            entityId:    params.entityId,
            contactId:   params.contactId ?? null,
            // wave 144 (lane 144Z): the scan's context rides the line the Sphere's handler answers (the responder's provenance).
            payload:     { transaction_id: ((params.metadata ?? {}) as Record<string, unknown>).transaction_id ?? null, quarter: ((params.metadata ?? {}) as Record<string, unknown>).quarter ?? null },
          }, svc)
        } catch { /* best-effort */ }
      }
      // 8-9b — TOMBSTONE (wave 144, lane 144Z — CLAUDE.md §1.3, "one canonical path"): lane 144F's inline
      // respondToLifeChangeSignal call for EQUITY_MILESTONE / REFINANCE_OPPORTUNITY stood here, BESIDE the two bus lines above that
      // were declared feed-only — so the evaluation ran in the reactor while the registered managers' bus said nobody consumed them.
      // The two lines are now HANDLED: the Sphere Manager's registered handlers consume them and answer through the SAME responder —
      // survivor lib/kernel/manager-signals.ts SIGNAL_HANDLERS["sphere_of_influence:equity_milestone"] /
      // ["sphere_of_influence:refinance_opportunity"] (→ answerLifeChangeSignal → lib/ai-isa/followup-arbiter.ts
      // respondToLifeChangeSignal), with the scan's transaction / quarter carried on the payload above. One door, not two.

      // 10 — a contact accessed their client portal (lib/kernel/portal.ts logPortalAccess,
      // entityType "contact", generic across every portal kind). Data Steward (the portal-access
      // audit-log writer) hands it to the contact's own manager — Listing Concierge (seller) /
      // Shopping Agent (buyer); an unresolved/unset contact_type publishes nothing rather than
      // guessing (contacts.contact_type read once, one dynamic toManager, same shape as #23
      // AI_ISA_HANDOFF_TO_AGENT above).
      if (params.event === KernelEvent.PORTAL_ACCESSED) {
        try {
          let toManager: ManagerKey | null = null
          const contactId = params.contactId ?? params.entityId
          if (contactId) {
            const { data: c } = await svc
              .from("contacts").select("contact_type")
              .eq("id", contactId).eq("brokerage_id", params.brokerageId).maybeSingle()
            const contactType = (c as { contact_type?: string | null } | null)?.contact_type ?? null
            if (contactType === "seller") toManager = "listing_concierge"
            else if (contactType === "buyer") toManager = "shopping_agent"
          }
          if (toManager) {
            await publishManagerSignal({
              brokerageId: params.brokerageId,
              fromManager: "data_steward",
              toManager,
              signalType:  "portal_accessed",
              message:     "A contact accessed their client portal.",
              entityType:  params.entityType,
              entityId:    params.entityId,
              contactId:   contactId ?? null,
            }, svc)
          }
        } catch { /* best-effort */ }
      }

      // 11 — a portal module was viewed (app/actions/vendor-portal.ts addVendorJobNote,
      // entityType "vendor_job", AND app/actions/portal-seller.ts, entityType "contact" — the
      // ONLY two emitters). Data Steward (the portal-analytics writer, client_portal_activity /
      // vendor job notes) hands "contact" (a seller-portal module view) to Listing Concierge and
      // "vendor_job" (a vendor's own job-note module) to Deal Coordinator (owns the transaction
      // the vendor_job's booking is tied to). No DB lookup — the emitter's own entityType IS the
      // discriminator.
      if (params.event === KernelEvent.PORTAL_MODULE_VIEWED) {
        try {
          const toManager: ManagerKey | null =
            params.entityType === "contact" ? "listing_concierge" :
            params.entityType === "vendor_job" ? "deal_coordinator" : null
          if (toManager) {
            await publishManagerSignal({
              brokerageId: params.brokerageId,
              fromManager: "data_steward",
              toManager,
              signalType:  "portal_module_viewed",
              message:     "A portal module was viewed.",
              entityType:  params.entityType,
              entityId:    params.entityId,
            }, svc)
          }
        } catch { /* best-effort */ }
      }

      // 12 — a portal message was sent, either direction (app/actions/portal-messages.ts:232,
      // entityType "contact", metadata.direction). Data Steward (the portal-communication-log
      // writer) hands it to the contact's own manager, same branch shape as #10 — the correct
      // party is ALREADY notified directly (a `notifications` insert earlier in the same call);
      // this is cross-manager visibility only.
      if (params.event === KernelEvent.CLIENT_PORTAL_MESSAGE_SENT) {
        try {
          let toManager: ManagerKey | null = null
          const contactId = params.contactId ?? params.entityId
          if (contactId) {
            const { data: c } = await svc
              .from("contacts").select("contact_type")
              .eq("id", contactId).eq("brokerage_id", params.brokerageId).maybeSingle()
            const contactType = (c as { contact_type?: string | null } | null)?.contact_type ?? null
            if (contactType === "seller") toManager = "listing_concierge"
            else if (contactType === "buyer") toManager = "shopping_agent"
          }
          if (toManager) {
            await publishManagerSignal({
              brokerageId: params.brokerageId,
              fromManager: "data_steward",
              toManager,
              signalType:  "client_portal_message_sent",
              message:     "A portal message was sent between agent and client.",
              entityType:  params.entityType,
              entityId:    params.entityId,
              contactId:   contactId ?? null,
              payload:     params.metadata ?? {},
            }, svc)
          }
        } catch { /* best-effort */ }
      }

      // 13 — a lender-portal action updated a transaction's journey (app/actions/
      // lender-portal-actions.ts:356 flagLenderIssue, :411 updateLenderLoanStatus — the ONLY two
      // emitters, entityType "transaction"). Data Steward (the vendor/lender portal-action log,
      // same family as vendor_assigned_to_transaction) hands the update to Deal Coordinator, who
      // owns the transaction the lender is acting on.
      if (params.event === KernelEvent.JOURNEY_STAGE_UPDATED) {
        try {
          await publishManagerSignal({
            brokerageId: params.brokerageId,
            fromManager: "data_steward",
            toManager:   "deal_coordinator",
            signalType:  "journey_stage_updated",
            message:     "A lender-portal action updated a transaction's journey.",
            entityType:  params.entityType,
            entityId:    params.entityId,
            payload:     params.metadata ?? {},
          }, svc)
        } catch { /* best-effort */ }
      }

      // 14 — a contact viewed/completed a portal education lesson (app/actions/
      // portal-education.ts:296, entityType "contact"). Same branch shape as #10/#12 — Data
      // Steward (the portal-engagement writer) hands it to the contact's own manager.
      if (params.event === KernelEvent.PORTAL_EDUCATION_VIEWED) {
        try {
          let toManager: ManagerKey | null = null
          const contactId = params.contactId ?? params.entityId
          if (contactId) {
            const { data: c } = await svc
              .from("contacts").select("contact_type")
              .eq("id", contactId).eq("brokerage_id", params.brokerageId).maybeSingle()
            const contactType = (c as { contact_type?: string | null } | null)?.contact_type ?? null
            if (contactType === "seller") toManager = "listing_concierge"
            else if (contactType === "buyer") toManager = "shopping_agent"
          }
          if (toManager) {
            await publishManagerSignal({
              brokerageId: params.brokerageId,
              fromManager: "data_steward",
              toManager,
              signalType:  "portal_education_viewed",
              message:     "A contact viewed a portal education lesson.",
              entityType:  params.entityType,
              entityId:    params.entityId,
              contactId:   contactId ?? null,
            }, svc)
          }
        } catch { /* best-effort */ }
      }

      // 14b — WAVE 153 (lane 153R, owner B11): a client lesson was SENT (approveClientMessage emits it for a learning_module
      // message). The consumer writes the delivery RECEIPT onto the lesson's learning_assignment, so the lesson's engagement
      // (viewed_at / completed_at, PORTAL_EDUCATION_VIEWED above) is attributable to the delivery that caused it. A refused or
      // unmatched stamp is logged by name — never a silent success.
      if (params.event === KernelEvent.CLIENT_EDUCATION_DELIVERED) {
        try {
          const md = (params.metadata ?? {}) as { module_id?: string; agent_client_message_id?: string; channel?: string | null }
          const contactId = params.contactId ?? params.entityId
          if (contactId && md.module_id && md.agent_client_message_id) {
            const { stampEducationDelivered } = await import("@/lib/agents/education-delivery-producer")
            // WAVE 155 (155R17, G04): ONE ledger receipt for the stamp. No decision is taken HERE — the lesson was released by a
            // human approver (approveClientMessage emits this event only after that approval); the stamp records the delivery.
            // A refused claim keeps today's behavior (the stamp still runs, unreceipted).
            // WAVE 155 (lane 155R24, G04) — and ONE DECISION in front of it: the EXISTING autonomy gate (lib/managers/autonomy-gate.ts
            // autonomyDecision) over the platform's god switch and platform staff's per-tenant pause (both cached, fail-open by design)
            // — the 155R17 / 155R21 pattern. The human released the LESSON; the stamp is the reactor's own autonomous write. A held
            // decision stamps nothing and settles `skipped / autonomy_held` with the halt's reason (the staff bell is the fan-out's
            // and still rings — lib/kernel/notification-engine.ts).
            // runStamp is DEFINED first and RUN only by the receipt below, after the decision is taken (it reads eduDecision then).
            const eduBrokerageId = params.brokerageId, moduleId = md.module_id, messageId = md.agent_client_message_id
            let r: { ok: true; assignmentId: string } | { ok: false; error: string } = { ok: false, error: "not run" }
            const runStamp = async (): Promise<void> => { if (!eduDecision.allow) return; r = await stampEducationDelivered(svc, { brokerageId: eduBrokerageId, contactId, moduleId, messageId, channel: md.channel ?? null }) }
            const { autonomyDecision, loadTenantAutonomyHalt } = await import("@/lib/managers/autonomy-gate")
            const { loadPlatformHalt } = await import("@/lib/platform/platform-controls")
            const eduDecision = autonomyDecision({ managerKey: "recruiting_manager", effective: null, platformHalt: await loadPlatformHalt(svc as never), tenantHalt: await loadTenantAutonomyHalt(eduBrokerageId, svc as never) })
            const { withActionLedger } = await import("@/lib/kernel/action-ledger")
            await withActionLedger<void>({ brokerageId: eduBrokerageId, action: "education.delivery.stamp", actor: { type: "manager", managerKey: "recruiting_manager" }, subject: { type: "contact", id: contactId }, riskClass: "LOW_RISK_WRITE", systemSource: "event_reactor", detail: { module_id: moduleId, agent_client_message_id: messageId, autonomy: eduDecision.allow ? "allow" : "held" } }, runStamp, {
              settle: () => (!eduDecision.allow ? { status: "skipped", outcome: "autonomy_held", error: eduDecision.reason } : r.ok ? { status: "executed", outcome: "delivery_stamped" } : { status: "failed", outcome: "stamp_refused", error: r.error }),
              replay: (claim) => (claim.kind === "refused" ? runStamp() : undefined),
            }, { client: svc })
            if (!eduDecision.allow) console.warn(`[event-reactor] client_education_delivered stamp held (contact ${contactId}): ${eduDecision.reason ?? "autonomy halt"}`)
            else if (!r.ok) console.error(`[event-reactor] client_education_delivered receipt not stamped (contact ${contactId}, module ${md.module_id}): ${r.error}`)
          } else {
            console.error("[event-reactor] client_education_delivered carried no contact / module / message id — no receipt stamped")
          }
        } catch (e) { console.error("[event-reactor] client_education_delivered consumer threw:", (e as Error)?.message) }
      }

      // 15 — an agent published a response to a client review (lib/kernel/reputation.ts:536,
      // entityType "agent_review"). Sphere of Influence (owns reviews/reputation, the review_
      // received precedent) hands the published response to Campaign Orchestrator — a
      // response-to-a-review is content the marketing side can spotlight, the natural next step
      // after review_received's own data_steward -> sphere_of_influence intake line.
      if (params.event === KernelEvent.REVIEW_RESPONSE_PUBLISHED) {
        try {
          await publishManagerSignal({
            brokerageId: params.brokerageId,
            fromManager: "sphere_of_influence",
            toManager:   "campaign_orchestrator",
            signalType:  "review_response_published",
            message:     "An agent published a response to a client review.",
            entityType:  params.entityType,
            entityId:    params.entityId,
          }, svc)
        } catch { /* best-effort */ }
      }

      // 16-19 — vendor-bench roster maintenance (lib/kernel/vendors.ts: createVendor:439,
      // updateVendor:500, bookVendorForListing:573, attachVendorDeliverable:905, entityType
      // "vendor" | "vendor_booking"). Data Steward (the vendor-roster intake/assignment moment,
      // same family as vendor_assigned_to_transaction/business_card_uploaded) hands the bench
      // moment to Listing Concierge — the manager who draws on the vendor bench when booking
      // services for a listing.
      if (params.event === KernelEvent.VENDOR_RECORD_CREATED) {
        try {
          await publishManagerSignal({
            brokerageId: params.brokerageId,
            fromManager: "data_steward",
            toManager:   "listing_concierge",
            signalType:  "vendor_record_created",
            message:     "A new vendor was added to the bench.",
            entityType:  params.entityType,
            entityId:    params.entityId,
          }, svc)
        } catch { /* best-effort */ }
      }
      if (params.event === KernelEvent.VENDOR_RECORD_UPDATED) {
        try {
          await publishManagerSignal({
            brokerageId: params.brokerageId,
            fromManager: "data_steward",
            toManager:   "listing_concierge",
            signalType:  "vendor_record_updated",
            message:     "A vendor's bench record was updated.",
            entityType:  params.entityType,
            entityId:    params.entityId,
          }, svc)
        } catch { /* best-effort */ }
      }
      if (params.event === KernelEvent.VENDOR_ASSIGNED_TO_LISTING) {
        try {
          await publishManagerSignal({
            brokerageId: params.brokerageId,
            fromManager: "data_steward",
            toManager:   "listing_concierge",
            signalType:  "vendor_assigned_to_listing",
            message:     "A vendor was booked for a listing.",
            entityType:  params.entityType,
            entityId:    params.entityId,
          }, svc)
        } catch { /* best-effort */ }
      }
      if (params.event === KernelEvent.VENDOR_DELIVERABLE_ATTACHED) {
        try {
          await publishManagerSignal({
            brokerageId: params.brokerageId,
            fromManager: "data_steward",
            toManager:   "listing_concierge",
            signalType:  "vendor_deliverable_attached",
            message:     "A vendor attached a deliverable to a booking.",
            entityType:  params.entityType,
            entityId:    params.entityId,
          }, svc)
        } catch { /* best-effort */ }
      }

      // 20 — a brokerage admin deactivated an accounting/CRM integration (app/actions/
      // accounting-sync.ts:140, entityType "integration_credentials"). Finance Manager (owns
      // back-office integrations) hands the credential change to Data Steward — mirrors
      // subscription_cancelled's own finance_manager -> data_steward shape exactly.
      if (params.event === KernelEvent.INTEGRATION_DEACTIVATED) {
        try {
          await publishManagerSignal({
            brokerageId: params.brokerageId,
            fromManager: "finance_manager",
            toManager:   "data_steward",
            signalType:  "integration_deactivated",
            message:     "An accounting integration was deactivated.",
            entityType:  params.entityType,
            entityId:    params.entityId,
          }, svc)
        } catch { /* best-effort */ }
      }

      // 21 — an accounting sync run started or a sync error was retried (app/api/accounting/
      // sync/route.ts:76, app/actions/accounting-sync.ts:258, entityType "accounting_sync_log" |
      // "sync_errors"). Data Steward (the sync-run ledger writer) hands the start to Finance
      // Manager — the START counterpart of the existing system_sync_completed pair
      // (data_steward -> finance_manager).
      if (params.event === KernelEvent.SYSTEM_SYNC_TRIGGERED) {
        try {
          await publishManagerSignal({
            brokerageId: params.brokerageId,
            fromManager: "data_steward",
            toManager:   "finance_manager",
            signalType:  "system_sync_triggered",
            message:     "An accounting sync run started.",
            entityType:  params.entityType,
            entityId:    params.entityId,
          }, svc)
        } catch { /* best-effort */ }
      }

      // 22 — a vendor sent a portal message routed to the deal's agent (app/actions/
      // vendor-portal.ts:660, entityType "vendor_message", tied to a transaction). Data Steward
      // (the vendor-portal message-log writer) hands it to Deal Coordinator, who owns the
      // transaction the vendor is messaging about — same family as #13 JOURNEY_STAGE_UPDATED.
      if (params.event === KernelEvent.MESSAGE_CREATED) {
        try {
          await publishManagerSignal({
            brokerageId: params.brokerageId,
            fromManager: "data_steward",
            toManager:   "deal_coordinator",
            signalType:  "message_created",
            message:     "A vendor sent a portal message about a transaction.",
            entityType:  params.entityType,
            entityId:    params.entityId,
          }, svc)
        } catch { /* best-effort */ }
      }

      // 23 — a single offer finished AI analysis (lib/kernel/offers.ts recordOfferAiAnalysis,
      // entityType "offer"). Data Steward (the AI-extraction/analysis pipeline owner, same family
      // as offer_ai_extracted) hands the parse-complete moment to Listing Concierge — the
      // single-offer counterpart of offer_ai_extracted's multi-document extraction pipeline.
      if (params.event === KernelEvent.OFFER_OS_AI_ANALYZED) {
        try {
          await publishManagerSignal({
            brokerageId: params.brokerageId,
            fromManager: "data_steward",
            toManager:   "listing_concierge",
            signalType:  "offer_os_ai_analyzed",
            message:     "A single offer finished AI analysis.",
            entityType:  params.entityType,
            entityId:    params.entityId,
          }, svc)
        } catch { /* best-effort */ }
      }

      // TOMBSTONE (orphan doctrine §1.1, wave 55) — reader #24 for
      // KernelEvent.OFFER_OS_AI_COMPARED ("an AI net-sheet comparison finished
      // ranking multiple pending offers on a listing") lived here. Its sole
      // emitter, lib/kernel/offers.ts compareOffersForListing, was a
      // duplicate, callerless offer_comparison writer and is deleted (tombstone
      // there); the enum member and its signal-registry/signal-routing entries
      // are retired alongside it. SURVIVOR: the HANDLED
      // KernelEvent.OFFER_COMPARISON_GENERATED reader above (#1 in this
      // function, listing_concierge -> campaign_orchestrator), fed by
      // lib/offers/offer-analyzer.ts analyzeAndCompareOffers.

      // 25-28 — the offer negotiation lifecycle: countered, the buyer responded to a counter,
      // rejected, withdrawn (lib/kernel/offers.ts issueCounterOffer:432, respondToCounter:467,
      // rejectOffer:583, withdrawOffer:621, entityType "offer"). Deal Coordinator (owns
      // negotiation — negotiation_strategy_drafted's own domain) hands each negotiation move to
      // Compliance Officer's audit trail, the SAME FROM/TO shape negotiation_strategy_drafted
      // already uses for the AI-drafted strategy beside it.
      if (params.event === KernelEvent.OFFER_OS_COUNTERED) {
        try {
          await publishManagerSignal({
            brokerageId: params.brokerageId,
            fromManager: "deal_coordinator",
            toManager:   "compliance_officer",
            signalType:  "offer_os_countered",
            message:     "A counter-offer was issued.",
            entityType:  params.entityType,
            entityId:    params.entityId,
          }, svc)
        } catch { /* best-effort */ }
      }
      if (params.event === KernelEvent.OFFER_OS_COUNTER_RESPONDED) {
        try {
          await publishManagerSignal({
            brokerageId: params.brokerageId,
            fromManager: "deal_coordinator",
            toManager:   "compliance_officer",
            signalType:  "offer_os_counter_responded",
            message:     "A buyer responded to a seller's counter-offer.",
            entityType:  params.entityType,
            entityId:    params.entityId,
          }, svc)
        } catch { /* best-effort */ }
      }
      if (params.event === KernelEvent.OFFER_OS_REJECTED) {
        try {
          await publishManagerSignal({
            brokerageId: params.brokerageId,
            fromManager: "deal_coordinator",
            toManager:   "compliance_officer",
            signalType:  "offer_os_rejected",
            message:     "An offer was rejected.",
            entityType:  params.entityType,
            entityId:    params.entityId,
          }, svc)
        } catch { /* best-effort */ }
      }
      if (params.event === KernelEvent.OFFER_OS_WITHDRAWN) {
        try {
          await publishManagerSignal({
            brokerageId: params.brokerageId,
            fromManager: "deal_coordinator",
            toManager:   "compliance_officer",
            signalType:  "offer_os_withdrawn",
            message:     "An offer was withdrawn.",
            entityType:  params.entityType,
            entityId:    params.entityId,
          }, svc)
        } catch { /* best-effort */ }
      }
  }

  // (L6) LIFECYCLE GAMIFICATION — wave 103, lane 103C. THE ONE TRIGGER for lifecycle
  // awards: every canonical event passes through here, and lib/gamification/
  // award-points.ts LIFECYCLE_AWARD_RULES (hook: lifecycle-awards.ts) decides whether it earns points (and a
  // milestone badge) through the ONE award path. Call sites emit; they do not
  // award — the component-side awardPointsForAction hooks for showings and
  // referrals were retired onto this (tombstones at those sites). Idempotent per
  // (agent, reason, reference | window), so a retried emit or a merged audit-row +
  // fan-out pair lands once. Best-effort: the business write already landed.
  if (isKnownEvent) {
    try {
      const { awardLifecycleMilestones } = await import("@/lib/gamification/lifecycle-awards")
      await awardLifecycleMilestones(svc, {
        event:       params.event,
        brokerageId: params.brokerageId,
        entityType:  params.entityType,
        entityId:    params.entityId,
        metadata:    params.metadata ?? null,
        agentUserId: params.agentUserId ?? null,
      })
    } catch (err) {
      console.error(`[event-reactor] lifecycle gamification failed for ${params.event}:`, err)
    }
  }

  // matched/enrolled/skipped/errors are legacy marketing-trigger counters — System B enrollment
  // is retired, so they are always zero now (shape kept for callers of ReactorResult).
  return { matched: 0, enrolled: 0, skipped: 0, errors: 0, sequencesEnrolled, portalUpdated }
}
