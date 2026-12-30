"use server"

import { createClient } from "@/lib/supabase/server"
import { revalidatePath } from "next/cache"
import { requireActiveBBA } from "@/lib/buyer-broker/gate"
import { guardShowingFinancialGate } from "@/lib/buyer-execution/showing-financial-policy"
import { resolveAgentId } from "@/lib/kernel/agent-identity"
import { getAgentContext } from "@/lib/identity/get-agent-context"
import { KernelEvent } from "@/lib/kernel/events"
import { emitKernelEvent } from "@/lib/kernel/emit"
// Blind-spot burn-down (lane 75D, notification fan-out census) — bestEffort,
// not sentinelWrite: `supabase` here is either the cookie session client
// (buyer portal / agent dashboard) or a caller-supplied client of unknown
// kind (the voice-webhook overload) — undecidable at this call site, so the
// weaker-but-always-safe instrument is correct (a session client's
// self_heal_events insert would be RLS-refused, per CLAUDE.md's own
// service-role-only sentinelWrite ruling).
import { bestEffort } from "@/lib/db/best-effort"

/** WAVE 155 (lane 155R12): ONE action-ledger receipt per user-initiated write, through the one helper (lib/kernel/action-ledger.ts
 *  ledgerSessionAction) with NO key — recording only, so a second save runs again and leaves a second receipt. Tenant and actor are
 *  the SESSION's (each caller resolves them). The helper answers `{ success, error }` WITHOUT running only when it refused the
 *  claim; callers here read their own result shape, so only that refusal maps through `refused` — a run's value is returned as is.
 *  A caller with NO tenant (platform staff) has no valid receipt row: never invented (CLAUDE.md §4) — it runs exactly as before. */
async function withReceipt<T, R>(rc: { brokerageId: string | null; userId: string; agentId?: string | null; action: string; subject: { type: string; id?: string | null; ref?: string | null }; riskClass: string; detail?: Record<string, unknown> }, run: () => Promise<T>, refused: (error: string) => R): Promise<T | R> {
  if (!rc.brokerageId) return run()
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  let ran = false
  const out = await ledgerSessionAction({ brokerageId: rc.brokerageId, action: rc.action, actor: { type: "user", userId: rc.userId, agentId: rc.agentId ?? null }, subject: rc.subject, riskClass: rc.riskClass, reasonCode: "HUMAN_REQUESTED", detail: rc.detail ?? null }, () => { ran = true; return run() })
  return ran ? out as T : refused((out as { error?: string }).error ?? "The action was not recorded, so it did not run.")
}

