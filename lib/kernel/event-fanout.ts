/**
 * lib/kernel/event-fanout.ts
 *
 * The reactor's CLIENT-SIDE channels, called by lib/kernel/event-reactor.ts for
 * every kernel event:
 *
 *   1. Campaign sequence auto-enrollment (campaign_sequences.trigger_event)
 *   2. Client-facing portal updates (transparency_updates +
 *      client_portal_messages + contact-targeted notifications), template-gated
 *      by PORTAL_UPDATE_TEMPLATES below.
 *
 * The contact is the center: every meaningful state change should reach
 * their portal so seller/buyer/lifetime always know where their deal stands.
 *
 * TOMBSTONE (orphan doctrine §1.1, 2026-09-03) — `fanOutKernelEvent(ctx)` stood
 * here. It was the SECOND of four spellings of "fire a kernel event": a thin
 * forwarder into processKernelEvent for callers that had already inserted
 * their own lifecycle_events row, and it silently dropped `suppressEnrollment`
 * because its context type never carried it. SURVIVOR: `emitKernelEvent` at
 * lib/kernel/emit.ts:112 — its `skipInsert: true` option IS the old
 * fanOutKernelEvent contract (row already written → fan out only), and its
 * `KernelEventContext`-shaped fields (contactId / buyerContactId /
 * sellerContactId / transactionId / listingId / agentUserId / metadata /
 * lifecycleEventId) are accepted one-for-one. All 15 call sites were repointed;
 * this file no longer imports the notification engine.
 */

import "server-only"
import { createServiceClient } from "@/lib/supabase/service"
import { KernelEvent } from "./events"
import { sentinelWrite } from "./write-sentinel"
import { resolveUserIdToAgentRecord } from "./agent-identity-resolver"
import { isLifetimeCustomerType } from "@/lib/contact-types"
import { momentForType, resolveMomentDealKeys, findMomentAlert, alreadyAlerted } from "@/lib/notifications/notification-moments"
import { priceOrPendingReview, PRICE_PENDING_REVIEW } from "@/lib/format/money"

// TOMBSTONE: lib/kernel/portal-template-render.ts merged here (its one importer); this file is the survivor.
/**
 * lib/kernel/portal-template-render.ts
 *
 * Pure render helper for client portal transparency templates. Kept out of the server-only
 * event-fanout module so it can be unit-tested directly. Transparency notices are proactive and
 * SPECIFIC, not generic: template strings may contain {key} tokens filled from the event metadata
 * (e.g. real contract dates — earnest money due, inspection deadline, closing). A missing/blank key
 * renders as "TBD" so a partially-known milestone still posts something useful rather than a raw
 * token.
 */

/**
 * A PRICE token ({contract_price_fmt}, {purchase_price}, {offer_price}, …). A price we do not
 * have — missing, blank, zero, "$0" — renders the ONE wording for it (wave 94,
 * lib/format/money.ts PRICE_PENDING_REVIEW), never "TBD" and never "$0". A pre-formatted
 * value (`*_fmt`) passes through unless it says zero.
 */
const PRICE_KEY_RE = /(^|_)price(_|$)/i

function renderPriceToken(key: string, v: unknown): string {
  if (typeof v === "string" && /_fmt$/i.test(key)) {
    const digits = Number(v.replace(/[^0-9.]/g, ""))
    return v.trim() && Number.isFinite(digits) && digits > 0 ? v : PRICE_PENDING_REVIEW
  }
  return priceOrPendingReview(typeof v === "number" || typeof v === "string" ? v : null)
}

export function renderTemplateText(
  text:     string | undefined,
  metadata: Record<string, any> | undefined,
): string | undefined {
  if (!text || !text.includes("{")) return text
  return text.replace(/\{([a-z0-9_]+)\}/gi, (_m, key: string) => {
    const v = metadata?.[key]
    if (PRICE_KEY_RE.test(key)) return renderPriceToken(key, v)
    // Only interpolate primitives — an object/array value would stringify to "[object Object]" in a
    // client-facing card; treat those (and missing/blank) as "TBD".
    const t = typeof v
    if (v === undefined || v === null || v === "" || (t !== "string" && t !== "number" && t !== "boolean")) return "TBD"
    return String(v)
  })
}


export interface KernelEventContext {
  event:          KernelEvent
  brokerageId:    string
  /** Entity the event is about — used by processKernelEvent for recipient
   *  resolution. Typically 'transaction' / 'listing' / 'contact' / 'offer'. */
  entityType:     string
  entityId:       string
  /** Contact-side links — used to fan out portal updates + sequence enrollment.
   *  Pass at least one when the event has a client-facing meaning. */
  contactId?:     string
  /** Both buyer + seller for events that affect both sides of a deal. */
  buyerContactId?:  string
  sellerContactId?: string
  /** Related entities (used in update templates + downstream sequence
   *  trigger conditions). */
  transactionId?: string
  listingId?:     string
  /** Who performed the action (auth.users.id). */
  agentUserId?:   string
  /** Free-form per-event context the templates and sequences can read. */
  metadata?:      Record<string, any>
  /** Lifecycle event id for cross-linking (already inserted by caller). */
  lifecycleEventId?: string
}

// ─── 2. Sequence auto-enrollment ─────────────────────────────────────────────