export async function requestShowing(data: {
  contactId: string
  /** UUID when the property is an in-house listing; otherwise pass undefined
   *  and supply the external property fields below. */
  listingId?: string
  /** Required regardless of whether the property is in-house or external. */
  propertyAddress: string
  /** External property details (Rentcast / IDX / MLS lookup). Supply these
   *  when listingId is undefined so the listing agent can be contacted and
   *  the request shows up in the buyer agent's queue with full context. */
  propertyCity?: string
  propertyState?: string
  propertyZip?: string
  mlsNumber?: string
  listPrice?: number
  primaryPhotoUrl?: string
  /** When the listing is external, the listing-agent contact info the buyer
   *  agent will use to schedule (ShowingTime fallback / direct text / email). */
  listingAgentName?: string
  listingAgentPhone?: string
  listingAgentEmail?: string
  listingAgentCompany?: string
  /** Where this request originated. */
  source?: 'buyer_portal' | 'agent_input' | 'tour_planner' | 'message' | 'external_agent'
  /** Optional link back to the saved_properties row this request came from. */
  savedPropertyId?: string
  preferredDates: { date: string; time: string }[]
  clientNotes?: string
},
/**
 * Sessionless-caller overload (voice webhook): a caller-verified client runs
 * the SAME insert + notification chain (the BBA gate below uses its own
 * service client and fires regardless of lane — never bypassed). The cookie
 * client stays the default, so every existing caller (buyer portal, agent
 * dashboard) is untouched. A browser cannot spoof this param — a forged
 * plain-object client has no working .from and the call fails closed.
 */
caller?: { client: { from: (t: string) => any; auth?: unknown }; actorUserId?: string | null },
) {
  // The result family is restored at the export's boundary (lib/kernel/action-ledger.ts resultFamily): this export's refusals come
  // from two scopes, so its callers could no longer read the fields of its result. The body below is unchanged.
  const { resultFamily: familyOf } = await import("@/lib/kernel/action-ledger")
  return familyOf(await (async () => {
  try {
    if (caller && typeof caller.client?.from !== "function") {
      return { success: false, error: "Invalid caller client" }
    }
    // WAVE 159 ROUND QZ (lane QQ — directive §4 "requestShowing contact gate"; round Z §11: "requestShowing has no contact gate on
    // its session lane"). The session lane took `contactId` from the request and wrote a showing request, an activity, a portal
    // activity row and the agent's notification for ANY contact id — another buyer's, another team's, another tenant's (its
    // tenant was read FROM that contact). The ONE contact gate (lib/portal/require-contact-access.ts requireContactAccess — the
    // contact themself, or staff whose reach covers the contact through lib/auth/contact-access.ts assertCanActOnContact; intent
    // "write") is asked FIRST, before any read or write. A refusal is said in words and nothing is written. The sessionless lane
    // (`caller` — the voice webhook, saved homes, conversational search) is gated by its own caller, which verified the contact.
    if (!caller) {
      const { requireContactAccess, accessRefusal } = await import("@/lib/portal/require-contact-access")
      const access = await requireContactAccess(String(data?.contactId ?? ""))
      if (!access.ok) {
        return {
          success: false,
          error: access.error === "Forbidden"
            ? "This showing can be requested only by the buyer, their agent, or someone who oversees that agent's clients."
            : accessRefusal(access.error),
        }
      }
    }
    const supabase: any = caller ? caller.client : await createClient()

    // Resolve brokerage_id from the contact (NOT from the auth user — when
    // requestShowing fires from the buyer portal, the auth user is the
    // contact, not a brokerage staff user, so users.brokerage_id resolves
    // to null and downstream notifications/activities lose tenancy).
    // The error is destructured because this read is what gives the showing its TENANT: a refused
    // read resolves (supabase-js does not throw) and used to arrive as a clean `null`, so the
    // ledger row and the notification below quietly lost their tenancy instead of saying so.
    const { data: contactBrokerage, error: contactBrokerageError } = await supabase
      .from("contacts")
      .select("brokerage_id")
      .eq("id", data.contactId)
      .maybeSingle()
    if (contactBrokerageError) {
      console.error("[showings] contact tenancy read refused — downstream rows lose brokerage scope:", contactBrokerageError.message)
    }
    const brokerageId: string | null = contactBrokerage?.brokerage_id ?? null
    // The auth user id feeds only the assigned-agent fallback below; on the
    // sessionless caller lane it comes from the caller's verified actor.
    const authUserId: string | null = caller
      ? (caller.actorUserId ?? null)
      : ((await (supabase as Awaited<ReturnType<typeof createClient>>).auth.getUser()).data.user?.id ?? null)

    // ── NAR 2024 Settlement: BBA gate ──────────────────────────────────────
    // Before scheduling a showing, the buyer must have a signed Buyer Broker
    // Agreement with their assigned agent. Skip when there's no assigned
    // agent (yet) — those are pre-representation inquiries that go through
    // the lead-pickup flow, not the BBA-gated showing flow.
    // Also the source of the OWNING AGENT stamped on the portal-activity row below, so its error
    // is destructured too — a refused read here is not "this buyer has no agent".
    const { data: contactForBBA, error: contactForBBAError } = await supabase
      .from("contacts")
      .select("agent_id")
      .eq("id", data.contactId)
      .maybeSingle()
    if (contactForBBAError) {
      console.error("[showings] contact agent read refused — activity row loses its agent stamp:", contactForBBAError.message)
    }
    if (contactForBBA?.agent_id) {
      const gate = await requireActiveBBA({
        buyerContactId: data.contactId,
        agentId:        contactForBBA.agent_id,
        brokerageId:    brokerageId ?? undefined,
      })
      if (!gate.allowed) {
        return { success: false, error: gate.reason ?? "BBA gate failed", errorCode: "bba_required" }
      }
    }

    // ── Buyer financial gate — TENANT SETTING (m377) ───────────────────────
    // Off by default and for every existing brokerage, in which case this
    // returns immediately and nothing about this path changes. When a brokerage
    // has opted in, the buyer must be financially verified before a showing is
    // set. The refusal carries the gate's OWN reason so "your lender hasn't
    // confirmed financials yet" never arrives looking like a server error.
    // `caller` is forwarded so the sessionless (voice webhook) lane does not hit the
    // cookie-session gate inside checkBuyerCanPerformAction — wave 3 gated that action
    // on requireContactAccess, and this lane has no cookie by construction. Same gate,
    // same blocked-attempt log, real resolved actor; see the overload note in
    // lib/buyer-execution/showing-financial-policy.ts.
    const finGate = await guardShowingFinancialGate({
      contactId:   data.contactId,
      brokerageId: brokerageId,
      userId:      authUserId,
      caller:      caller ? { actorUserId: caller.actorUserId ?? authUserId } : null,
    })
    if (finGate.blocked) {
      return { success: false, error: finGate.reason, errorCode: finGate.errorCode }
    }

    // WAVE 155 (lane 155R12): receipt — actor = the session user (or the sessionless lane's verified actor); tenant = the contact's,
    // read under that caller's client above. No actor → no receipt row (runs exactly as before).
    const { resultFamily } = await import("@/lib/kernel/action-ledger")
    return resultFamily(await withReceipt({ brokerageId: authUserId ? brokerageId : null, userId: authUserId ?? "", action: "buyer.showing_request.create", subject: { type: "contact", id: data.contactId }, riskClass: "COMMUNICATION", detail: { source: data.source ?? null, listing_id: data.listingId ?? null, options: data.preferredDates.length } }, async () => {
    // Build a readable message from preferred dates and notes
    const datesText = data.preferredDates
      .map((d, i) => `Option ${i + 1}: ${d.date} at ${d.time}`)
      .join(", ")
    const msgParts = [
      `Showing request for ${data.propertyAddress}.`,
      datesText ? `Preferred dates: ${datesText}.` : "",
      data.clientNotes ? `Notes: ${data.clientNotes}` : "",
    ].filter(Boolean).join(" ")

    // Use first preferred date/time for the structured date fields
    const firstDate = data.preferredDates[0]

    // Compute requested_end_time (default 30 minute slot) — required by NOT NULL
    const startHHMM = firstDate?.time
    const endHHMM = startHHMM
      ? (() => {
          const [h, m] = startHHMM.split(":").map(Number)
          const total = h * 60 + m + 30
          const eh = Math.floor(total / 60) % 24
          const em = total % 60
          return `${String(eh).padStart(2,"0")}:${String(em).padStart(2,"0")}:00`
        })()
      : null

    const { data: showing, error } = await supabase
      .from("showing_requests")
      .insert({
        listing_id:            data.listingId ?? null,
        contact_id:            data.contactId,
        brokerage_id:          brokerageId,
        // External property fields — populated when listingId is null so the
        // request still has enough context for the buyer agent to act on it.
        property_address:      data.propertyAddress,
        property_city:         data.propertyCity ?? null,
        property_state:        data.propertyState ?? null,
        property_zip:          data.propertyZip ?? null,
        mls_number:            data.mlsNumber ?? null,
        list_price:            data.listPrice ?? null,
        primary_photo_url:     data.primaryPhotoUrl ?? null,
        listing_agent_name:    data.listingAgentName ?? null,
        listing_agent_phone:   data.listingAgentPhone ?? null,
        listing_agent_email:   data.listingAgentEmail ?? null,
        listing_agent_company: data.listingAgentCompany ?? null,
        source:                data.source ?? 'buyer_portal',
        saved_property_id:     data.savedPropertyId ?? null,
        requested_date:        firstDate?.date ?? null,
        requested_start_time:  startHHMM ? `${startHHMM}:00` : null,
        requested_end_time:    endHHMM,
        message:               msgParts,
        status:                "pending",
      })
      .select()
      .single()

    if (error) {
      return { success: false, error: error.message }
    }

    // Create an activities row on the assigned agent's feed so they can confirm or change the time.
    // This is the entry point for the agent to action the request — no calendar_events yet,
    // those are written only when the agent confirms.
    try {
      // Resolve the contact's assigned agent to surface the activity on the right
      // agent's feed.
      //
      // THE FALLBACK USED TO COALESCE TWO DISJOINT ID SPACES. It read
      // `contact?.agent_id ?? authUserId`: `contacts.agent_id` is an AGENTS.id
      // and `authUserId` is a USERS.id, so a contact with no assigned agent put a
      // users id into `activities.agent_id` — a column every agent feed filters
      // by agents.id. The row then belonged to nobody: it either FK-failed or
      // landed where no query looks, and the showing request the buyer just made
      // reached no one. This is the class m350 and m390 were written for.
      //
      // RESOLVE, never `??`. The caller's users id is translated into their
      // agents id; if they have no agents row in this tenant there is no agent
      // feed to write to, and the activity is skipped with a log rather than
      // addressed to an id that cannot match.
      const { data: contact, error: contactErr } = await supabase
        .from("contacts")
        .select("agent_id")
        .eq("id", data.contactId)
        .maybeSingle()
      if (contactErr) {
        console.error(`[showings] could not read the contact's assigned agent (${contactErr.message}) — the request is saved, but no agent feed row was written.`)
      }

      const callerAgentId = authUserId ? await resolveAgentId(supabase, authUserId) : null
      const assignedAgentId = (contact?.agent_id as string | null) ?? callerAgentId
      if (!assignedAgentId) {
        console.error(`[showings] showing request ${data.contactId}: no agents-class id could be resolved for the contact or the caller — nobody was given the request to action.`)
      }

      if (assignedAgentId) {
        // The two console.errors above exist because nobody being handed the
        // request is the failure that matters. A REJECTED row is that same
        // failure and supabase-js reports it as { error }, not a throw.
        const { error: showingRequestActivityError } = await supabase.from("activities").insert({
          brokerage_id:  brokerageId,
          agent_id:      assignedAgentId,
          contact_id:    data.contactId,
          activity_type: "showing_request",
          title:         `Showing request — ${data.propertyAddress}`,
          description:   msgParts,
          scheduled_at:  firstDate?.date
            ? `${firstDate.date}T${firstDate?.time ?? "10:00"}:00`
            : null,
          status:        "pending",
          priority:      "high",
        })
        if (showingRequestActivityError) {
          console.error(`[showings] showing request activity REJECTED (${showingRequestActivityError.message}) — the request is saved, but no agent feed row was written.`)
        }
      }
    } catch { /* non-critical */ }

    // The buyer's showing ask, on the engagement ledger. TENANT-STAMPED, and that is the whole
    // repair: this row's SELECT policy admits the agent side only via
    // has_brokerage_access(brokerage_id) or agent_id = current_user_agent_id(). Written with both
    // columns null — as it was — the ledger entry was readable by the BUYER and by platform
    // admins, and by neither the agent it exists to inform nor their broker. Both columns are
    // nullable so the insert succeeded, which is exactly why nobody noticed.
    //
    // `contactForBBA.agent_id` is the contact's assigned agent and is AGENTS-class, the same class
    // this column FKs — a straight copy, never the auth user id (that is USERS-class and disjoint).
    // The bare try/catch that used to wrap this caught NOTHING: supabase-js RESOLVES a refused
    // write rather than throwing, so a rejected insert left no trace at all.
    const portalActivityRow = {
      brokerage_id:  brokerageId,
      contact_id:    data.contactId,
      agent_id:      contactForBBA?.agent_id ?? null,
      activity_type: "request_showing",
      metadata: {
        property_address:   data.propertyAddress,
        mls_number:         data.mlsNumber ?? null,
        listing_id:         data.listingId ?? null,
        showing_request_id: showing.id,
        source:             data.source ?? 'buyer_portal',
      },
    }
    const { error: portalActivityError } = await supabase
      .from("client_portal_activity")
      .insert(portalActivityRow)
    if (portalActivityError) {
      console.error("[showings] portal activity 'request_showing' NOT recorded:", portalActivityError.message)
    }

    // Notify the assigned (buyer) agent in-app.
    // contacts.agent_id stores agents.id (NOT users.id), but
    // notifications.user_id is the auth.users id. Resolve via the agents
    // table — without this, the notification was inserted with user_id =
    // agents.id and silently never appeared in any user's bell.
    try {
      const { data: contact } = await supabase
        .from("contacts")
        .select("agent_id, first_name, last_name, brokerage_id")
        .eq("id", data.contactId)
        .maybeSingle()
      if (contact && !contact.agent_id && brokerageId) {
        const { notifyLeadDesk } = await import("@/lib/notifications/brokerage-admins")
          const { createServiceClient } = await import("@/lib/supabase/service")
        await notifyLeadDesk(createServiceClient(), brokerageId, { type: "showing.request", title: "Showing request with no agent", body: `${contact.first_name} ${contact.last_name} wants to see ${data.propertyAddress} and has no agent yet.`, entityType: "contact", entityId: data.contactId })
      }
      if (contact?.agent_id) {
        const { data: agentRow } = await supabase
          .from("agents")
          .select("user_id")
          .eq("id", contact.agent_id)
          .maybeSingle()
        if (agentRow?.user_id) {
          await bestEffort(supabase.from("notifications").insert({
            user_id:      agentRow.user_id,
            brokerage_id: brokerageId,
            type:         "showing.request",
            title:        "New showing request",
            body:         `${contact.first_name} ${contact.last_name} wants to see ${data.propertyAddress}. Confirm or reschedule.`,
            entity_type:  "contact",
            entity_id:    data.contactId,
            priority:     "high",
            channel:      "in_app",
          }), "the showing request itself already succeeded; this is only the agent heads-up")
        }
      }
    } catch { /* non-critical */ }

    // For IN-HOUSE listings: also notify the listing agent + the seller
    // contact in their portal. The buyer agent above is one path; the
    // listing-side path is what makes the request actionable on the seller
    // side.
    if (data.listingId) {
      try {
        const { data: listing } = await supabase
          .from("listings")
          .select("agent_id, seller_contact_id, address")
          .eq("id", data.listingId)
          .eq("brokerage_id", brokerageId)
          .maybeSingle()

        if (listing && !listing.agent_id && brokerageId) {
          const { notifyLeadDesk } = await import("@/lib/notifications/brokerage-admins")
          const { createServiceClient } = await import("@/lib/supabase/service")
          await notifyLeadDesk(createServiceClient(), brokerageId, { type: "showing.request.listing", title: "Showing request on a listing with no agent", body: `${data.propertyAddress} — a buyer wants to see it and no listing agent is assigned.`, entityType: "listing", entityId: data.listingId })
        }

        // 1. Listing agent in-app notification
        if (listing?.agent_id) {
          const { data: listingAgentRow } = await supabase
            .from("agents")
            .select("user_id")
            .eq("id", listing.agent_id)
            .maybeSingle()
          if (listingAgentRow?.user_id) {
            await bestEffort(supabase.from("notifications").insert({
              user_id:      listingAgentRow.user_id,
              brokerage_id: brokerageId,
              type:         "showing.request.listing",
              title:        "New showing request on your listing",
              body:         `${data.propertyAddress} — buyer wants to see it. Confirm a time or send alternatives.`,
              entity_type:  "listing",
              entity_id:    data.listingId,
              priority:     "high",
              channel:      "in_app",
            }), "the showing request itself already succeeded; this is only the listing agent heads-up")
          }
        }

        // 2. Seller contact portal notification — surfaces in their
        //    PortalNotificationBell so they see incoming showing requests
        //    on their listing, not just their agent.
        if (listing?.seller_contact_id) {
          await bestEffort(supabase.from("notifications").insert({
            contact_id:   listing.seller_contact_id,
            brokerage_id: brokerageId,
            type:         "showing.request.seller",
            title:        "Showing request on your home",
            body:         `A buyer wants to see ${data.propertyAddress}. Your agent will follow up to confirm a time.`,
            entity_type:  "showing_request",
            entity_id:    showing.id,
            priority:     "high",
            channel:      "in_app",
          }), "the showing request itself already succeeded; this is only the seller's portal heads-up")
        }
      } catch { /* non-critical */ }
    }

    revalidatePath(`/portal/${data.contactId}/properties`)
    revalidatePath(`/portal/${data.contactId}/showings`)
    revalidatePath(`/crm/contacts/${data.contactId}`)

    return { success: true, data: showing }
    }, (error) => ({ success: false as const, error, data: undefined })))
  } catch (error: any) {
    return { success: false, error: error.message }
  }
  })())
}

/**
 * ABSORBED (wave 16) from the retired /api/dashboard/data `showings` branch:
 * the session gate, the tenant boundary, and a refused read reported as a
 * FAILURE instead of an empty list.
 *
 * Three things were wrong and all three are the same family:
 *   · no session of any kind — the contact id came from the caller and was the
 *     only filter, so any signed-in browser could read any brokerage's buyer's
 *     showing history by id;
 *   · both the `if (error)` path and the catch returned `[]`, so a refusal
 *     rendered as "this buyer has never asked to see anything";
 *   · the request rows themselves are not reliably tenant-stamped — the public
 *     landing-page capture in app/actions/listing-landing.ts writes one with no
 *     brokerage anchor at all. So the boundary is enforced on the CONTACT, which
 *     is always stamped, rather than on a column that would silently hide the
 *     agent's own rows. Same shape as documents.ts:getDocuments.
 *
 * The result is now discriminated. hooks/use-contact-dashboard.ts already
 * accepted both shapes, so nothing downstream had to be told.
 */
export async function getShowings(contactId: string) {
  try {
    const ctx = await getAgentContext()
    if (!ctx.isAuthenticated) return { success: false, error: "Not authenticated", showings: [] as any[] }
    if (!ctx.brokerageId) {
      return { success: false, error: "Your account is not linked to a brokerage yet.", showings: [] as any[] }
    }

    const supabase = await createClient()

    // The tenant boundary, session-derived: this contact must be one of ours.
    //
    // `error` is destructured. The previous shape leaned on `!owner` to cover a
    // refused lookup as well as a missing row, and it did fail CLOSED — but it
    // answered an OUTAGE with the word "Forbidden", which reads as a decision
    // somebody made about this caller. It is the same conflation wave 15 removed
    // from lib/portal/require-contact-access.ts: failing closed is the floor,
    // not the whole obligation, and a caller told "Forbidden" will not retry.
    const { data: owner, error: ownerError } = await supabase
      .from("contacts")
      .select("brokerage_id")
      .eq("id", contactId)
      .maybeSingle()

    if (ownerError) {
      console.error("[showings] getShowings tenant check refused:", ownerError.message)
      return {
        success: false,
        error: "We couldn't verify this contact just now — please try again.",
        showings: [] as any[],
      }
    }

    if (!owner || owner.brokerage_id !== ctx.brokerageId) {
      return { success: false, error: "Forbidden", showings: [] as any[] }
    }

    const { data, error } = await supabase
      .from("showing_requests")
      .select("*")
      .eq("contact_id", contactId)
      .order("created_at", { ascending: false })

    if (error) {
      console.error("[showings] getShowings read refused:", error.message)
      return { success: false, error: `Could not load showings: ${error.message}`, showings: [] as any[] }
    }

    return { success: true, showings: (data ?? []) as any[] }
  } catch (error: any) {
    console.error("[showings] getShowings failed:", error?.message)
    return { success: false, error: error?.message ?? "Could not load showings", showings: [] as any[] }
  }
}