// Exported so the kernel reactor (lib/kernel/event-reactor) can run the SAME canonical enrollment
// for every emitter — not just the ~10 that call fanOutKernelEvent. Idempotent (skips active
// enrollments), so the reactor + fanOut overlapping on one event never double-enrolls.
export async function enrollMatchingSequences(
  event:        KernelEvent,
  brokerageId:  string,
  contactIds:   string[],
  enrolledBy?:  string,
): Promise<void> {
  const supabase = createServiceClient()

  // The two audience axes are read with the sequence (lane 93D2): this selected
  // by trigger_event alone, so a seller-only campaign on contact_created enrolled
  // every new buyer too. The refusal of a read is said out loud — an unread error
  // was "no sequences", silently (§3).
  const { data: sequences, error: seqErr } = await supabase
    .from("campaign_sequences")
    .select("id, sequence_type, name, contact_type, persona")
    .eq("brokerage_id", brokerageId)
    .eq("trigger_event", event)
    .eq("is_active", true)
  if (seqErr) {
    console.error(`[event-fanout] sequences for ${event} could not be read — nobody enrolled: ${seqErr.message}`)
    return
  }

  if (!sequences || sequences.length === 0) return

  // Who each contact is to us, read ONCE, inside the tenant. Only needed when some
  // sequence restricts its audience; an unrestricted sequence admits everyone as before.
  const { sequenceAdmitsAudience } = await import("@/lib/campaign-sequences/auto-enroll")
  const { contactTypeForContact, normalizeContactPersona } = await import("@/lib/campaigns/contact-sources")
  const audienceOf = new Map<string, { type: ReturnType<typeof contactTypeForContact>; persona: ReturnType<typeof normalizeContactPersona> }>()
  if (sequences.some((s: any) => s.contact_type != null || s.persona != null) && contactIds.length > 0) {
    const { data: who, error: whoErr } = await supabase
      .from("contacts")
      .select("id, contact_type, tags, contact_persona")
      .eq("brokerage_id", brokerageId)
      .in("id", contactIds)
    if (whoErr) {
      // Fail closed for the RESTRICTED sequences only: an audience nobody could
      // read is not "matches". Unrestricted sequences still enrol below.
      console.error(`[event-fanout] contact audience could not be read — restricted sequences skipped: ${whoErr.message}`)
    }
    for (const c of (who ?? []) as Array<{ id: string; contact_type: string | null; tags: string[] | null; contact_persona: string | null }>) {
      audienceOf.set(c.id, { type: contactTypeForContact(c.contact_type, c.tags), persona: normalizeContactPersona(c.contact_persona) })
    }
  }

  for (const seq of sequences) {
    const restricted = (seq as any).contact_type != null || (seq as any).persona != null
    for (const contactId of contactIds) {
      if (restricted) {
        const who = audienceOf.get(contactId)
        if (!who || !sequenceAdmitsAudience(seq as any, who.type, who.persona)) continue
      }
      // Idempotency — skip if this contact already has an active enrollment
      // in this sequence (avoid double-enroll if event fires twice).
      const { data: existing } = await supabase
        .from("sequence_enrollments")
        .select("id")
        .eq("sequence_id", seq.id)
        .eq("contact_id", contactId)
        .eq("status", "active")
        .maybeSingle()
      if (existing) continue

      // WAVE 106 (106B): the JOURNEY decides before the default sequence does — the same
      // consult lib/campaign-sequences/auto-enroll.ts makes (one rule, two enrollers, §6).
      // `wait` / `agent_intervention` override the enrolment (ledgered by the planner);
      // an unreadable plan refuses, stated (fail closed) — never a silent enrol.
      {
        const { journeyVerdictForEnrollment } = await import("@/lib/ai-isa/lead-action-plan")
        const verdict = await journeyVerdictForEnrollment(supabase, { brokerageId, contactId })
        if (!verdict.proceed) {
          console.warn(`[event-fanout] ${event}: contact ${contactId} not enrolled in ${seq.id} — journey:${verdict.experience ?? "unreadable"}: ${verdict.reason}`)
          continue
        }
      }

      // Schedule the first step at next_step_at = now (worker picks it up
      // immediately; subsequent steps are scheduled by the worker using
      // delay_days/delay_hours from campaign_sequence_steps).
      await sentinelWrite(supabase, supabase.from("sequence_enrollments").insert({
        sequence_id:  seq.id,
        contact_id:   contactId,
        brokerage_id: brokerageId,
        enrolled_by:  enrolledBy || null,  // "" (system actor) must not hit the uuid FK
        current_step: 0,
        status:       "active",
        enrolled_at:  new Date().toISOString(),
        next_step_at: new Date().toISOString(),
      }), { table: "sequence_enrollments", flow: "sequence_auto_enroll", brokerageId })

      // Bump the sequence's enrollments_total counter (best-effort).
      await supabase.rpc("increment_sequence_enrollments", { seq_id: seq.id })
        .then(() => null, () => null)
    }
  }
}

// ─── 3. Portal update writer ─────────────────────────────────────────────────

// Idempotency window: a card identical in (contact + event + title) inside this span is treated as a
// duplicate and skipped by the app-layer SELECT. Sized to absorb the reactor/fanOut overlap, retries,
// and rapid double-emits while still allowing genuinely distinct later milestones of the same event
// type to post. The DEPLOYED unique index transparency_updates_dedupe_idx (contact_id, update_type,
// md5(title), minute) is the atomic backstop for truly-concurrent emits that both pass the SELECT.
const PORTAL_DEDUPE_WINDOW_MS = 10 * 60 * 1000

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

interface PortalUpdateTemplate {
  title:                  string
  plainLanguageSummary:   string
  stage?:                 string
  responsibleParty?:      "agent" | "client" | "lender" | "title" | "inspector" | "appraiser"
  responsiblePartyName?:  string
  nextStep?:              string
  /** Optional companion chat message for client_portal_messages — use when
   *  the update warrants a conversational ping in addition to the milestone
   *  card. Keep short (one sentence). */
  chatBody?:              string
  /** Which represented side this notice is FOR. "seller" = our listing side
   *  (listings, showings); "buyer" = our buyer side (properties, tours). When
   *  set, the card is written ONLY to a contact resolved to that role — so a
   *  seller-side event never posts to a buyer (and vice-versa), and we never
   *  message a side we don't represent (their contact is absent anyway).
   *  Defaults to "both" (deal-wide milestones: under contract, closed, etc.). */
  audience?:              "buyer" | "seller" | "both"
  /** Buyer-side milestones often differ from seller-side for the same
   *  underlying event. When set, applied per-contact role. */
  perRole?:               Partial<Record<"buyer" | "seller" | "lifetime", Partial<PortalUpdateTemplate>>>
}