/**
 * DELETED (wave 4 slice 2): `updateShowingStatus`.
 *
 * Survivors, all session-gated (`requireCaller`), all listing-tenancy-checked,
 * and all already WIRED to
 * app/components/dashboard/listings/showings/showing-requests-panel.tsx:
 *
 *   approved          → app/actions/seller-showings.ts:approveShowingRequest
 *   denied            → app/actions/seller-showings.ts:denyShowingRequest
 *   needs_reschedule  → app/actions/seller-showings.ts:suggestAlternativeTime
 *   cancelled         → app/actions/showings.ts:cancelShowing (below)
 *
 * Its own doc block claimed two unique capabilities. Both were checked and both
 * were false or harmful:
 *
 *   · "the seller_approved / seller_approved_at stamping … nothing else writes
 *     those columns" — approveShowingRequest has always written both
 *     (seller-showings.ts). A comment is not evidence.
 *   · the `pending` status, which no survivor offers. Not ported: reverting an
 *     approved request to pending would leave the `showings` row,
 *     converted_showing_id, the lifecycle_event and the fired SHOWING_SCHEDULED
 *     event behind it untouched — a badly-implemented extra, so the class was
 *     fixed at the survivor instead of the implementation copied.
 *
 * What it DID have, and what was merged onto the survivors before deleting:
 * the `.select()` + zero-row refusal, so an update RLS refused stops reporting
 * success. approveShowingRequest additionally did not destructure `error` at
 * all, and went on to INSERT a real showings row for an approval that may never
 * have been recorded. suggestAlternativeTime also gained the
 * `status: "needs_reschedule"` write the loser carried.
 *
 * The loser was also the weakest of the four: no authentication check, no
 * listing-tenancy check, no revalidatePath, and none of the approve-path
 * side effects.
 */