const PORTAL_UPDATE_TEMPLATES: Partial<Record<KernelEvent, PortalUpdateTemplate>> = {
  // Pre-listing drip — a presentation section dropped for the seller before the
  // appointment. Seller-only; the home's value is NEVER shown (deferred to the
  // meeting), so copy stays about the market + the team, never a price.
  [KernelEvent.PRESENTATION_SECTION_DELIVERED]: {
    audience: "seller",
    title: "New from your listing team: {section_title}",
    plainLanguageSummary:
      "We've added a new section of your custom listing plan — see how we'll position and market your home in today's market.",
    nextStep: "Open your portal to watch it before our meeting.",
  },
  [KernelEvent.OFFER_ACCEPTED]: {
    title: "You're under contract!",
    plainLanguageSummary:
      "The offer was accepted — you're under contract! Earnest money is due {earnest_money_due}, held by {title_company}. Inspection deadline {inspection_deadline}; estimated closing {closing_date}. Up next is due diligence — inspection, appraisal, and financing.",
    responsibleParty: "agent",
    nextStep: "Earnest money due {earnest_money_due} to {title_company}; inspection by {inspection_deadline}.",
    chatBody: "Great news — your offer was accepted! I'll send the next steps shortly.",
    perRole: {
      seller: {
        title: "Your home is under contract!",
        plainLanguageSummary:
          "An offer was accepted on your home — you're under contract! The buyer's earnest money is due {earnest_money_due}, held by {title_company}. Inspection deadline {inspection_deadline}; estimated closing {closing_date}. Next is the buyer's due-diligence period — inspection, appraisal, financing.",
        chatBody: "Congrats — your home is under contract! I'll keep you posted as the buyer completes their due diligence.",
      },
    },
  },
  [KernelEvent.LISTING_CREATED]: {
    title: "Your listing is being prepared",
    plainLanguageSummary:
      "Your listing record was created. We'll coordinate photography, marketing, and the go-live date.",
    responsibleParty: "agent",
    nextStep: "Photography + marketing prep.",
    chatBody: "Your listing is in motion — I'll keep you posted as we book photos and prep the launch.",
  },
  [KernelEvent.COMING_SOON_SENT]: {
    title: "Coming Soon campaign launched",
    plainLanguageSummary:
      "Your home is being marketed as 'Coming Soon' before going active on the MLS. Early interest is being captured.",
    responsibleParty: "agent",
    chatBody: "Coming Soon marketing is live — I'll let you know as buyer interest comes in.",
  },
  // Owner ruling 2 (wave 145, lane 145Z — lane 145B Outside-lane 14): the seller is told the date follows THEIR signed
  // agreement (or its signed amendment) — and that it is a plan, live only once the MLS feed confirms it. `{via_label}`
  // and `{planned}` come from the emitter's metadata (lib/listings/mls-live-date.ts followSellerAgreedMlsLiveDate).
  [KernelEvent.LISTING_MLS_LIVE_DATE_CHANGED]: {
    audience: "seller",
    title: "Your MLS go-live date changed",
    plainLanguageSummary:
      "Under {via_label}, your home is planned to go live on the MLS on {planned}. It is live only once the MLS feed confirms it.",
    responsibleParty: "agent",
  },
  [KernelEvent.LISTING_PUBLISHED]: {
    title: "Your home is live on the MLS!",
    plainLanguageSummary:
      "Your listing is now active. Buyers and their agents can see it and request showings.",
    responsibleParty: "agent",
    nextStep: "Showings + offers begin coming in.",
    chatBody: "We're live! Your home is on the MLS and showings can be booked. I'll keep you posted on activity.",
  },
  [KernelEvent.LISTING_UNDER_CONTRACT]: {
    title: "Your home is under contract!",
    plainLanguageSummary:
      "An offer is accepted and the deal is in due diligence. Inspection, appraisal, and financing are next.",
    responsibleParty: "agent",
    nextStep: "Buyer's inspection + appraisal.",
    chatBody: "Under contract! I'll walk you through the inspection + appraisal phase.",
  },
  [KernelEvent.LISTING_EXPIRED]: {
    title: "Your listing expired",
    plainLanguageSummary:
      "The listing reached its expiration date without selling. Let's regroup on next steps.",
    responsibleParty: "agent",
    chatBody: "The listing reached its expiration. Let's talk about whether to relist with a refreshed strategy.",
  },
  [KernelEvent.LISTING_CANCELLED]: {
    title: "Listing withdrawn",
    plainLanguageSummary: "Your listing was withdrawn. The property is no longer marketed.",
    responsibleParty: "agent",
  },
  [KernelEvent.LISTING_STAGE_CHANGED]: {
    title: "Listing update",
    plainLanguageSummary: "Your listing moved to a new stage of the marketing-to-close timeline.",
    responsibleParty: "agent",
  },
  [KernelEvent.TRANSACTION_CLOSED]: {
    title: "Closed — congratulations!",
    plainLanguageSummary:
      "The transaction is officially closed. Your portal will now show your lifetime customer view with home value, equity, and ongoing market updates.",
    responsibleParty: "agent",
    chatBody: "Closed! Welcome to your lifetime portal — I'm here for the long haul.",
    perRole: {
      seller: {
        title: "Sold — congratulations!",
        plainLanguageSummary:
          "Your home is officially sold and the transaction has closed. You're now a lifetime customer; your portal will switch to track future home value + market activity.",
        chatBody: "Sold and closed — congratulations! Your portal now shows your lifetime view.",
      },
      buyer: {
        title: "You're a homeowner!",
        plainLanguageSummary:
          "Congratulations — closing is complete. Your portal now switches to homeowner mode with home value tracking and market updates.",
        chatBody: "Welcome home! Your portal is now your lifetime homeowner dashboard.",
      },
    },
  },
  [KernelEvent.OPEN_HOUSE_SCHEDULED]: {
    title: "Open house scheduled",
    plainLanguageSummary: "An open house has been scheduled on your listing. We'll share attendee count + feedback after.",
    responsibleParty: "agent",
    audience: "seller",  // open houses are our listing (seller) side
    chatBody: "Open house is on the calendar — I'll share who came through afterward.",
  },
  [KernelEvent.SHOWING_FEEDBACK_RECEIVED]: {
    title: "Showing feedback received",
    plainLanguageSummary: "A buyer's agent shared feedback after a recent showing of your listing.",
    responsibleParty: "agent",
    audience: "seller",  // showings happen on our listing — feedback is for the seller
  },
  [KernelEvent.OFFER_SUBMITTED]: {
    title: "Offer submitted",
    plainLanguageSummary:
      "Your offer was sent to the seller's agent. Most sellers respond within 24-48 hours.",
    responsibleParty: "client",
    perRole: {
      seller: {
        title: "New offer received",
        plainLanguageSummary: "An offer came in on your home. Your agent will walk you through the details.",
        chatBody: "An offer just came in on your home — let me know when you have time to review.",
      },
    },
  },
  [KernelEvent.OFFER_REJECTED]: {
    title: "Offer not accepted",
    plainLanguageSummary:
      "The seller did not accept this offer. Your agent will reach out to discuss next steps — counter, walk away, or try a similar home.",
    responsibleParty: "agent",
  },
  [KernelEvent.OFFER_COUNTER_SENT]: {
    title: "Counter offer sent",
    plainLanguageSummary: "A counter offer was sent. Awaiting the other side's response.",
    responsibleParty: "client",
  },
  // Offer-OS submission path (lib/kernel/offers.ts emits OFFER_OS_SUBMITTED,
  // not OFFER_SUBMITTED). Mirror the OFFER_SUBMITTED treatment so buyer +
  // seller both get the right portal update.
  [KernelEvent.OFFER_OS_SUBMITTED]: {
    title: "Offer submitted",
    plainLanguageSummary:
      "Your offer was sent to the seller's agent. Most sellers respond within 24-48 hours.",
    responsibleParty: "client",
    perRole: {
      seller: {
        title: "New offer received",
        plainLanguageSummary: "An offer came in on your home. Your agent will walk you through the details.",
        chatBody: "An offer just came in on your home — let me know when you have time to review.",
      },
    },
  },

  // ── Transaction milestones (under-contract → close) ──────────────────────────
  // The "same page" core: keep buyer + seller informed through the most anxious
  // stretch of the deal, where the portal otherwise goes quiet.
  [KernelEvent.OFFER_OS_ACCEPTED]: {
    title: "Your offer was accepted!",
    plainLanguageSummary:
      "Congratulations — the seller accepted your offer. The deal moves into due diligence: inspection, appraisal, and financing are next.",
    responsibleParty: "agent",
    nextStep: "Earnest money due, inspection scheduled.",
    chatBody: "Great news — your offer was accepted! I'll send the next steps shortly.",
    perRole: {
      seller: {
        title: "You accepted an offer!",
        plainLanguageSummary:
          "You've accepted an offer on your home. Next is the buyer's due-diligence period — inspection, appraisal, financing.",
        chatBody: "Offer accepted — congratulations! I'll keep you posted as the buyer completes due diligence.",
      },
    },
  },
  [KernelEvent.EARNEST_MONEY_RECEIVED]: {
    title: "Earnest money received",
    plainLanguageSummary:
      "The buyer's earnest money deposit has been received and is held in escrow. This is the buyer's good-faith commitment to the purchase.",
    responsibleParty: "title",
    nextStep: "Inspection period begins.",
    perRole: {
      buyer: {
        title: "Earnest money confirmed",
        plainLanguageSummary:
          "Your earnest money deposit has been received and is safely held in escrow. It will be applied toward your costs at closing.",
        chatBody: "Your earnest money is in and held in escrow — one more box checked.",
      },
    },
  },
  [KernelEvent.INSPECTION_ORDERED]: {
    title: "Home inspection scheduled",
    plainLanguageSummary:
      "The home inspection has been scheduled. The inspector will assess the property's condition and provide a report.",
    responsibleParty: "inspector",
    nextStep: "Review inspection findings, then negotiate repairs if needed.",
    perRole: {
      buyer: {
        title: "Your inspection is scheduled",
        plainLanguageSummary:
          "Your home inspection is on the calendar. Once the report is in, we'll review it together and decide on any repair requests.",
        chatBody: "Your inspection is scheduled — I'll walk you through the report once it's back.",
      },
    },
  },
  // MILESTONE_COMPLETED's ONLY emitter today is inspection completion
  // (lib/application/transactions.ts completeInspection — metadata always carries
  // milestone_name='inspection_completed' + inspection_type). Round 27's audit
  // flagged the gap: inspection COMPLETION reached the timeline but never the
  // portal, so clients only heard about the most anxious due-diligence moment via
  // the weekly deal note. Copy is inspection-worded on purpose — it matches the
  // single real emitter; if a future emitter reuses this event for a different
  // milestone, split the event (or key copy off milestone_name) before shipping.
  [KernelEvent.MILESTONE_COMPLETED]: {
    title: "Inspection complete",
    plainLanguageSummary:
      "The {inspection_type} inspection is finished. Your agent will review the findings and walk through any repair discussion before the deadline.",
    responsibleParty: "agent",
    nextStep: "Review the inspection findings with your agent.",
    perRole: {
      buyer: {
        title: "Your inspection is complete",
        plainLanguageSummary:
          "Your {inspection_type} inspection is finished. We'll go through the report together and decide whether to request any repairs — before your inspection deadline.",
        chatBody: "Your inspection is done — I'll walk you through the report and we can decide on any repair requests together.",
      },
      seller: {
        title: "The buyer's inspection is complete",
        plainLanguageSummary:
          "The buyer's {inspection_type} inspection is finished. If any repair requests come in, your agent will walk you through the options before you respond.",
        chatBody: "The buyer's inspection wrapped up — I'll let you know as soon as anything comes through on it.",
      },
    },
  },
  [KernelEvent.APPRAISAL_ORDERED]: {
    title: "Appraisal ordered",
    plainLanguageSummary:
      "The lender has ordered the appraisal to confirm the home's value supports the loan amount.",
    responsibleParty: "appraiser",
    nextStep: "Await appraisal results.",
  },
  [KernelEvent.APPRAISAL_COMPLETED]: {
    title: "Appraisal complete",
    plainLanguageSummary:
      "The appraisal is finished. Your agent will review the value with you and discuss any impact on the deal.",
    responsibleParty: "agent",
    nextStep: "Financing moves toward final approval.",
    chatBody: "The appraisal is in — let's review the results together.",
  },
  // Appraisal came in BELOW the contract price — the moment deals die quietly. Calm,
  // specific, paths-forward framing; severity phrasing arrives via the {gap_framing}
  // token (computed by the emitter, scales with the % gap) so a 1% shortfall never
  // reads like a 10% one. Buyer gets the "here are the paths forward" card; on inside
  // (dual) deals the seller side gets the seller-appropriate version — audience gating
  // means an unrepresented side simply has no contact to post to.
  [KernelEvent.APPRAISAL_GAP_DETECTED]: {
    title: "Appraisal came in at {appraisal_value_fmt}",
    plainLanguageSummary:
      "The appraisal came in at {appraisal_value_fmt} vs the {contract_price_fmt} contract price — {gap_framing} of {gap_amount_fmt}. This is a known, workable moment with established paths forward: renegotiate the price, cover part of the difference, or challenge the appraisal with stronger comps. Your agent is already on it and will walk you through which path fits your deal.",
    responsibleParty: "agent",
    nextStep: "Review the paths forward with your agent before the appraisal-contingency deadline.",
    chatBody: "The appraisal came in at {appraisal_value_fmt} against the {contract_price_fmt} contract — there are clear paths forward and I'm already on it. Let's talk through the options.",
    perRole: {
      seller: {
        title: "The buyer's appraisal came in at {appraisal_value_fmt}",
        plainLanguageSummary:
          "The buyer's appraisal came in at {appraisal_value_fmt} vs the {contract_price_fmt} contract price — {gap_framing} of {gap_amount_fmt}. Deals regularly work through this: the price can be revisited, the buyer can cover part of the difference, or the appraisal can be challenged with stronger comps. Your agent will walk you through the options and what each means for your net.",
        chatBody: "Heads-up — the buyer's appraisal came in at {appraisal_value_fmt} against the {contract_price_fmt} contract. There are several ways through this; let's talk options.",
      },
    },
  },
  [KernelEvent.FINANCING_CLEAR_TO_CLOSE]: {
    title: "You're clear to close!",
    plainLanguageSummary:
      "The lender has issued the final approval — financing is fully cleared. The closing can now be scheduled.",
    responsibleParty: "lender",
    nextStep: "Schedule closing + final walkthrough.",
    chatBody: "Big milestone — you're clear to close! We're in the home stretch now.",
  },
  [KernelEvent.CD_RECEIVED]: {
    title: "Closing Disclosure ready",
    plainLanguageSummary:
      "Your Closing Disclosure is available. It itemizes your final loan terms and the exact funds due at closing. Review it carefully before signing.",
    responsibleParty: "lender",
    nextStep: "Review the figures, then proceed to closing.",
    chatBody: "Your Closing Disclosure is ready — review the numbers and let me know if anything looks off.",
  },
  [KernelEvent.CLOSING_SCHEDULED]: {
    title: "Closing scheduled",
    plainLanguageSummary:
      "Your closing appointment is set. Bring a government-issued ID and any funds required per your Closing Disclosure.",
    responsibleParty: "title",
    nextStep: "Final walkthrough, then sign at closing.",
    chatBody: "Closing is on the calendar — almost there! I'll send what to bring.",
  },
  [KernelEvent.TRANSACTION_STAGE_CHANGED]: {
    title: "Deal update",
    plainLanguageSummary: "Your transaction moved to a new stage on the path to closing.",
    responsibleParty: "agent",
  },

  // ── Buyer home-search (RealScout-style) ──────────────────────────────────────
  [KernelEvent.PROPERTY_MATCH_FOUND]: {
    title: "New homes matching your search",
    plainLanguageSummary:
      "New properties just hit the market that match what you're looking for. Open your portal to view photos, details, and request a tour.",
    responsibleParty: "client",
    audience: "buyer",  // property search is the buyer side
    nextStep: "Review matches and tell your agent which to tour.",
    chatBody: "Fresh matches for your search just came up — take a look and let me know which you'd like to tour.",
  },
  // TOMBSTONE (wave 155, lane 155B2 — CLAUDE.md §1/§6; resolves the lane-AB "UNRESOLVED" note that stood here): the
  // SEARCH_ALERT_TRIGGERED card ("New homes for you") lived here. Re-checked: no write site anywhere (stripped
  // source, migrations, zero live lifecycle_events rows), and the "saved SEARCH vs configured ALERT" split it waited for does not
  // exist — lib/property-alerts/alert-engine.ts is the one matcher for both. Nothing to merge: the survivor below has the same
  // fields (title, summary, client party, buyer audience, chat body). SURVIVOR: the PROPERTY_ALERT_MATCHED card directly below.
  [KernelEvent.PROPERTY_ALERT_MATCHED]: {
    title: "A home matched your alert",
    plainLanguageSummary:
      "A property matched one of your saved alerts. View it in your portal and let your agent know if you'd like to tour it.",
    responsibleParty: "client",
    audience: "buyer",
    chatBody: "One of your saved alerts just matched a new property — let me know if it's worth a tour.",
  },
  [KernelEvent.TOUR_SCHEDULED]: {
    title: "Your tour is scheduled",
    plainLanguageSummary:
      "Your property tour is on the calendar. You'll find the date, time, and address in your portal.",
    responsibleParty: "client",
    audience: "buyer",  // tours / tour planner are the buyer side
    nextStep: "See you at the tour.",
    chatBody: "Your tour is set — details are in your portal. Looking forward to it!",
  },
  [KernelEvent.TOUR_COMPLETED]: {
    title: "How were the homes you toured?",
    plainLanguageSummary:
      "Thanks for touring! Your agent will follow up with next steps — revisit a favorite, line up more tours, or talk strategy on an offer.",
    responsibleParty: "agent",
    audience: "buyer",  // touring is the buyer side
    nextStep: "Tell your agent which homes stood out.",
    chatBody: "Hope the tour was helpful! I'll follow up with next steps — let me know which homes stood out.",
  },
  [KernelEvent.OFFER_STRATEGY_RECOMMENDED]: {
    title: "You're ready to make an offer",
    plainLanguageSummary:
      "You're in a strong position to write an offer. Your agent will help you ground your number in recent comparable sales and set your price + terms before you submit.",
    responsibleParty: "agent",
    audience: "buyer",  // pre-offer strategy is the buyer side
    nextStep: "Review comps + set your price and terms with your agent.",
    chatBody: "You're ready to make an offer! Let's set up your strategy — comps, price, and terms — so we move from strength.",
  },
  // SHOWING_SCHEDULED is the SELLER side — a buyer's agent booked a showing on OUR listing. (Buyer-side
  // property visits are TOUR_SCHEDULED above.)
  [KernelEvent.SHOWING_SCHEDULED]: {
    title: "A showing is scheduled on your listing",
    plainLanguageSummary:
      "A buyer's agent booked a showing of your home. We'll pass along any feedback afterward.",
    responsibleParty: "agent",
    audience: "seller",
    chatBody: "Good news — a showing was just booked on your listing. I'll share feedback once it's done.",
  },

  // ── E-sign & documents ───────────────────────────────────────────────────────
  [KernelEvent.OFFER_OS_ESIGN_COMPLETED]: {
    title: "Your offer is signed",
    plainLanguageSummary:
      "All parties have e-signed the offer. It's now fully executed and on file.",
    responsibleParty: "agent",
    nextStep: "Offer is delivered to the other side.",
    chatBody: "Your offer is fully signed — sending it over now.",
  },
  // TOMBSTONE (orphan doctrine §1.1 + §6, 2026-09-03) — this "Document signed"
  // template was keyed on KernelEvent.ESIGN_SIGNED_COMPLETED, a spelling NOTHING
  // in the tree emits. The fact it describes — an e-sign envelope completed on a
  // document — is emitted as KernelEvent.ESIGN_PACKET_SIGNED by
  // lib/esign-webhooks/finalize-packet.ts:106 (every provider webhook). The
  // template moved onto that survivor; the enum member stays (events.ts:6 — it may
  // be live as a notification_rules.trigger_event row; the integrator checks).
  [KernelEvent.ESIGN_PACKET_SIGNED]: {
    title: "Document signed",
    plainLanguageSummary:
      "A document you needed to sign is now complete. A copy is saved to your portal for your records.",
    responsibleParty: "client",
    chatBody: "Thanks — that document is signed and saved to your portal.",
  },
  [KernelEvent.DOCUMENT_REQUESTED]: {
    title: "Action needed: document requested",
    plainLanguageSummary:
      "Your agent needs a document from you to keep things moving. Open your portal to see what's requested and upload it.",
    responsibleParty: "client",
    nextStep: "Upload the requested document in your portal.",
    chatBody: "When you have a moment, I need a quick document from you — details are in your portal.",
  },

  // ── Offer intake + due-diligence vendor quotes (kernel-event-census-z1, lane BB,
  // 2026-09-08) — all five were EMITTED with zero portal consumer: entityType
  // "offer"/"transaction" already resolves buyer + seller via resolveEventContacts,
  // so a template is the whole fix. (CONTRACT_SENT_FOR_SIGNATURE's "transaction_document"
  // entityType needed the resolver branch too — added by lane CB, 2026-09-08; see its
  // template further down with LISTING_AGREEMENT_SIGNED.) ──────────────────────
  [KernelEvent.OFFER_UPLOADED]: {
    title: "New offer uploaded",
    plainLanguageSummary:
      "An offer document was uploaded for review. Your agent is looking it over now.",
    responsibleParty: "agent",
    audience: "both",
    perRole: {
      seller: {
        title: "A new offer came in",
        plainLanguageSummary: "An offer document was just uploaded on your listing. Your agent is reviewing it now.",
        chatBody: "A new offer just came in — reviewing it now and I'll walk you through it.",
      },
      buyer: {
        title: "Your offer was uploaded",
        plainLanguageSummary: "Your offer document was uploaded and is on its way to the seller's side.",
        chatBody: "Your offer is uploaded and headed to the seller's agent.",
      },
    },
  },
  [KernelEvent.INSPECTION_QUOTE_REQUESTED]: {
    title: "Inspection quote requested",
    plainLanguageSummary:
      "Your agent requested a quote from an inspector for {quote_amount}. We'll confirm once it's approved.",
    responsibleParty: "agent",
    audience: "buyer",
    chatBody: "I requested an inspection quote — I'll confirm the amount with you shortly.",
  },
  [KernelEvent.INSPECTION_QUOTE_APPROVED]: {
    title: "Inspection quote approved",
    plainLanguageSummary: "The inspection quote from {vendor_name} was approved and scheduling can move forward.",
    responsibleParty: "agent",
    audience: "buyer",
    nextStep: "Inspector will be scheduled.",
    chatBody: "Inspection quote approved — getting it scheduled with {vendor_name}.",
  },
  [KernelEvent.INSURANCE_QUOTE_REQUESTED]: {
    title: "Insurance quote requested",
    plainLanguageSummary: "A homeowner's insurance quote was requested from {vendor_name}. We'll share it once it's back.",
    responsibleParty: "agent",
    audience: "buyer",
    chatBody: "I requested an insurance quote from {vendor_name} — I'll pass it along as soon as it's in.",
  },
  [KernelEvent.INSURANCE_QUOTE_APPROVED]: {
    title: "Insurance quote approved",
    plainLanguageSummary: "The insurance quote from {vendor_name} was approved.",
    responsibleParty: "agent",
    audience: "buyer",
    chatBody: "Insurance quote from {vendor_name} is approved — one more box checked toward closing.",
  },

  // ── Lifetime / post-close touchpoints ────────────────────────────────────────
  [KernelEvent.REVIEW_REQUEST_SENT]: {
    title: "How did we do?",
    plainLanguageSummary:
      "We'd love your feedback on your experience. A quick review helps other buyers and sellers and means a lot to us.",
    responsibleParty: "client",
    chatBody: "If you have a minute, I'd be grateful for a quick review of how things went!",
  },
  [KernelEvent.ANNIVERSARY_TRIGGERED]: {
    title: "Happy home anniversary!",
    plainLanguageSummary:
      "It's been another year in your home — congratulations! Your portal has an updated look at your home's value and equity.",
    responsibleParty: "agent",
    chatBody: "Happy home anniversary! I pulled a fresh look at your home's value for you.",
  },
  [KernelEvent.MARKET_UPDATE_SENT]: {
    title: "Your market update is ready",
    plainLanguageSummary:
      "A fresh update on your neighborhood's market — recent sales, trends, and what your home may be worth — is available in your portal.",
    responsibleParty: "agent",
    chatBody: "Your latest neighborhood market update is in your portal — some interesting movement this period.",
  },
  [KernelEvent.SELLER_UPDATE_SENT]: {
    title: "Listing activity update",
    plainLanguageSummary:
      "Here's the latest on your listing — recent showings, feedback, and market activity are summarized in your portal.",
    responsibleParty: "agent",
    chatBody: "I posted your latest listing activity update — showings and feedback are summarized for you.",
  },

  // ── Kernel-event-census-z1 burn-down (lane CB, 2026-09-08) — newly-wired
  // emitters below whose events are client-facing. ──────────────────────────
  [KernelEvent.BUYER_VERIFIED]: {
    title: "You're verified!",
    plainLanguageSummary:
      "Your financial verification is complete. You're clear to tour homes and submit offers.",
    responsibleParty: "agent",
    audience: "buyer",
    nextStep: "Start touring homes that fit your budget.",
    chatBody: "You're verified — ready to tour and make offers whenever you find the right home!",
  },
  [KernelEvent.DECISION_PENDING]: {
    title: "Your decision is ready for review",
    plainLanguageSummary:
      "Your custom listing presentation is complete. When you're ready, let your agent know how you'd like to proceed.",
    responsibleParty: "client",
    audience: "seller",
    nextStep: "Review the presentation and let your agent know your decision.",
    chatBody: "Your listing presentation is ready — take a look and let me know what you'd like to do next.",
  },
  [KernelEvent.PRICE_DETERMINED]: {
    title: "Your list price is set",
    plainLanguageSummary:
      "A list price has been set for your home. Your agent will walk you through the strategy behind it.",
    responsibleParty: "agent",
    audience: "seller",
    chatBody: "Your list price is set — happy to walk you through the strategy behind the number.",
  },
  [KernelEvent.SHOWING_COMPLETED]: {
    title: "A showing on your listing wrapped up",
    plainLanguageSummary:
      "A buyer's agent just finished showing your home. We'll share feedback as soon as it comes in.",
    responsibleParty: "agent",
    audience: "seller",
    chatBody: "A showing on your home just wrapped up — I'll pass along feedback as soon as it's in.",
  },

  // ── Task B (lane CB, 2026-09-08): both events now resolve a contact via the
  // resolve-event-contacts.ts branches added above — the plumbing gap is closed,
  // so a template is the whole rest of the fix (same pattern the OFFER_UPLOADED
  // block above documents for the earlier hunt). ────────────────────────────
  [KernelEvent.CONTRACT_SENT_FOR_SIGNATURE]: {
    title: "A document is ready for your signature",
    plainLanguageSummary:
      "A document was sent to you for e-signature. Open it, review the terms, and sign when ready.",
    responsibleParty: "client",
    nextStep: "Review and sign the document.",
    chatBody: "Sent a document your way for signature — let me know if anything needs explaining.",
  },
  [KernelEvent.LISTING_AGREEMENT_SIGNED]: {
    title: "Listing agreement signed!",
    plainLanguageSummary:
      "Your listing agreement is fully executed. Next up: photography, marketing prep, and getting your home ready to go live.",
    responsibleParty: "agent",
    audience: "seller",
    nextStep: "Photography + marketing prep begins.",
    chatBody: "Your listing agreement is signed — we're officially underway! I'll keep you posted as we prep for launch.",
  },
}