// Mark an actual scheduled showing (showings table) as completed. The mobile
// day-panel operates on showings rows, not showing_requests.
export async function completeShowing(showingId: string) {
  try {
    const supabase = await createClient()

    const { data, error } = await supabase
      .from("showings")
      .update({ status: "completed", completed_at: new Date().toISOString() })
      .eq("id", showingId)
      .select("id, brokerage_id, contact_id, listing_id, agent_id")
      .maybeSingle()

    if (error) {
      console.error("Error completing showing:", error)
      return { success: false, error: error.message }
    }

    // SHOWING_COMPLETED — a live notification_rules trigger_event with no
    // emitter: the mobile day-panel marked the row completed and told nobody.
    // Tenant/entity from the row this update just returned; void/catch so a
    // fan-out hiccup never fails the completion the caller is waiting on.
    if (data?.brokerage_id) {
      void emitKernelEvent({
        event:       KernelEvent.SHOWING_COMPLETED,
        brokerageId: data.brokerage_id,
        entityType:  "showing",
        entityId:    data.id,
        contactId:   data.contact_id ?? undefined,
        listingId:   data.listing_id ?? undefined,
        metadata:    { agent_id: data.agent_id },
      }).catch((err) => console.error(`[completeShowing] SHOWING_COMPLETED emit failed for ${data.id}:`, err))
    }

    return { success: true }
  } catch (error: any) {
    console.error("Error in completeShowing:", error)
    return { success: false, error: error.message }
  }
}

export async function createShowing(params: {
  contactId: string
  propertyId: string
  propertyAddress: string
  scheduledDate: string
  scheduledTime: string
  agentId: string
}) {
  try {
    const supabase = await createClient()

    // brokerage_id + requested_date/start/end are NOT NULL on showing_requests.
    const { data: c, error: contactErr } = await supabase
      .from("contacts").select("brokerage_id").eq("id", params.contactId).maybeSingle()
    if (contactErr) {
      console.error("Error loading contact for createShowing:", contactErr)
      return { success: false, error: contactErr.message }
    }

    // ── Buyer financial gate — TENANT SETTING (m377) ───────────────────────
    // No-op unless this brokerage opted in. When it did, an agent creating the
    // showing directly is the same "setting a showing" moment the owner named,
    // so it is gated exactly like the buyer-initiated request path.
    const { data: { user: creator } } = await supabase.auth.getUser()
    const finGate = await guardShowingFinancialGate({
      contactId:   params.contactId,
      brokerageId: c?.brokerage_id ?? null,
      userId:      creator?.id ?? null,
    })
    if (finGate.blocked) {
      return { success: false, error: finGate.reason, errorCode: finGate.errorCode }
    }

    return await withReceipt({ brokerageId: creator?.id ? (c?.brokerage_id ?? null) : null, userId: creator?.id ?? "", action: "buyer.showing.create", subject: { type: "contact", id: params.contactId }, riskClass: "LOW_RISK_WRITE", detail: { listing_id: params.propertyId, scheduled_date: params.scheduledDate } }, async (): Promise<{ success: boolean; showing?: any; error?: string }> => {
    const startTime = `${params.scheduledTime}:00`
    const [eh, em] = params.scheduledTime.split(":").map(Number)
    const endTotal = eh * 60 + em + 30
    const endTime = `${String(Math.floor(endTotal / 60) % 24).padStart(2, "0")}:${String(endTotal % 60).padStart(2, "0")}:00`

    const { data, error } = await supabase
      .from("showing_requests")
      .insert({
        contact_id:           params.contactId,
        brokerage_id:         c?.brokerage_id ?? null,
        listing_id:           params.propertyId, // real column is listing_id
        property_address:     params.propertyAddress,
        requested_date:       params.scheduledDate,
        requested_start_time: startTime,
        requested_end_time:   endTime,
        status:               "approved", // CHECK-valid; "confirmed" is not allowed
        seller_approved:      true,
        seller_approved_at:   new Date().toISOString(),
        source:               "agent_input",
      })
      .select()
      .single()

    if (error) throw error

    revalidatePath(`/portal/${params.contactId}/showings`)
    revalidatePath("/dashboard")

    return { success: true, showing: data }
    }, (error) => ({ success: false as const, error }))
  } catch (error: any) {
    console.error("Error in createShowing:", error)
    return { success: false, error: error.message }
  }
}