// Exported so the kernel reactor (lib/kernel/event-reactor) runs the SAME template-gated portal
// write for every emitter. Returns true when at least one client card was written. Template-gated
// (events without a PORTAL_UPDATE_TEMPLATES entry — i.e. all internal events — are a no-op) and
// idempotent (an identical card for the same contact + event + entity within PORTAL_DEDUPE_WINDOW_MS
// is skipped, so reactor + fanOut overlap, retries, and double-emits never create duplicate cards).
export async function writePortalUpdate(
  ctx:        KernelEventContext,
  contactIds: string[],
): Promise<boolean> {
  const tpl = PORTAL_UPDATE_TEMPLATES[ctx.event]
  if (!tpl) return false  // event has no client-facing template; skip

  const supabase = createServiceClient()
  let wrote = false

  // MILESTONE_COMPLETED lost the single-emitter assumption the template above documents
  // (CLAUDE.md §1, hunt 1 forwarded-metadata sweep, lane Z1 2026-09-08): title-portal's
  // closing-prep items, the lender's clear-to-close, and milestone-service's generic
  // completions (appraisal / walkthrough / financing / repair / earnest money / closing)
  // all emit it too, each with its OWN milestone_name and none carrying inspection_type —
  // so this template's inspection-worded copy rendered "The TBD inspection is finished"
  // and mislabeled every non-inspection milestone as "Inspection complete". The lender's
  // clear-to-close already gets its own correctly-worded card from a dedicated event
  // (FINANCING_CLEAR_TO_CLOSE, emitted right after this one at its call site in
  // app/actions/lender-portal-actions.ts) — this generic card is skipped there so it
  // doesn't duplicate that card with the wrong copy. Everything else gets neutral,
  // milestone_name-driven copy instead of borrowed inspection wording.
  const rawMilestoneName = ctx.event === KernelEvent.MILESTONE_COMPLETED && typeof ctx.metadata?.milestone_name === "string"
    ? (ctx.metadata.milestone_name as string)
    : undefined
  if (rawMilestoneName === "clear_to_close_received") return false
  const genericMilestoneTemplate: PortalUpdateTemplate | undefined =
    rawMilestoneName && rawMilestoneName !== "inspection_completed"
      ? {
          title: "Milestone complete",
          plainLanguageSummary:
            `A key milestone — ${rawMilestoneName.replace(/_/g, " ")} — is complete. Your agent will review next steps with you.`,
          responsibleParty: "agent",
          nextStep: "Check in with your agent about what's next.",
        }
      : undefined

  for (const contactId of contactIds) {
    // Resolve role — buyer / seller / lifetime — so per-role overrides apply.
    const role = await resolveContactRole(supabase, contactId, ctx)
    const merged: PortalUpdateTemplate = {
      ...(genericMilestoneTemplate ?? tpl),
      ...(!genericMilestoneTemplate && role && tpl.perRole?.[role] ? tpl.perRole[role]! : {}),
    }

    // Audience gating (representation + domain semantics): a seller-side notice (our listing /
    // showings) never posts to a buyer, a buyer-side notice (properties / tours) never posts to a
    // seller. When the role can't be confirmed, a side-specific card is skipped rather than risk
    // reaching the wrong party. Deal-wide milestones (audience "both") post to every resolved side
    // we represent — the unrepresented side simply has no contact and was already filtered out.
    const audience = merged.audience ?? "both"
    if (audience !== "both" && role !== audience) continue

    // Proactive, specific copy: fill {key} tokens from the event metadata (e.g. real contract dates).
    const meta = ctx.metadata ?? undefined
    const title    = renderTemplateText(merged.title, meta)!
    const summary  = renderTemplateText(merged.plainLanguageSummary, meta)!
    const nextStep = renderTemplateText(merged.nextStep, meta)
    const chatBody = renderTemplateText(merged.chatBody, meta)

    // Resolve the agents.id for the (optional) companion chat. client_portal_messages.agent_id is
    // NOT NULL with an FK to *agents* (not users), and contacts.agent_id is the agents.id — so use
    // that. ctx.agentUserId is a users.id (the actor) and is the WRONG id space here; feeding it in
    // is why every prior chat insert silently failed the FK.
    const { data: chatAgentRow } = await supabase
      .from("contacts")
      .select("agent_id")
      .eq("id", contactId)
      .maybeSingle()
    const chatAgentId: string | null = chatAgentRow?.agent_id ?? null

    // The transparency card records the ACTOR, and its agent_id is an agents.id now — so the
    // actor's users.id has to be resolved, not stamped. Server-only resolver: this module is
    // already `import "server-only"`, it's brokerage-scoped, and it memoises — fan-out calls it
    // once per contact per event, which is the read pattern that cache exists for.
    // Empty agentUserId = a system actor, which is a legitimate null (the column is nullable).
    // A NON-empty id that fails to resolve is a real user with no agents row in this brokerage:
    // the card still posts (the client needs it) but it must say so, because nothing downstream
    // of an unattended fan-out will.
    let actorAgentId: string | null = null
    if (ctx.agentUserId) {
      actorAgentId = await resolveUserIdToAgentRecord(ctx.agentUserId, ctx.brokerageId)
      if (!actorAgentId) {
        console.warn(
          `[event-fanout] no agent profile for users.id=${ctx.agentUserId} in brokerage=${ctx.brokerageId}` +
          ` — transparency_updates card for event=${ctx.event} contact=${contactId} posts unattributed`,
        )
      }
    }

    // Idempotency — TWO layers:
    //   1. App-layer dedupe SELECT (fast-path skip without a DB write). Skips when an identical
    //      (contact, event, title) card already exists in the 10-minute window.
    //   2. DB-level partial unique index transparency_updates_dedupe_idx
    //      (contact_id, update_type, md5(title), date_trunc('minute', created_at)) — the DEPLOYED
    //      backstop. Guarantees no duplicate even under concurrent emits that both miss the SELECT.
    const sinceIso = new Date(Date.now() - PORTAL_DEDUPE_WINDOW_MS).toISOString()
    const { data: dupe } = await supabase
      .from("transparency_updates")
      .select("id")
      .eq("contact_id", contactId)
      .eq("update_type", ctx.event)
      .eq("title", title)
      .gte("created_at", sinceIso)
      .limit(1)
      .maybeSingle()
    if (dupe) continue

    wrote = true

    // 3a. transparency_update — the canonical "what happened on my deal" card. Idempotency is two
    // layers: the app-layer SELECT above (10-min window) collapses the common case, and the DEPLOYED
    // partial unique index `transparency_updates_dedupe_idx` (contact_id, update_type, md5(title),
    // date_trunc('minute', created_at)) makes a truly-concurrent duplicate atomic — the unique
    // violation is absorbed by the swallowing `.then(ok, ignore)`. (The earlier code targeted a
    // dedupe_key column + onConflict that was never deployed, so this write silently failed and NO
    // portal card was ever written — the bug this restores.)
    await sentinelWrite(supabase, supabase.from("transparency_updates").insert(
      {
        brokerage_id:             ctx.brokerageId,
        contact_id:               contactId,
        transaction_id:           ctx.transactionId ?? null,
        listing_id:               ctx.listingId ?? null,
        agent_id:                 actorAgentId,
        title:                    title,
        plain_language_summary:   summary,
        stage:                    merged.stage ?? null,
        responsible_party:        merged.responsibleParty ?? null,
        responsible_party_name:   merged.responsiblePartyName ?? null,
        next_step:                nextStep ?? null,
        update_type:              ctx.event,
        message:                  summary,
        is_visible_to_client:     true,
        metadata:                 ctx.metadata ?? {},
        created_at:               new Date().toISOString(),
      },
    ), { table: "transparency_updates", flow: "deal_transparency_card", brokerageId: ctx.brokerageId })

    // 3a-bis. Embed into contact_memory so the per-buyer/seller Managed Agents AND the
    // portal AI chat can recall what happened on this deal. Fire-and-forget, never
    // throws — failure here must NOT block the transparency_updates write the buyer/
    // seller relies on. Best-effort path matches the kernel's broader resilience.
    void import("@/lib/agents/contact-memory").then(mod =>
      mod.embedContactMemory({
        brokerageId:  ctx.brokerageId,
        entityType:   "contact",
        entityId:     contactId,
        memoryKind:   "transparency_update",
        content:      `${title}\n\n${summary}${nextStep ? "\n\nNext: " + nextStep : ""}`,
        sourceTable:  "transparency_updates",
        metadata:     {
          update_type:    ctx.event,
          transaction_id: ctx.transactionId ?? null,
          listing_id:     ctx.listingId ?? null,
        },
      }).catch(() => null),
    ).catch(() => null)

    // 3b. Companion portal chat message (only when template provides one AND an agent is resolvable
    //     — client_portal_messages.agent_id is NOT NULL).
    if (chatBody && chatAgentId) {
      await sentinelWrite(supabase, supabase.from("client_portal_messages").insert({
        brokerage_id:   ctx.brokerageId,
        contact_id:     contactId,
        agent_id:       chatAgentId,
        transaction_id: ctx.transactionId ?? null,
        direction:      "agent_to_client",
        body:           chatBody,
        channel:        "portal",
        read:           false,
        created_at:     new Date().toISOString(),
      }), { table: "client_portal_messages", flow: "deal_transparency_chat", brokerageId: ctx.brokerageId })
    }

    // 3c-pre. ONE BELL PER CLIENT PER DEAL MOMENT (wave 94 — lib/notifications/notification-moments.ts).
    //     The card above is the feed; the bell is the alert. A client who already holds the
    //     under-contract (or closed) bell for this deal is not rung again by the next event of
    //     the same moment.
    const bellMoment = momentForType(ctx.event)
    if (bellMoment) {
      const dealKeys = await resolveMomentDealKeys(supabase, {
        brokerageId: ctx.brokerageId, entityType: ctx.entityType, entityId: ctx.entityId,
        transactionId: ctx.transactionId ?? null, listingId: ctx.listingId ?? null,
      })
      const prior = await findMomentAlert(supabase, {
        brokerageId: ctx.brokerageId, moment: bellMoment, dealKeys, recipient: { contactId },
      })
      if (alreadyAlerted(prior)) continue
    }

    // 3c. Notification on the contact's portal bell. entity_id is a uuid column — only set it when
    //     ctx.entityId is actually a uuid (some emitters pass composite/string ids), else the whole
    //     bell insert fails the uuid cast (silently, via the swallow) and the client gets no ping.
    await sentinelWrite(supabase, supabase.from("notifications").insert({
      contact_id:   contactId,
      brokerage_id: ctx.brokerageId,
      type:         ctx.event,
      title:        title,
      body:         summary,
      entity_type:  ctx.entityType,
      entity_id:    UUID_RE.test(ctx.entityId ?? "") ? ctx.entityId : null,
      priority:     "high",
      channel:      "in_app",
      is_read:      false,
    }), { table: "notifications", flow: "deal_transparency_bell", brokerageId: ctx.brokerageId })
  }

  return wrote
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

async function resolveContactRole(
  supabase: ReturnType<typeof createServiceClient>,
  contactId: string,
  ctx: KernelEventContext,
): Promise<"buyer" | "seller" | "lifetime" | null> {
  // Direct hint from caller (preferred — saves a DB hit).
  if (contactId === ctx.buyerContactId)  return "buyer"
  if (contactId === ctx.sellerContactId) return "seller"

  // Fallback to contact_type lookup.
  const { data } = await supabase
    .from("contacts")
    .select("contact_type")
    .eq("id", contactId)
    .maybeSingle()
  const t = (data?.contact_type ?? "").toLowerCase()
  if (t.includes("buyer"))             return "buyer"
  if (t.includes("seller"))            return "seller"
  if (isLifetimeCustomerType(t))       return "lifetime"
  return null
}