// TOMBSTONE (wave 155, lane 155R29; CLAUDE.md §1 case 2 — the functionality lives elsewhere): updateShowing(showingId, updates: any)
// DELETED. It was a mass-assignment door — `{ ...updates }` straight onto showing_requests by id, any column, no gate beyond RLS —
// and nothing imported it (confirmed-showings-list.tsx's `updateShowing` is a local state setter of the same name). Every real
// change to a request has its own verb, each session-gated and tenant-checked: approve / suggest-a-time / deny / complete in
// app/actions/seller-showings.ts (:382 approveShowingRequest, :543 suggestAlternativeTime, :596 denyShowingRequest, :646
// markShowingCompleted — called by app/components/dashboard/listings/showings/showing-requests-panel.tsx:83/101/120 and
// confirmed-showings-list.tsx:130) and cancelShowing below (confirmed-showings-list.tsx:26). Survivor named for the census:
// app/actions/seller-showings.ts:589 suggestAlternativeTime. Nothing merged: a free-form patch is the defect, not a capability.

/**
 * Cancel a showing request (the `cancelled` verb of the request lifecycle —
 * the wave-4 ruling assigned it here beside approveShowingRequest /
 * denyShowingRequest / suggestAlternativeTime in seller-showings.ts).
 *
 * WIRED (lane E2 2026-08-28) to the listing showings console
 * (showing-requests-panel.tsx) — until then nothing could cancel an approved
 * request. Gated at the same time: this had no session check and updated any
 * request by uuid; now the request must resolve into the caller's brokerage
 * (contact first — always stamped — falling back to the listing), and the
 * `.select()` + zero-row refusal stays so an RLS-refused update cannot report
 * success.
 */
export async function cancelShowing(showingId: string, reason?: string) {
  try {
    const ctx = await getAgentContext()
    if (!ctx.isAuthenticated || !ctx.brokerageId) {
      return { success: false, error: "Not authenticated" }
    }

    const supabase = await createClient()

    // The id may be a showing_requests.id, or — from the confirmed-showings
    // list, which renders converted `showings` rows — a showings.id; the
    // request points at its conversion via converted_showing_id.
    const reqSelect =
      "id, brokerage_id, contact_id, listing_id, converted_showing_id, contacts(brokerage_id), listings(brokerage_id)"
    let { data: reqRow, error: reqErr } = await supabase
      .from("showing_requests")
      .select(reqSelect)
      .eq("id", showingId)
      .maybeSingle()
    if (reqErr) return { success: false, error: reqErr.message }
    if (!reqRow) {
      const byConversion = await supabase
        .from("showing_requests")
        .select(reqSelect)
        .eq("converted_showing_id", showingId)
        .maybeSingle()
      if (byConversion.error) return { success: false, error: byConversion.error.message }
      reqRow = byConversion.data
    }
    if (!reqRow) return { success: false, error: "Showing request not found" }

    // Tenant check — via the request's own stamp, contact, or listing.
    const rowTenant =
      (reqRow as any).brokerage_id ??
      (reqRow as any).contacts?.brokerage_id ??
      (reqRow as any).listings?.brokerage_id ??
      null
    if (rowTenant !== ctx.brokerageId) {
      return { success: false, error: "Forbidden" }
    }

    return await withReceipt({ brokerageId: ctx.brokerageId, userId: ctx.userId, agentId: ctx.agentId, action: "buyer.showing_request.cancel", subject: { type: "showing_request", id: (reqRow as any).id as string }, riskClass: "LOW_RISK_WRITE", detail: { converted_showing: !!(reqRow as any).converted_showing_id } }, async () => {
    const { data, error } = await supabase
      .from("showing_requests")
      .update({
        status: "cancelled",
        ...(reason !== undefined ? { seller_notes: reason } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq("id", (reqRow as any).id)
      .select()
      .single()

    if (error) throw error

    // The converted showings row (what the confirmed list renders) must agree —
    // a cancelled request with a still-"confirmed" showing is two truths.
    const convertedId = (reqRow as any).converted_showing_id
    if (convertedId) {
      const { data: cancelledShowings, error: showErr } = await supabase
        .from("showings")
        .update({ status: "cancelled" })
        .eq("id", convertedId)
        .select("id")
      if (showErr) {
        return { success: false, error: `Request cancelled, but the showing row was refused: ${showErr.message}` }
      }
      if (!cancelledShowings || cancelledShowings.length === 0) {
        return { success: false, error: "Request cancelled, but the converted showing row was not found" }
      }
    }

    revalidatePath("/dashboard")

    return { success: true, showing: data }
    }, (error) => ({ success: false as const, error }))
  } catch (error: any) {
    console.error("Error in cancelShowing:", error)
    return { success: false, error: error.message }
  }
}

// TOMBSTONE (§1 keep-one, lane E2 2026-08-28) — `confirmShowing` deleted.
// SURVIVOR: app/actions/seller-showings.ts:approveShowingRequest (wired at
// app/components/dashboard/listings/showings/showing-requests-panel.tsx:83),
// the session-gated, listing-tenancy-checked approval that also converts the
// request into a real `showings` row, stamps converted_showing_id, and fires
// SHOWING_SCHEDULED. What this twin had that the survivor lacked — the
// agent's calendar_events write — was MERGED onto the survivor first. This
// copy had no auth gate, and a stripped-source census found zero callers
// outside the app/actions/index.ts barrel, which itself has zero importers.

// NOTE: getShowingFeedback (by listingId) is canonically defined in seller-updates.ts —
// the showing_requests-based duplicate that lived here wrote/read phantom feedback
// columns and had no live consumer, so it was removed. See app/actions/index.ts.
