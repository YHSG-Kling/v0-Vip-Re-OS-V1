"use server"

import { AUTOMATED_ESTIMATE_METHODS } from "@/lib/home-value/estimate-methods"
import { decideClaimedTenant } from "@/lib/platform/acting-context"
import { emitKernelEvent } from "@/lib/kernel/emit"
import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { KernelEvent } from "@/lib/kernel/events"
// Wave 148 (lane 148B): THE one intake door (C8) + the one consent component's server contract (C15). The separate portal
// invite import (createPortalInviteForContact) is gone — the invite is captureContact's.
import { captureContact, captureConsentedContact, consentGrantsFromComponent, legacyBoxPhoneConsent, resolveConsentBrand } from "@/lib/contact-pipeline/contact-capture"
import { captureAttributionFields } from "@/lib/lead-magnets/attribution"
import { CONTACT_SOURCE_HOME_VALUE } from "@/lib/campaigns/contact-sources"
import { autoEnrollContact } from "@/lib/campaign-sequences/auto-enroll"
import { pushPortalValueCard } from "@/lib/kernel/portal-value"
import {
  LISTING_APPOINTMENT_MIN_LEAD_DAYS,
  LISTING_APPOINTMENT_RULE_PLAIN,
  formatFirstEligibleListingDay,
  earliestListingAppointmentAt,
  decideListingAppointmentBooking,
  listingAppointmentPolicyStamp,
  resolveListingAppointmentTimeZone,
} from "@/lib/home-value/listing-appointment"
import { zonedWallTimeToInstant } from "@/lib/compliance/trid-disclosure-clock"
import { composeHomeValueReportEmail } from "@/lib/home-value/report-email"
import { bestEffort } from "@/lib/db/best-effort"
import { usd } from "@/lib/format/money"
import { HOME_VALUE_PUBLIC_CAP, decidePublicDoor, homeValuePageOptIn, publicCallerIp } from "@/lib/security/public-rate-limit"
import { normalizeAddress } from "@/lib/kernel/compliance/representation-gate"

// ============================================================================
// WHY THIS FILE USES THE SERVICE CLIENT FOR THE PUBLIC LANE
//
// /home-value is an UNAUTHENTICATED marketing page: a homeowner who has never
// logged in fills the form. Every table this lane touches has RLS on, and the
// policies are tenant policies —
//   contacts INSERT              → broker / agent / platform_admin only
//   valuation_requests INSERT    → brokerage_id = current_user_brokerage_id()
//   home_value_estimates I/S     → brokerage_id = current_user_brokerage_id()
//   agents / calendar_events S   → same
// — and current_user_brokerage_id() is `SELECT brokerage_id FROM users WHERE
// id = auth.uid()`, which is NULL for an anonymous visitor. `brokerage_id =
// NULL` is NULL, i.e. not true, so Postgres refused every one of these
// statements. supabase-js RESOLVES a refused query instead of throwing, so the
// whole lane failed quietly: no contact, no request row, no estimate, and a
// result page that reported "Estimate not found" for every submission.
//
// The public surfaces below therefore run on the SERVICE client, exactly like
// the sibling public page app/home-value/[agentSlug]/page.tsx already does. The
// service client bypasses RLS, so tenancy is carried EXPLICITLY: every write
// names brokerage_id, and every read is either brokerage-scoped or keyed on a
// per-row secret the seller was handed (the valuation_request id in their own
// result URL). The authenticated dashboard surfaces at the bottom of this file
// (savePageConfig) keep the session client and their RLS gate.
// ============================================================================

// ============================================================================
// Types
// ============================================================================

interface HomeValueFormData {
  propertyAddress: string
  city: string
  state: string
  zipCode: string
  bedrooms: number
  bathrooms: number
  squareFeet: number
  yearBuilt: number
  condition: string
  propertyType?: string
  firstName: string
  lastName: string
  email: string
  phone: string
  agentSlug?: string
  utmSource?: string
  /** The page's own query string: carries the one paid tag (`ad_campaign_id`), verified at capture. */
  pageQuery?: string
  /**
   * THE ONE CONSENT COMPONENT's submission (C15 — wave 148, lane 148B). The service-delivery box ("contact me about my home
   * value estimate") is required; marketing boxes are optional and per channel. The wording is re-rendered on the server.
   */
  consent?: unknown
  /** @deprecated pre-148 clients only — a bare box with the door's legacy wording. Superseded by `consent`. */
  tcpaConsent?: boolean
  tcpaConsentText?: string
  qualificationData?: {
    sellTimeline?: string
    motivation?: string
    hasAgent?: string
    mortgageStatus?: string
    priceExpectation?: string
    buyAfterSell?: string
    additionalNotes?: string
  }
}

/** A comparable sale as the seller-facing result page renders it. */
// UN-EXPORTED (§1.1, 2026-08-31, lane M4): its readers are the private
// AIValuationResponse and the comp mapping in this file; the seller result
// page consumes the action's inferred return shape, never this name.
interface SellerComp {
  address: string
  sale_price: number
  beds: number
  baths: number
  sqft: number
  price_per_sqft: number
  sale_date: string
  /**
   * Miles from the subject, WHEN THE COMP PROVIDER REPORTS ONE. RentCast — the
   * platform comp source — publishes a real per-comp `distance`, so this is now
   * populated for RentCast-sourced comps. Null still means the provider gave no
   * distance, and the UI must show "—" for it, never a made-up number.
   */
  distance_miles: number | null
  /** Source URL / provider attribution for the comp, when one exists. */
  citation?: string | null
}

interface AIValuationResponse {
  estimated_value_low: number
  estimated_value_mid: number
  estimated_value_high: number
  confidence_score: number
  /**
   * "unknown" is a real answer. It means no market_data row covers this
   * property's ZIP/city yet — which is the truth before a market pull has run.
   * Asserting "stable" in that state is a fabrication the seller cannot check.
   */
  market_trend: "appreciating" | "stable" | "depreciating" | "unknown"
  ai_narrative: string
  comps: SellerComp[]
  /**
   * What actually produced the number, stored to home_value_estimates.methodology:
   *   ai_cma                 — adjusted comparable sales (runAiCma found comps)
   *   rentcast / batchdata   — that provider's automated valuation model (requestPropertyValuation), m1604
   * A legacy `sqft_regional_average` row may exist in the table; nothing writes it any more and no homeowner is shown it.
   */
  methodology: "ai_cma" | "rentcast" | "batchdata"
}

// ============================================================================
// THE CONSENT BRAND + legacy wording (wave 148, lane 148B — C15)
// ============================================================================

/** The words the pre-148 home-value form displayed beside its single box (kept only for a cached old client's record). */
const HOME_VALUE_LEGACY_CONSENT_TEXT =
  "I agree to receive calls, texts, and emails from this brokerage and its agents regarding real estate services. Consent is not required for purchase. Message and data rates may apply."

/** The form's sell-timeline answers → the contacts.timeline CHECK buckets (CLAUDE.md §5: buckets, never 30/60/90). */
const HOME_VALUE_TIMELINE: Readonly<Record<string, string>> = {
  asap: "immediate", immediately: "immediate", "0-3": "1-3_months", "1-3": "1-3_months", "1-3_months": "1-3_months",
  "3-6": "3-6_months", "3-6_months": "3-6_months", "6-12": "6-12_months", "6-12_months": "6-12_months",
  "12+": "12+_months", "12+_months": "12+_months", just_curious: "researching", researching: "researching",
}

/** Who the consent names — THE one rule (lib/contact-pipeline/contact-capture.ts resolveConsentBrand), for the page and the door. */
async function homeValueConsentBrand(svc: ReturnType<typeof createServiceClient>, owner: { agentId: string | null; brokerageId: string | null }): Promise<string> {
  return resolveConsentBrand(svc, owner)
}

/**
 * The name the home-value page's consent component renders (C15). Public on purpose — the landing page renders for an
 * anonymous visitor; it returns only a display name, resolved exactly as the submission door resolves it.
 */
export async function getHomeValueConsentBrand(input: { agentSlug?: string | null; brokerageId?: string | null }): Promise<{ brandName: string }> {
  const svc = createServiceClient()
  let agentId: string | null = null
  let brokerageId: string | null = input.brokerageId ?? null
  if (input.agentSlug) {
    const { data } = await svc.from("agents").select("id, brokerage_id").eq("public_slug", input.agentSlug).maybeSingle()
    if (data) { agentId = (data as { id: string }).id; brokerageId = (data as { brokerage_id: string }).brokerage_id }
  }
  return { brandName: await homeValueConsentBrand(svc, { agentId, brokerageId }) }
}

// ============================================================================
// convertValuationRequestToContact
// ============================================================================

export async function convertValuationRequestToContact(params: {
  requestId: string
}): Promise<{ success: boolean; contactId?: string; error?: string }> {
  // TENANT FROM THE SESSION (§4, 2026-09-02). This took brokerageId / agentId /
  // userId in the BODY and wrote them straight onto a service client — the IDOR
  // shape CLAUDE.md names: any signed-in caller could convert any brokerage's
  // request into a contact owned by any agent. Gate first, then the service
  // client; the request must belong to the caller's brokerage or it does not
  // exist as far as this door is concerned.
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: "Not authenticated" }

  const service = createServiceClient()
  const { data: me, error: meError } = await service
    .from("agents")
    .select("id, brokerage_id")
    .eq("user_id", user.id)
    .maybeSingle()
  if (meError) return { success: false, error: meError.message }
  if (!me?.brokerage_id) return { success: false, error: "No agent profile for this session" }
  const tenant = { brokerageId: me.brokerage_id as string, agentId: me.id as string, userId: user.id }

  try {
    // 1. Load valuation request — scoped to the caller's brokerage
    const { data: request, error: requestError } = await service
      .from("valuation_requests")
      .select("*")
      .eq("id", params.requestId)
      .eq("brokerage_id", tenant.brokerageId)
      .maybeSingle()

    if (requestError || !request) {
      return { success: false, error: "Request not found" }
    }

    if (request.contact_id) {
      return { success: false, error: "Already converted" }
    }

    // 2. The person on the request — what they TYPED, never invented. TOMBSTONE (wave 148, lane 148B): this used to fall
    //    back to "Home" / "Seller" and a fabricated `seller-<id>@pending.local` email, i.e. a contact for a person who does
    //    not exist under that identity (and an unsubscribe / welcome mailed to a dead address). No email and no phone → no
    //    contact; the request stays for a human.
    const qualData = (request.qualification_data as any) ?? {}
    const firstName = String(qualData.firstName ?? "").trim()
    const lastName = String(qualData.lastName ?? "").trim() || null
    const email = String(qualData.email ?? "").trim().toLowerCase() || null
    const phone = String(qualData.phone ?? "").trim() || null
    if (!firstName || (!email && !phone)) {
      return { success: false, error: "This request has no name and email or phone to put on a contact — follow up from the request itself." }
    }

    // 3. ONE DOOR (wave 148, lane 148B — owner ruling 4). TOMBSTONE (orphan doctrine §1.1): the contacts INSERT (no
    //    dedupe — a returning homeowner became a second contact), the separate portal invite with its OWN magic-link email
    //    (a SECOND email on top of captureContact's welcome, which already carries the portal door) and the separate
    //    enrichment queue call are merged onto THE one survivor, lib/contact-pipeline/contact-capture.ts captureContact,
    //    on the service client AFTER the session gate above (CLAUDE.md §4). The converting agent is owner AND creator.
    //    No consent is claimed: a staff conversion is not the homeowner's box.
    let captured: Awaited<ReturnType<typeof captureContact>>
    try {
      captured = await captureContact({
        brokerageId: tenant.brokerageId,
        ownerAgentId: tenant.agentId,
        creatorUserId: tenant.userId,
        source: CONTACT_SOURCE_HOME_VALUE,
        contact_type: "seller",
        first_name: firstName,
        last_name: lastName,
        email,
        phone,
        address: request.property_address ?? null,
        city: request.city ?? null,
        state: request.state ?? null,
        zip_code: request.zip_code ?? null,
        tcpa_consent: false,
      }, { client: service })
    } catch (e) {
      return { success: false, error: e instanceof Error ? e.message : "Failed to create contact" }
    }
    const newContact = { id: captured.contactId }

    // 4. Link request to contact. Counted (§3): a DELETE/UPDATE that matches
    //    nothing also resolves, and an unlinked request would be offered for
    //    conversion again — a second contact for the same seller.
    const { data: linked, error: linkError } = await service
      .from("valuation_requests")
      .update({ contact_id: newContact.id, agent_id: tenant.agentId })
      .eq("id", params.requestId)
      .eq("brokerage_id", tenant.brokerageId)
      .select("id")
    if (linkError) return { success: false, error: `Contact created but request not linked: ${linkError.message}`, contactId: newContact.id }
    if (!linked || linked.length === 0) return { success: false, error: "Contact created but request not linked (no matching row)", contactId: newContact.id }

    // 5–6. The portal invite and the enrichment queue are captureContact's (above) — one invite, one email, one queue row.

    return { success: true, contactId: newContact.id }
  } catch (error: any) {
    console.error("[convertValuationRequestToContact] Error:", error)
    return { success: false, error: error.message ?? "Unexpected error" }
  }
}

// ============================================================================
// submitHomeValueRequest
// ============================================================================

export async function submitHomeValueRequest(formData: HomeValueFormData): Promise<{
  success: boolean
  requestId?: string
  error?: string
}> {
  // PUBLIC, SESSIONLESS lane — see the note at the top of this file. Tenancy is
  // carried explicitly on every statement below.
  const supabase = createServiceClient()

  try {
    const {
      propertyAddress,
      city,
      state,
      zipCode,
      bedrooms,
      bathrooms,
      squareFeet,
      yearBuilt,
      condition,
      propertyType,
      firstName,
      lastName,
      email,
      phone,
    agentSlug,
    utmSource,
    tcpaConsent,
    tcpaConsentText,
    qualificationData,
  } = formData
    const consentRaw = formData.consent

    // Step 1: THE PUBLIC DOOR, before any write or paid call (wave 159, lane SC3e). Cap first; then the tenant comes ONLY
    // from what that tenant published under the agent's public slug. TOMBSTONE (§1.1): the body `brokerageId` fallback (any
    // caller could name the tenant that was billed and received the contact) and the "brokerage's earliest active agent"
    // assignment that only served it. Survivor: lib/security/public-rate-limit.ts homeValuePageOptIn — the slug IS the agent.
    let owner: Awaited<ReturnType<typeof homeValuePageOptIn>> = null
    const door = await decidePublicDoor({
      surface: "home-value-request",
      callerKey: await publicCallerIp(),
      cap: HOME_VALUE_PUBLIC_CAP,
      optIn: async () => (owner = await homeValuePageOptIn(supabase, agentSlug)),
    })
    const opted = owner as Awaited<ReturnType<typeof homeValuePageOptIn>>
    if (!door.allowed || !opted) {
      return {
        success: false,
        error: !door.allowed && door.reason === "rate_limited"
          ? "Too many requests from this connection. Please try again in a few minutes."
          : "This home value page is not available. Please open it from your agent's link.",
      }
    }
    const resolvedBrokerageId: string = opted.brokerageId
    // ID CLASS. agents.id and users.id are different id spaces: the portal invite and the notification both take a USERS
    // id; valuation_requests.agent_id / contacts.agent_id are AGENTS ids. Both come off the one agents row above.
    const resolvedAgentId: string = opted.agentId
    const resolvedAgentUserId: string | null = opted.agentUserId

    // Step 2–3: ONE DOOR, ONE CONSENT COMPONENT (wave 148, lane 148B — owner rulings 3, 4, 12).
    // TOMBSTONE (orphan doctrine §1.1): the `.or("email.eq.<raw>,phone.eq.<raw>")` dedupe (a public form's raw input
    // spliced into the filter grammar), the contacts INSERT with its own tcpa_* stamp and a consent text the browser SENT
    // (which differed from the words the form showed), and the separate enrichment queue call were a second consented
    // intake. Merged onto THE one survivor — captureConsentedContact (C8): captureContact's dedupe (fail-closed; exact email
    // = the same person) → the Contact (seller; the page's agent as owner AND creator — ruling 12) → every ticked box of the
    // ONE consent component recorded with the wording the SERVER re-renders → the welcome → enrichment → the AI ISA desk.
    // Preserved: the phone is kept only with a consent that covers it; no preferred channel is derived from it; a refused dedupe read
    // refuses the submission (never a duplicate).
    const brandName = await homeValueConsentBrand(supabase, { agentId: resolvedAgentId, brokerageId: resolvedBrokerageId })
    let consents: import("@/lib/contact-pipeline/contact-capture").ConsentGrantInput[]
    let consentEvidence: Record<string, unknown>
    const c15 = consentGrantsFromComponent(consentRaw, { door: "home_value", brandName, provided: { email: !!email?.trim(), phone: !!phone?.trim() } })
    if (c15.submission) {
      if (!c15.submission.service_delivery) return { success: false, error: "Please tick the consent box so we may contact you about your home value estimate." }
      consents = c15.grants
      consentEvidence = { ...c15.evidence, wording_hash: c15.wordingHash }
    } else {
      // A pre-148 cached client: the bare box with the door's legacy wording (the text the old form displayed). Recorded
      // with that wording and a legacy version label — never upgraded into a C15 record it was not.
      const legacy = legacyBoxPhoneConsent(tcpaConsent, tcpaConsentText, HOME_VALUE_LEGACY_CONSENT_TEXT)
      consents = [{ family: "phone", given: legacy.given, text: HOME_VALUE_LEGACY_CONSENT_TEXT, textVersion: "home_value_tool:legacy", purposes: ["home_valuation", "requested_information"] }]
      consentEvidence = { consent_component: "legacy_box", client_text_matched: legacy.textMatched }
    }
    const phoneConsented = consents.some((g) => g.family === "phone" && g.given)
    const sellTimeline = HOME_VALUE_TIMELINE[String(qualificationData?.sellTimeline ?? "")] ?? null

    const intake = await captureConsentedContact({
      brokerageId: resolvedBrokerageId,
      ownerAgentId: resolvedAgentId,
      creatorUserId: resolvedAgentUserId,
      source: CONTACT_SOURCE_HOME_VALUE,
      ...captureAttributionFields(String(formData.pageQuery ?? "").slice(0, 2000)),
      first_name: firstName,
      last_name: lastName,
      email: email?.trim().toLowerCase() || null,
      // Only store phone if a consent covering it was given; otherwise omit to prevent calling
      phone: phoneConsented ? phone : null,
      // preferred_channel: not written — this form asks no channel, and a consent is not a preference (stated only; Dec 23 review C, P2-3)
      contact_type: "seller",
      address: propertyAddress ?? null,
      city: city ?? null,
      state: state ?? null,
      zip_code: zipCode ?? null,
      ...(sellTimeline ? { timeline: sellTimeline } : {}),
      ...(propertyType ? { property_type: propertyType } : {}),
      consents,
      intake: {
        channel: "home_value",
        // TCPA provenance keeps the tool's literal (the column records which tool captured consent; contacts.source is canonical).
        consentSource: "home_value_tool",
        sourceUrl: agentSlug ? `/home-value?agent=${agentSlug}` : "/home-value",
        evidence: { ...consentEvidence, utm_source: utmSource ?? null },
        formOwner: resolvedAgentId ? { table: "agents", id: resolvedAgentId } : null,
      },
    }, { client: supabase })
    if (!intake.ok || !intake.contactId) {
      console.error("[home-value] consented intake refused:", intake.refused, intake.reason)
      return { success: false, error: intake.refused === "not_identifiable" ? "Please add your name and an email or phone." : "Failed to create contact" }
    }
    for (const w of intake.warnings) console.warn(`[home-value] consented intake: ${w}`)
    const contactId: string = intake.contactId

    // ── STEP 3b: THE PORTAL LOGIN ────────────────────────────────────────────
    // The ruling: "they will be presented with a contact portal to log in and the
    // report will show up in their portal". This is where that login is issued.
    //
    // TWO DEFECTS CLOSED HERE.
    //
    //  1. WRONG DOOR. This used to call createPortalInviteForContact — a
    //     "use server" action whose FIRST statement is auth.getUser() and which
    //     returns { error: "Unauthorized" } when there is no session. /home-value
    //     is an unauthenticated marketing page, so there never is one: every
    //     home-value seller's portal invite was refused before it did any work.
    //     createSystemPortalInvite is the sibling built for exactly this — a
    //     trusted server flow supplying the authorizing agent's USERS id, which
    //     issuePortalInvite then verifies is in the contact's brokerage.
    //
    //  2. FIRE-AND-FORGET. It was a floating .then() chain on a serverless
    //     request. The response returns, the lambda freezes, and the invite may
    //     never run at all. It is awaited now — issuing a login is part of the
    //     submission, not a side wish.
    //
    // Run for EXISTING contacts too, not only new ones: a returning homeowner is
    // just as entitled to their report, and issuePortalInvite is idempotent (it
    // reuses the open invite row and re-sends the magic link).
    // Wave 148: a NEW contact's portal invite + welcome were issued by captureContact above (one email, carrying the portal
    // door); only a RETURNING homeowner is re-invited here (issuePortalInvite is idempotent and re-sends the magic link).
    let portalInvited = intake.action === "created"
    if (resolvedAgentUserId && intake.action === "merged") {
      const { createSystemPortalInvite } = await import("@/lib/portal/portal-invite-core")
      const invite = await createSystemPortalInvite({
        contactId,
        agentUserId: resolvedAgentUserId,
        sendMagicLink: true,
      }).catch((e: unknown) => ({ success: false, error: String(e) }))
      portalInvited = invite.success === true
      if (!portalInvited) {
        console.error("[home-value] portal invite failed:", (invite as { error?: string }).error)
      }
    } else if (!resolvedAgentUserId) {
      console.error(
        `[home-value] no agent users.id for brokerage=${resolvedBrokerageId} — contact ${contactId} gets no portal login`,
      )
    }

    // Step 4: INSERT valuation_requests with contact_id attached
    const { data: valuationRequest, error: valuationError } = await supabase
      .from("valuation_requests")
      .insert({
        contact_id: contactId,
        property_address: propertyAddress,
        city,
        state,
        zip_code: zipCode,
        bedrooms,
        bathrooms,
        square_feet: squareFeet,
        year_built: yearBuilt,
        condition,
        property_type: propertyType ?? null,
        qualification_data: qualificationData ?? null,
        agent_id: resolvedAgentId,
        brokerage_id: resolvedBrokerageId,
        utm_source: utmSource,
        ref_agent_slug: agentSlug,
      })
      .select("id")
      .single()

    if (valuationError || !valuationRequest) {
      console.error("Error creating valuation request:", valuationError)
      return { success: false, error: "Failed to create valuation request" }
    }

    // WAVE 151 (151E): an EXISTING contact asking what their home is worth is a first-party seller fact on the SAME contact —
    // the moving-moment arbiter reassesses need and timing (never a new Lead, never a provider call). A brand-new contact
    // is already the C8 intake's business (its welcome / speed-to-lead baton), so only the merged case re-enters here.
    if (intake.action === "merged") {
      const { reassessExistingContact } = await import("@/lib/intent/movement-signals")
      const reassessed = await reassessExistingContact(supabase as never, {
        brokerageId: resolvedBrokerageId,
        contactId,
        change: { kind: "valuation_request", referenceId: String((valuationRequest as { id: string }).id), summary: "asked what their home is worth on the home-value tool", at: new Date().toISOString() },
        capturedBy: "person",
      }).catch((e: unknown) => ({ status: "refused" as const, reason: e instanceof Error ? e.message : String(e) }))
      if (reassessed.status === "refused") console.error(`[home-value] existing-contact reassessment refused: ${reassessed.reason}`)
    }

    // ── Kernel OS seller intake chain ────────────────────────────────────────
    // Home value form submitters have given explicit TCPA consent and are
    // created as contacts directly above. No raw_scraped_leads row is needed —
    // that table is for unauthenticated/non-consented inbound signals.
    // The lifecycle_event (Step 8) and agent notification (Step 9) below are
    // sufficient for Kernel to pick up this contact.

    // Activity for immediate agent CRM visibility
    if (resolvedAgentId) {
      await bestEffort(
        supabase.from("activities").insert({
          activity_type: "home_value_request_received",
          title: `Home value request: ${firstName} ${lastName}`,
          description: `${propertyAddress}, ${city}, ${state}`,
          notes: JSON.stringify({
            email,
            phone: phoneConsented ? phone : null,
            sell_timeline: qualificationData?.sellTimeline ?? null,
            motivation: qualificationData?.motivation ?? null,
            valuation_request_id: valuationRequest.id,
          }),
          contact_id: contactId,
          agent_id: resolvedAgentId,
          brokerage_id: resolvedBrokerageId,
          entity_type: "contact",
          status: "pending",
          priority: qualificationData?.sellTimeline === "immediately" ? "high" : "medium",
        }),
        "the contact, the valuation_request and the lifecycle event are all already committed and error-checked above; this row only front-runs them onto the agent's CRM feed, so it must not fail a home-value request the consumer has already submitted",
      )
    }

    // Step 5: Generate the estimate from adjusted comparable sales (runAiCma).
    // brokerageId is required — it is what meters the comp pull against the
    // tenant. contactId lets the CMA engine attribute the run to this seller.
    // NEVER PAY TWICE FOR ONE HOME (wave 159, lane SC3e): this tenant's own unexpired estimate for the same address is
    // linked to the new request (a copy that keeps the ORIGINAL expiry, so the 30 days never roll). A refused lookup
    // spends nothing.
    const reusable = await findUnexpiredEstimate(supabase, resolvedBrokerageId, { propertyAddress, city, state, zipCode })
    if (!reusable.ok) return { success: false, error: "We could not prepare your estimate just now. Please try again." }
    const made = reusable.estimate ? { ok: true as const, estimate: reusable.estimate as StoredValuation } : await generateAIValuation({
      propertyAddress,
      city,
      state,
      zipCode,
      bedrooms,
      bathrooms,
      squareFeet,
      yearBuilt,
      condition,
      propertyType: propertyType ?? null,
      brokerageId: resolvedBrokerageId,
      contactId,
      supabase,
    })
    let aiValuation: StoredValuation | null = made.ok ? made.estimate : null
    let noValueReason: string | null = made.ok ? null : made.reason

    // Step 6: INSERT home_value_estimates
    //
    // estimated_equity stays NULL. It used to be written as mid × 0.3 — a flat
    // "default assumption" that every seller holds 30% equity. The form never
    // asks for a mortgage balance, so equity is not derivable from anything on
    // this record, and a made-up number sitting in a column named
    // estimated_equity is exactly the kind of value a later reader treats as
    // measured. Nothing reads it today; when a real payoff figure is collected,
    // fill it from that.

    // The insert RETURNS the row as the database stored it. Everything downstream
    // — the portal card and the email — reads THIS, not `aiValuation`. Same row,
    // one set of figures, so the two surfaces cannot disagree and neither one
    // recomputes a value the record does not hold.
    // No value → no estimate row, no number on any surface. The reason travels with the event, the activity and the notice.
    let storedEstimate: StoredHomeValueEstimate | null = null
    if (aiValuation) {
    const { data: stored, error: estimateError } = await supabase
      .from("home_value_estimates")
      .insert({
        valuation_request_id: valuationRequest.id,
        contact_id: contactId,
        brokerage_id: resolvedBrokerageId,
        property_address: propertyAddress,
        estimated_value_low: aiValuation.estimated_value_low,
        estimated_value_mid: aiValuation.estimated_value_mid,
        estimated_value_high: aiValuation.estimated_value_high,
        estimated_equity: null,
        confidence_score: aiValuation.confidence_score,
        // The method that actually produced the number — 'ai_cma' only when
        // adjusted comparable sales backed it.
        methodology: aiValuation.methodology,
        comps_json: aiValuation.comps,
        market_trend: aiValuation.market_trend,
        ai_narrative: aiValuation.ai_narrative,
        ...(aiValuation.generated_at ? { generated_at: aiValuation.generated_at } : {}),
        expires_at: aiValuation.expires_at ?? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(), // 30 days
      })
      .select(
        "id, property_address, estimated_value_low, estimated_value_mid, estimated_value_high, confidence_score, methodology, market_trend, ai_narrative, comps_json",
      )
      .single()

    if (estimateError?.code === "23514") {
      // The store does not admit this method yet (m1604 not applied): no number is shown rather than a mislabelled one.
      noValueReason = `the ${aiValuation.methodology} estimate could not be stored under its own method (${estimateError.message})`.slice(0, 400)
      aiValuation = null
    } else if (estimateError || !stored) {
      console.error("Error creating estimate:", estimateError)
      return { success: false, error: "Failed to create estimate" }
    } else {
      storedEstimate = stored as StoredHomeValueEstimate
    }
    }

    // Step 7: UPDATE contacts.home_value_estimate
    if (storedEstimate) {
    const { error: contactValueError } = await supabase
      .from("contacts")
      .update({ home_value_estimate: storedEstimate.estimated_value_mid })
      .eq("id", contactId)
    if (contactValueError) {
      console.error("[home-value] contacts.home_value_estimate write failed:", contactValueError.message)
    } else if (resolvedBrokerageId) {
      // FIELD PROVENANCE (wave 100, lane 100C — THE ONE writer): the value's method is its source.
      const { stampFieldProvenance } = await import("@/lib/lead-pipeline/enrichment-column-map")
      const { persistFieldProvenance } = await import("@/lib/enrichment/field-provenance-store")
      const prov = await persistFieldProvenance(supabase, { table: "contacts", id: contactId, brokerageId: resolvedBrokerageId }, stampFieldProvenance(["home_value_estimate"], {
        source: storedEstimate.methodology ?? "home_value_estimate",
        capability: "property.avm",
        purpose: "valuation",
        matchConfidence: storedEstimate.confidence_score ?? null,
      }))
      if (!prov.ok) console.warn("[home-value] home_value_estimate provenance not recorded:", prov.error)
    }
    }

    if (noValueReason) {
      console.warn(`[home-value] request ${valuationRequest.id}: no value shown — ${noValueReason}`)
      const { error: whyError } = await supabase.from("activities").insert({
        activity_type: "home_value_request_received", title: "No automated home value — prepare it",
        description: `${propertyAddress}: ${noValueReason}`, contact_id: contactId, agent_id: resolvedAgentId,
        brokerage_id: resolvedBrokerageId, entity_type: "contact", status: "pending", priority: "high",
      })
      if (whyError) console.error("[home-value] the no-value reason was not recorded as an activity:", whyError.message)
    }

    // Step 8: EMIT HOME_VALUE_CONTACT_CREATED kernel event
    // Audit row + reactor (integrator, 2026-09-03 — was a bare insert; the
    // sessionless public lane passes the tenant it resolved explicitly).
    const { error: emitErr } = await emitKernelEvent({
      brokerageId: resolvedBrokerageId,
      entityType: "contact",
      entityId: contactId,
      event: KernelEvent.HOME_VALUE_CONTACT_CREATED,
      contactId,
      metadata: {
        request_id: valuationRequest.id,
        estimated_value: aiValuation?.estimated_value_mid ?? null,
        ...(noValueReason ? { valuation_unavailable: noValueReason } : {}),
        property_address: propertyAddress,
      },
    })
    if (emitErr) console.error(`[home-value] HOME_VALUE_CONTACT_CREATED emit refused for contact ${contactId}: ${emitErr}`)

    // Step 9: Notify the assigned agent via the notifications table.
    // notifications.user_id is a USERS id — resolved once above, not re-fetched
    // and not substituted with the agents id.
    if (resolvedAgentUserId) {
      const { error: notifyError } = await supabase.from("notifications").insert({
        user_id: resolvedAgentUserId,
        brokerage_id: resolvedBrokerageId,
        type: "home_value_lead",
        title: "New Home Value Request",
        body: `${firstName} ${lastName} requested a home value for ${propertyAddress}, ${city || zipCode}. Timeline: ${qualificationData?.sellTimeline ?? "unknown"}. Motivation: ${qualificationData?.motivation ?? "unknown"}. ${noValueReason ? "No automated value was available: prepare it for them." : "Review and start a drip campaign."}`,
        entity_type: "contact",
        entity_id: contactId,
        priority: "high",
        is_read: false,
        channel: "in_app",
      })
      if (notifyError) {
        console.error("[home-value] agent notification write failed:", notifyError.message)
      }
    }

    // ── Step 9b: THE REPORT REACHES THE SELLER — portal card, then email ──────
    // Both are driven off `storedEstimate` (the row as written) and both offer
    // the ≥7-day listing appointment. Neither is allowed to break the
    // submission: the seller already has their result page either way.
    if (storedEstimate) await deliverHomeValueReport({
      supabase,
      brokerageId: resolvedBrokerageId,
      contactId,
      requestId: valuationRequest.id,
      firstName,
      recipientEmail: email,
      agentUserId: resolvedAgentUserId,
      agentId: resolvedAgentId,
      portalInvited,
      estimate: storedEstimate,
    })

    // Step 10: AUTONOMOUS ENROLMENT. This used to look for a sequence by
    // `trigger_event = 'home_value_submitted'` OR `sequence_type = 'seller_nurture'`
    // — neither is a value its column's CHECK admits, so the lookup matched
    // nothing on every run and no home-value capture was ever enrolled in
    // anything. The sequence is now selected by (source_key, persona), the
    // discriminator m293 added, and the enroller is shared with the lead-magnet
    // capture so the two cannot drift apart again.
    await autoEnrollContact(supabase, {
      brokerageId: resolvedBrokerageId,
      contactId,
      source: CONTACT_SOURCE_HOME_VALUE,
      contactType: "seller",
      // Persona (first_time / downsize / divorce / probate / …) is the SITUATION,
      // and a home-value form does not reveal it. Left null so a persona-agnostic
      // seller sequence is chosen; the ISA/campaign managers set it later from
      // the qualification answers, and the next situational touch keys on it.
      contactPersona: null,
      enrolledBy: resolvedAgentId ?? null,
    })

    // Step 11: Return requestId for redirect
    return { success: true, requestId: valuationRequest.id }
  } catch (error) {
    console.error("Error in submitHomeValueRequest:", error)
    return { success: false, error: "An unexpected error occurred" }
  }
}

// ============================================================================
// findUnexpiredEstimate — the same home, inside its 30 days, for THIS tenant
// ============================================================================

type StoredValuation = AIValuationResponse & { generated_at?: string | null; expires_at?: string | null }

/** Street (unit kept — two condos in one building are two homes) + ZIP5, else city + state. */
function sameHomeKey(a: { address: unknown; city: unknown; state: unknown; zip: unknown }): string | null {
  const street = normalizeAddress(a.address)
  if (!street) return null
  const zip5 = String(a.zip ?? "").replace(/\D/g, "").slice(0, 5)
  return `${street}|${zip5.length === 5 ? zip5 : normalizeAddress(`${a.city ?? ""} ${a.state ?? ""}`) ?? ""}`
}

async function findUnexpiredEstimate(
  svc: ReturnType<typeof createServiceClient>,
  brokerageId: string,
  home: { propertyAddress: string; city: string; state: string; zipCode: string },
): Promise<{ ok: true; estimate: StoredValuation | null } | { ok: false }> {
  const wanted = sameHomeKey({ address: home.propertyAddress, city: home.city, state: home.state, zip: home.zipCode })
  if (!wanted) return { ok: true, estimate: null }
  const houseNumber = /\d+/.exec(home.propertyAddress)?.[0]
  let query = svc
    .from("home_value_estimates")
    .select("property_address, estimated_value_low, estimated_value_mid, estimated_value_high, confidence_score, methodology, comps_json, market_trend, ai_narrative, generated_at, expires_at, valuation_requests(city, state, zip_code)")
    .eq("brokerage_id", brokerageId)
    // Only a real valuation is reused. The sqft_regional_average fallback is the submitter's own square feet times a flat rate
    // (written when the comps lookup fails or is budget-blocked): reusing it would serve one visitor's guess — or a hostile
    // one — to the next person who asks about that home for 30 days.
    // The one list the report reads too.
    .in("methodology", AUTOMATED_ESTIMATE_METHODS)
    .gt("expires_at", new Date().toISOString())
  if (houseNumber) query = query.ilike("property_address", `%${houseNumber}%`)
  const { data, error } = await query.order("generated_at", { ascending: false }).limit(200)
  if (error) {
    console.error("[home-value] unexpired estimate lookup refused:", error.message)
    return { ok: false }
  }
  const row = ((data ?? []) as any[]).find((r) => {
    const vr = Array.isArray(r.valuation_requests) ? r.valuation_requests[0] : r.valuation_requests
    return sameHomeKey({ address: r.property_address, city: vr?.city, state: vr?.state, zip: vr?.zip_code }) === wanted
      && typeof r.estimated_value_mid === "number"
  })
  if (!row) return { ok: true, estimate: null }
  return {
    ok: true,
    estimate: {
      estimated_value_low: row.estimated_value_low,
      estimated_value_mid: row.estimated_value_mid,
      estimated_value_high: row.estimated_value_high,
      confidence_score: row.confidence_score,
      market_trend: row.market_trend,
      ai_narrative: row.ai_narrative,
      comps: row.comps_json ?? [],
      methodology: row.methodology,
      generated_at: row.generated_at,
      expires_at: row.expires_at,
    },
  }
}

// ============================================================================
// deliverHomeValueReport — the report reaches the seller on BOTH surfaces
//
// "the report will show up in their portal and also an email will be sent with
//  it both the email and the portal will be given a way to schedule a listing
//  appotintment as well"
//
// ONE source of figures: the `home_value_estimates` row exactly as it was
// stored. Nothing here recomputes a value, and if the row does not carry a
// usable range nothing is sent at all — an empty report is honest, a fabricated
// one is not.
//
// Not exported: it is one step of the submission, not a separate capability, and
// a "use server" module may only export async functions that are real actions.
// ============================================================================

/** The stored columns both surfaces render. Shaped by the insert's .select(). */
interface StoredHomeValueEstimate {
  id: string
  property_address: string | null
  estimated_value_low: number | null
  estimated_value_mid: number | null
  estimated_value_high: number | null
  confidence_score: number | null
  methodology: string | null
  market_trend: string | null
  ai_narrative: string | null
  comps_json: unknown
}

async function deliverHomeValueReport(args: {
  supabase: ReturnType<typeof createServiceClient>
  brokerageId: string
  contactId: string
  requestId: string
  firstName: string
  recipientEmail: string
  agentUserId: string | null
  agentId: string | null
  portalInvited: boolean
  estimate: StoredHomeValueEstimate
}): Promise<void> {
  const { estimate } = args

  const low = args.estimate.estimated_value_low
  const mid = args.estimate.estimated_value_mid
  const high = args.estimate.estimated_value_high

  // No range means no report. Say nothing rather than send a blank or a guess.
  if (typeof low !== "number" || typeof mid !== "number" || typeof high !== "number") {
    console.error(
      `[home-value] estimate ${estimate.id} carries no value range — no portal card and no email sent`,
    )
    return
  }

  const address = estimate.property_address ?? "your home"
  // The rule in the ONE plain phrase and the first eligible day, judged in the brokerage market's zone — the zone the
  // booking door judges in (wave 157 round 2: this card said "at least 7 days out").
  const { data: brkZoneRow, error: brkZoneErr } = await args.supabase.from("brokerages").select("state").eq("id", args.brokerageId).maybeSingle()
  if (brkZoneErr) console.error(`[home-value] brokerage state unreadable for the first-eligible-day line: ${brkZoneErr.message}`)
  const firstEligibleDay = formatFirstEligibleListingDay(new Date(), resolveListingAppointmentTimeZone({ brokerageState: (brkZoneRow as { state?: string | null } | null)?.state ?? null }).zone)
  const compsCount = Array.isArray(estimate.comps_json) ? estimate.comps_json.length : 0
  // TOMBSTONE (§1.1, 2026-09-08): local `usd` lived here; survivor lib/format/money.ts:usd

  // ── 1. THE PORTAL ────────────────────────────────────────────────────────
  // transparency_updates is the portal's "what's happening" feed — the same
  // table the kernel fan-out and the offer net sheet write, rendered by
  // RecentUpdatesFeed on the buyer / seller / lifetime homes. pushPortalValueCard
  // is the shared primitive for it: is_visible_to_client = true (an invisible
  // card defeats the point) and idempotent per (contact, update_type, day).
  // The full report itself is rendered by <HomeValueReportCard> on the portal
  // home, which reads this same home_value_estimates row.
  const card = await pushPortalValueCard(
    {
      brokerageId: args.brokerageId,
      contactId: args.contactId,
      title: "Your home value report is ready",
      summary:
        `We estimate ${address} at ${usd(mid)} — a range of ${usd(low)} to ${usd(high)}. ` +
        `Open your portal to see how we got there, and to book a listing appointment when you're ready ` +
        `(we schedule those ${LISTING_APPOINTMENT_RULE_PLAIN} — the earliest is ${firstEligibleDay}).`,
      updateType: "home_value_report",
      metadata: {
        home_value_estimate_id: estimate.id,
        valuation_request_id: args.requestId,
        methodology: estimate.methodology,
        confidence_score: estimate.confidence_score,
      },
    },
    args.supabase,
  )
  if (!card.pushed && card.reason !== "duplicate_within_window") {
    console.error(`[home-value] portal card not written for contact ${args.contactId}: ${card.reason}`)
  }

  // ── 2. THE EMAIL ─────────────────────────────────────────────────────────
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "")
  if (!appUrl) {
    // Same discipline the pre-listing drip uses: refuse to email links that
    // resolve nowhere rather than send a report the seller cannot open.
    console.error(
      "[home-value] NEXT_PUBLIC_APP_URL is not configured — refusing to email a report whose links resolve nowhere",
    )
    return
  }
  const reportUrl = `${appUrl}/home-value/result/${args.requestId}`

  // Who it comes from, for the closing line. users.id → first/last name.
  let agentName: string | null = null
  if (args.agentUserId) {
    const { data: agentUser, error: agentUserError } = await args.supabase
      .from("users")
      .select("first_name, last_name")
      .eq("id", args.agentUserId)
      .maybeSingle()
    if (agentUserError) {
      console.error("[home-value] agent name lookup refused:", agentUserError.message)
    } else if (agentUser) {
      agentName = [agentUser.first_name, agentUser.last_name].filter(Boolean).join(" ") || null
    }
  }

  const composed = composeHomeValueReportEmail({
    firstName: args.firstName,
    propertyAddress: address,
    estimatedValueLow: low,
    estimatedValueMid: mid,
    estimatedValueHigh: high,
    confidenceScore: estimate.confidence_score,
    methodology: estimate.methodology,
    marketTrend: estimate.market_trend,
    compsCount,
    aiNarrative: estimate.ai_narrative,
    reportUrl,
    firstEligibleDay,
    // Only offered when a portal login was actually issued — a "log in to your
    // portal" link for a contact with no invite is a dead end.
    portalUrl: args.portalInvited ? `${appUrl}/portal/${args.contactId}` : null,
    // The ≥7-day scheduler lives on the same report page the seller already owns,
    // so the email's way in works with no login.
    listingAppointmentUrl: `${reportUrl}#listing-appointment`,
    agentName,
  })

  // THE GATE. dispatchEmail — never a provider call — so suppression, the
  // contact's consent posture, quiet hours and de-confliction all fire. The
  // homeowner asked for this specific report on this specific address and gave
  // TCPA consent on the form, so the purpose is TRANSACTIONAL, not campaign.
  const { dispatchEmail } = await import("@/lib/providers/dispatch")
  const sent = await dispatchEmail({
    brokerageId: args.brokerageId,
    contactId: args.contactId,
    // A USERS id — assembleEmail runs its signature waterfall off this. Passing
    // the agents id here would silently skip the agent + team signature tiers.
    userId: args.agentUserId ?? undefined,
    to: args.recipientEmail,
    subject: composed.subject,
    html: composed.html,
    text: composed.text,
    channelPurpose: "transactional",
    systemSource: "home_value_report",
    metadata: {
      home_value_estimate_id: estimate.id,
      valuation_request_id: args.requestId,
    },
  }).catch((e: unknown) => ({ success: false, providerKey: "exception", error: String(e) }))

  if (!sent.success) {
    console.error(`[home-value] report email not delivered to contact ${args.contactId}: ${sent.error}`)
  }
}

// ============================================================================
// getHomeValueResult
// ============================================================================

export async function getHomeValueResult(requestId: string) {
  // PUBLIC read — the seller reaches this page straight off the form with no
  // session. Scoped by the valuation_request id, which is a per-row secret only
  // the seller was handed (it is their own result URL).
  const supabase = createServiceClient()

  const { data: estimate, error } = await supabase
    .from("home_value_estimates")
    .select(`
      *,
      valuation_requests (
        property_address,
        city,
        state,
        zip_code,
        bedrooms,
        bathrooms,
        square_feet,
        year_built,
        condition,
        ref_agent_slug,
        brokerage_id,
        contact_id
      )
    `)
    .eq("valuation_request_id", requestId)
    .order("generated_at", { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error) return { success: false, error: "Estimate not found" }
  // No estimate, or only a legacy flat-rate one: the request is real and no figure is shown.
  if (!estimate || estimate.methodology === "sqft_regional_average") return homeValuePending(supabase, requestId)

  // If agent slug, fetch agent info
  let agent = null
  const agentSlug = estimate.valuation_requests?.ref_agent_slug

  if (agentSlug) {
    const { data: agentData, error: agentError } = await supabase
      .from("agents")
      .select("id, phone_mobile, profile_image_url, users(first_name, last_name, email)")
      .eq("public_slug", agentSlug)
      .maybeSingle()

    if (agentError) {
      console.error("[home-value] result-page agent read refused:", agentError.message)
    } else if (agentData) {
      const agentUser = (agentData.users as any) ?? null
      agent = {
        id: agentData.id,
        first_name: agentUser?.first_name ?? null,
        last_name: agentUser?.last_name ?? null,
        phone_mobile: agentData.phone_mobile ?? null,
        email: agentUser?.email ?? null,
        profile_image_url: agentData.profile_image_url ?? null,
      }
    }
  }

  const vr = estimate.valuation_requests as any
  const resolvedContactId: string | null = estimate.contact_id ?? vr?.contact_id ?? null

  // THE HOMEOWNER'S OWN NAME. The booking cards stamp it on the appointment and
  // into the agent's notification ("<name> booked a listing appointment"). The
  // page used to pass the AGENT's name into that slot, so every booking told the
  // agent they had booked with themselves. Distinct identities, resolved here.
  let contactName: string | null = null
  if (resolvedContactId) {
    const { data: contactRow, error: contactRowError } = await supabase
      .from("contacts")
      .select("first_name, last_name")
      .eq("id", resolvedContactId)
      .maybeSingle()
    if (contactRowError) {
      console.error("[home-value] result-page contact read refused:", contactRowError.message)
    } else if (contactRow) {
      contactName = [contactRow.first_name, contactRow.last_name].filter(Boolean).join(" ") || null
    }
  }

  return {
    success: true,
    requestId,
    contactName,
    estimate: {
      id: estimate.id,
      propertyAddress: estimate.property_address,
      estimatedValueLow: estimate.estimated_value_low,
      estimatedValueMid: estimate.estimated_value_mid,
      estimatedValueHigh: estimate.estimated_value_high,
      estimatedEquity: estimate.estimated_equity,
      confidenceScore: estimate.confidence_score,
      methodology: estimate.methodology,
      comps: estimate.comps_json || [],
      marketTrend: estimate.market_trend,
      aiNarrative: estimate.ai_narrative,
      generatedAt: estimate.generated_at,
      expiresAt: estimate.expires_at,
      propertyDetails: estimate.valuation_requests,
    },
    brokerageId: vr?.brokerage_id ?? null,
    contactId: resolvedContactId,
    agent,
    // WAVE 156 (156I r3, directive row 4): the tenant's PUBLISHED seller net-sheet calculator (lane 156H's artifact), when one
    // exists — the page links it; none published → null, and nothing new is offered (never default-rate math).
    sellerNetCalculator: await publishedSellerNetCalculator(supabase, vr?.brokerage_id ?? null),
  }
}

/** A request with no value to show: who will prepare it, and nothing that looks like a number. */
async function homeValuePending(supabase: ReturnType<typeof createServiceClient>, requestId: string) {
  const { data: request, error } = await supabase.from("valuation_requests")
    .select("property_address, brokerage_id, contact_id, agent_id, ref_agent_slug").eq("id", requestId).maybeSingle()
  if (error || !request) return { success: false as const, error: "Estimate not found" }
  const [agentRead, contactRead] = await Promise.all([
    request.agent_id ? supabase.from("agents").select("users(first_name)").eq("id", request.agent_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
    request.contact_id ? supabase.from("contacts").select("first_name, last_name").eq("id", request.contact_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
  ])
  if (agentRead.error || contactRead.error) console.error("[home-value] pending-result name read refused:", agentRead.error?.message ?? contactRead.error?.message)
  const contact = contactRead.data as { first_name?: string | null; last_name?: string | null } | null
  return {
    success: true as const,
    requestId,
    estimate: null,
    pendingLine: `${firstNameOf(agentRead.data) || "Your agent"} will prepare your value.`,
    propertyAddress: (request.property_address as string | null) ?? "your home",
    agentSlug: (request.ref_agent_slug as string | null) ?? null,
    brokerageId: (request.brokerage_id as string | null) ?? null,
    contactId: (request.contact_id as string | null) ?? null,
    contactName: [contact?.first_name, contact?.last_name].filter(Boolean).join(" ") || null,
  }
}

/** The tenant's published seller net-sheet calculator (lib/calculators/artifact.ts listPublishedCalculators), or null. */
async function publishedSellerNetCalculator(svc: ReturnType<typeof createServiceClient>, brokerageId: string | null): Promise<{ slug: string; title: string } | null> {
  if (!brokerageId) return null
  try {
    const { listPublishedCalculators } = await import("@/lib/calculators/artifact")
    const notes: string[] = []
    const found = (await listPublishedCalculators(svc as never, brokerageId, notes)).find((c) => c.kind === "seller_net_sheet")
    if (notes.length) console.error("[home-value] published calculators:", notes.join("; "))
    return found ? { slug: found.slug, title: found.title } : null
  } catch (e) {
    console.error("[home-value] published calculators not read:", e instanceof Error ? e.message : String(e))
    return null
  }
}

// ============================================================================
// AI Valuation Generation
// ============================================================================

/** Seller-facing condition wording → the 1-5 grade the adjustment engine uses. */
const CONDITION_GRADE: Record<string, number> = {
  excellent: 5,
  good:      4,
  fair:      3,
  poor:      2,
}

/** runAiCma only adjusts against these three; anything else has no rate table. */
function cmaPropertyType(raw: string | null | undefined): "single_family" | "condo" | "townhouse" | null {
  return raw === "single_family" || raw === "condo" || raw === "townhouse" ? raw : null
}

/**
 * Market direction from the market_data OBSERVATION, never from a model's guess.
 * Narrowest geography first (ZIP, then city+state) and only rows carrying a
 * 1-year price trend. No row → "unknown", which the result page renders as
 * "Market trend not yet available" rather than inventing a direction.
 */
async function resolveMarketTrend(
  supabase: ReturnType<typeof createServiceClient>,
  where: { zipCode?: string | null; city?: string | null; state?: string | null }
): Promise<AIValuationResponse["market_trend"]> {
  const read = async (col: "zip_code" | "city", value: string) => {
    let q = supabase
      .from("market_data")
      .select("price_trend_pct_1yr")
      .eq(col, value)
      .not("price_trend_pct_1yr", "is", null)
      .order("data_date", { ascending: false })
      .limit(1)
    if (col === "city" && where.state) q = q.eq("state", where.state)
    const { data, error } = await q.maybeSingle()
    if (error) {
      console.error("[home-value] market_data read refused:", error.message)
      return null
    }
    return data?.price_trend_pct_1yr ?? null
  }

  const pct = (where.zipCode ? await read("zip_code", where.zipCode) : null)
    ?? (where.city ? await read("city", where.city) : null)

  if (pct == null) return "unknown"
  // ±1% over a year is noise, not a direction.
  if (pct > 1) return "appreciating"
  if (pct < -1) return "depreciating"
  return "stable"
}

/**
 * SELLER VALUATION — adjusted comparable sales, or an honestly-labelled fallback.
 *
 * This used to ask a chat model to "Provide exactly 3 comparable sales" and wrote
 * whatever came back into home_value_estimates.comps_json, which the public result
 * page renders as "N similar properties recently sold near you" — addresses, sale
 * prices and sale dates that no transaction ever produced, shown to a homeowner as
 * fact. It also stamped methodology:'ai_cma' while doing nothing of the kind.
 *
 * The real CMA engine already existed: lib/cma/ai-cma-orchestrator.runAiCma —
 * grounded comp sourcing with citations, state appraiser-guideline adjustment
 * rates applied per comp deterministically, a value range derived from the
 * ADJUSTED prices, confidence from comp count + similarity + spread, and its own
 * disclaimers. It is what the workflow AVM/CMA adapter and the listing-presentation
 * builder already use. This lane now uses it too, so there is one valuation
 * method in the product instead of two.
 *
 * When no comps come back, THE ONE valuation capability is asked (requestPropertyValuation, lib/avm/provider-chain.ts —
 * architectural law 3). When it does not answer either, there is NO number: the homeowner is told the agent will prepare the
 * value, and the reason is recorded.
 * TOMBSTONE (§1.3, wave 160 F6, integrator ruling: never show a flat-rate figure): the square-feet × $200 fallback, its
 * constant and its narrative lived here. Survivor: lib/avm/provider-chain.ts:requestPropertyValuation.
 */
async function generateAIValuation(propertyData: {
  propertyAddress: string
  city: string
  state: string
  zipCode: string
  bedrooms: number
  bathrooms: number
  squareFeet: number
  yearBuilt: number
  condition: string
  propertyType?: string | null
  brokerageId: string
  contactId?: string | null
  agentUserId?: string | null
  supabase: ReturnType<typeof createServiceClient>
}): Promise<{ ok: true; estimate: AIValuationResponse } | { ok: false; reason: string }> {
  const marketTrend = await resolveMarketTrend(propertyData.supabase, {
    zipCode: propertyData.zipCode,
    city: propertyData.city,
    state: propertyData.state,
  })

  try {
    const { runAiCma } = await import("@/lib/cma/ai-cma-orchestrator")
    const cma = await runAiCma({
      mode: "standard",
      brokerageId: propertyData.brokerageId,
      agentUserId: propertyData.agentUserId ?? null,
      contactId: propertyData.contactId ?? null,
      subject: {
        address: propertyData.propertyAddress,
        city: propertyData.city,
        state: propertyData.state,
        zip: propertyData.zipCode,
        propertyType: cmaPropertyType(propertyData.propertyType),
        sqftLiving: propertyData.squareFeet || null,
        bedrooms: propertyData.bedrooms || null,
        // The seller form collects one bathroom count, not a full/half split.
        fullBaths: propertyData.bathrooms || null,
        halfBaths: null,
        yearBuilt: propertyData.yearBuilt || null,
        conditionGrade: CONDITION_GRADE[propertyData.condition] ?? null,
      },
    })

    // A zero mid means no comp survived — there is nothing to show a seller.
    if (cma.estimatedValueMid <= 0 || cma.adjustedComps.length === 0) {
      throw new Error("no comparable sales returned")
    }

    const comps: SellerComp[] = cma.adjustedComps.map((a) => {
      const baths = (a.comp.fullBaths ?? 0) + (a.comp.halfBaths ?? 0) * 0.5
      const sqft = a.comp.sqftLiving ?? 0
      return {
        address: a.comp.address,
        sale_price: Math.round(a.comp.salePrice),
        beds: a.comp.bedrooms ?? 0,
        baths,
        sqft,
        price_per_sqft: Math.round(
          a.comp.pricePerSqft ?? (sqft > 0 ? a.comp.salePrice / sqft : 0)
        ),
        sale_date: a.comp.saleDate,
        // Real per-comp distance when the provider published one (RentCast
        // does); null — rendered "—" — when it did not.
        distance_miles: a.comp.distanceMiles ?? null,
        citation: a.comp.citation ?? null,
      }
    })

    return { ok: true, estimate: {
      estimated_value_low: cma.estimatedValueLow,
      estimated_value_mid: cma.estimatedValueMid,
      estimated_value_high: cma.estimatedValueHigh,
      // runAiCma reports confidence 0..1; this column stores 0-100.
      confidence_score: Math.round(cma.confidenceScore * 100),
      market_trend: marketTrend,
      ai_narrative: [cma.aiNarrative, ...cma.disclaimers].filter(Boolean).join("\n\n"),
      comps,
      methodology: "ai_cma",
    } }
  } catch (error) {
    console.error("[home-value] comparable-sales analysis unavailable:", error instanceof Error ? error.message : String(error))
  }

  const { requestPropertyValuation } = await import("@/lib/avm/provider-chain")
  const outcome = await requestPropertyValuation({
    brokerageId: propertyData.brokerageId,
    address: [propertyData.propertyAddress, propertyData.city, `${propertyData.state} ${propertyData.zipCode}`.trim()].filter(Boolean).join(", "),
    contactId: propertyData.contactId ?? null,
    systemSource: "home_value_request",
  })
  const v = outcome.valuation
  if (!v || !(v.value > 0) || !v.rangeLow || !v.rangeHigh) {
    const why = v ? `${v.source} published no value range` : outcome.skipped.map((x) => `${x.provider}: ${x.reason}`).join("; ") || outcome.rentcastMiss || "no provider answered"
    return { ok: false, reason: `no comparable sales and no automated valuation (${why})`.slice(0, 400) }
  }
  const dated = new Date(v.fetchedAt).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })
  return { ok: true, estimate: {
    estimated_value_low: Math.round(v.rangeLow),
    estimated_value_mid: Math.round(v.value),
    estimated_value_high: Math.round(v.rangeHigh),
    confidence_score: Math.round(v.confidence * 100),
    market_trend: marketTrend,
    ai_narrative: `This is an automated valuation model's estimate, dated ${dated}. It is not an appraisal, and no one has walked the property.`,
    comps: [],
    methodology: v.source,
  } }
}

// ============================================================================
// AGENT SLOT LOADING — ONE appointment, ONE lead time
//
// The home-value lane books exactly ONE meeting: the listing appointment, which
// the owner also calls the home value appointment. It offers 1-hour slots inside
// the agent's configured working hours (home_value_page_configs.working_hours,
// default Mon–Fri 9–5), conflict-checked against that agent's calendar_events,
// starting no earlier than LISTING_APPOINTMENT_MIN_LEAD_DAYS out.
//
// This used to be parameterised for a SECOND booking — a 48-hour "walk-through
// evaluation" — that the owner has since ruled is the same meeting. That path is
// gone: it also wrote an event_type ('home_valuation_appointment') that nothing
// in the system ever read, so it produced no presentation and no seller drip.
//
// The offered slots and the server's refusal are computed from the SAME
// boundary, so the UI can never present a time the booking action will reject.
// ============================================================================

export interface AgentSlotOption {
  id: string
  firstName: string
  lastName: string
  profileImageUrl: string | null
  slots: Array<{ startAt: string; endAt: string; label: string }>
}

/**
 * getListingAppointmentSlots — THE ONE bookable meeting in the home-value lane.
 *
 * "both the email and the portal will be given a way to schedule a listing
 *  appotintment ... which needs to be atleast 7 days out", and "the 7 day floor is
 *  only for listing appointments (also called home value appointments)".
 *
 * The first offered slot IS earliestListingAppointmentAt(), the same instant
 * scheduleSellerListingAppointment refuses below, so the seller is never shown a
 * time the server will turn down.
 */
// THE ONE SLOT RULE (wave 160 F6): what is offered and what may be booked come from this one read, for ONE agent. It refuses
// when the agent's own calendar cannot be read (not connected, expired, refused or failed) — an unreadable calendar is busy,
// never free. 1-hour slots on the hour in the appointment's zone, inside the agent's working hours, clear of every live OS
// event and every external busy window.
type SlotAgent = { id: string; user_id: string | null }
type OfferedSlots =
  | { ok: true; slots: Array<{ startAt: string; endAt: string; label: string }> }
  | { ok: false; why: "calendar" | "read" }

const reachOut = (firstName: string | null) => `Thanks — ${firstName || "your agent"} will reach out to set a time.`
const firstNameOf = (row: unknown): string | null => {
  const u = (row as { users?: unknown } | null)?.users
  return ((Array.isArray(u) ? u[0] : u) as { first_name?: string | null } | null | undefined)?.first_name ?? null
}

async function readOfferedSlots(
  svc: ReturnType<typeof createServiceClient>, brokerageId: string, agent: SlotAgent, zone: string, earliest: Date, windowDays: number,
): Promise<OfferedSlots> {
  const now = new Date()
  const windowEnd = new Date(now.getTime() + windowDays * 86_400_000)
  if (!agent.user_id) return { ok: false, why: "calendar" }

  const [eventsRes, ownedRes, configRes] = await Promise.all([
    svc.from("calendar_events").select("start_at, end_at, status")
      .eq("entity_type", "agent").eq("entity_id", agent.id)
      .gte("start_at", new Date(now.getTime() - 86_400_000).toISOString()).lte("start_at", windowEnd.toISOString()),
    svc.from("calendar_events").select("start_at, end_at, status").eq("brokerage_id", brokerageId).eq("agent_user_id", agent.user_id)
      .gte("start_at", new Date(now.getTime() - 86_400_000).toISOString()).lte("start_at", windowEnd.toISOString()),
    svc.from("home_value_page_configs").select("working_hours, show_scheduler").eq("agent_id", agent.id).eq("brokerage_id", brokerageId).maybeSingle(),
  ])
  // A refused read resolves as "nothing is booked" — offer nothing instead.
  if (eventsRes.error || ownedRes.error || configRes.error) {
    console.error("[home-value] slot read refused:", eventsRes.error?.message ?? ownedRes.error?.message ?? configRes.error?.message)
    return { ok: false, why: "read" }
  }
  const config = configRes.data as { working_hours?: WorkingHourSlot[] | null; show_scheduler?: boolean | null } | null
  if (config?.show_scheduler === false) return { ok: true, slots: [] }

  let external: { ok: boolean; busy: Array<{ start: number; end: number }> } = { ok: false, busy: [] }
  try {
    const { getBusyViaPersonal } = await import("@/lib/providers/calendar/personal-calendar")
    const read = await getBusyViaPersonal(agent.user_id, { startDate: now.toISOString(), endDate: windowEnd.toISOString() })
    if (read?.success) external = { ok: true, busy: read.busy }
  } catch (e) {
    console.error("[home-value] external calendar read threw:", e instanceof Error ? e.message : String(e))
  }
  if (!external.ok) return { ok: false, why: "calendar" }

  const busy = [
    ...external.busy,
    ...([...(eventsRes.data ?? []), ...(ownedRes.data ?? [])] as Array<{ start_at: string; end_at: string | null; status?: string | null }>)
      .filter((e) => e.status !== "cancelled")
      .map((e) => ({ start: Date.parse(e.start_at), end: e.end_at ? Date.parse(e.end_at) : Date.parse(e.start_at) + 3_600_000 })),
  ]
  const hours = config?.working_hours ?? [1, 2, 3, 4, 5].map((day) => ({ day, start_hour: 9, end_hour: 17 }))
  const slots: Array<{ startAt: string; endAt: string; label: string }> = []
  for (let offset = 0; offset <= windowDays; offset++) {
    const day = new Date(now.getTime() + offset * 86_400_000).toLocaleDateString("en-CA", { timeZone: zone })
    const dow = new Date(`${day}T12:00:00Z`).getUTCDay()
    for (const range of hours.filter((h) => h.day === dow)) {
      for (let h = range.start_hour; h < range.end_hour; h++) {
        const startAt = zonedWallTimeToInstant(`${day}T${String(h).padStart(2, "0")}:00`, zone)
        if (!startAt) continue
        const start = Date.parse(startAt), end = start + 3_600_000
        if (start < earliest.getTime() || busy.some((b) => start < b.end && end > b.start)) continue
        slots.push({
          startAt, endAt: new Date(end).toISOString(),
          label: new Date(start).toLocaleString("en-US", { timeZone: zone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", hour12: true, timeZoneName: "short" }),
        })
      }
    }
  }
  return { ok: true, slots: slots.sort((x, y) => x.startAt.localeCompare(y.startAt)) }
}

/** The agent is told once a day that a homeowner could not be offered a time because their calendar cannot be read. */
async function noteCalendarUnreadable(svc: ReturnType<typeof createServiceClient>, brokerageId: string, agentUserId: string | null, contactId: string | null): Promise<void> {
  if (!agentUserId) return
  let who = "A homeowner"
  if (contactId) {
    const { data: c, error: cError } = await svc.from("contacts").select("first_name, last_name").eq("id", contactId).eq("brokerage_id", brokerageId).maybeSingle()
    if (cError) console.error("[home-value] waiting homeowner unreadable:", cError.message)
    else who = [c?.first_name, c?.last_name].filter(Boolean).join(" ") || who
  }
  const today = `${new Date().toISOString().slice(0, 10)}T00:00:00Z`
  const { data: told, error: toldError } = await svc.from("notifications").select("id, body")
    .eq("user_id", agentUserId).eq("brokerage_id", brokerageId).eq("type", "calendar_unreadable").gte("created_at", today).limit(1)
  if (toldError) return
  const first = (told ?? [])[0] as { id: string; body: string | null } | undefined
  if (first) {
    // One notice a day; every homeowner waiting is named on it.
    if ((first.body ?? "").includes(who)) return
    const { error: nameError } = await svc.from("notifications").update({ body: `${first.body ?? ""} Also waiting: ${who}.`, is_read: false }).eq("id", first.id).eq("brokerage_id", brokerageId)
    if (nameError) console.error("[home-value] waiting homeowner not added to the notice:", nameError.message)
    return
  }
  const { error } = await svc.from("notifications").insert({
    user_id: agentUserId, brokerage_id: brokerageId, type: "calendar_unreadable",
    title: "A homeowner is waiting for a time — check your calendar",
    body: `Waiting for a time: ${who}. Your calendar couldn't be read, so no times were offered. Check it in Settings → Connections and reach out to them.`,
    priority: "high", is_read: false, channel: "in_app",
  })
  if (error) console.error("[home-value] calendar notice write failed:", error.message)
}

/** The request's agent can take no booking (inactive or none): the lead desk is told once per request. */
async function askLeadDesk(svc: ReturnType<typeof createServiceClient>, brokerageId: string, requestId: string): Promise<boolean> {
  const { data: told, error: toldError } = await svc.from("notifications").select("id")
    .eq("brokerage_id", brokerageId).eq("type", "home_value_needs_agent").eq("entity_id", requestId).limit(1)
  if (toldError) return false
  if ((told?.length ?? 0) > 0) return true
  const { LEAD_DESK_USER_TYPES } = await import("@/lib/auth/lead-visibility")
  const { data: desk, error: deskError } = await svc.from("users").select("id").eq("brokerage_id", brokerageId).in("user_type", [...LEAD_DESK_USER_TYPES]).limit(5)
  if (deskError || !desk?.length) return false
  const { error } = await svc.from("notifications").insert((desk as Array<{ id: string }>).map((u) => ({
    user_id: u.id, brokerage_id: brokerageId, type: "home_value_needs_agent", entity_type: "valuation_request", entity_id: requestId,
    title: "A homeowner needs an agent to set a time", body: "Their home value page's agent cannot take the booking. Assign someone to reach out.",
    priority: "high", is_read: false, channel: "in_app",
  })))
  if (error) console.error("[home-value] lead desk notice write failed:", error.message)
  return !error
}

/**
 * getListingAppointmentSlots — THE ONE bookable meeting in the home-value lane.
 *
 * "both the email and the portal will be given a way to schedule a listing
 *  appotintment ... which needs to be atleast 7 days out", and "the 7 day floor is
 *  only for listing appointments (also called home value appointments)".
 *
 * PUBLIC lane (result page and portal, no agent session). Bound to ONE valuation request of this brokerage and that request's
 * ONE agent (wave 160 F6: it listed up to ten agents' open hours, with their email and phone, to anyone with a brokerage id),
 * capped like every other public door. Nothing returned names an email, a phone or a user id.
 */
export async function getListingAppointmentSlots(
  brokerageId: string,
  requestId: string,
): Promise<{ success: boolean; agents?: AgentSlotOption[]; error?: string }> {
  const supabase = createServiceClient()
  const unavailable = { success: false as const, error: "Scheduling is unavailable right now." }
  const door = await decidePublicDoor({
    surface: "home-value-slots",
    callerKey: await publicCallerIp(),
    cap: HOME_VALUE_PUBLIC_CAP,
    optIn: async () => {
      const { data, error } = await supabase.from("valuation_requests").select("id").eq("id", requestId).eq("brokerage_id", brokerageId).maybeSingle()
      return !error && data ? { brokerageId, basis: "home_value_request" } : null
    },
  })
  if (!door.allowed) return unavailable

  const [{ data: request, error: requestError }, { data: brkRow, error: brkErr }] = await Promise.all([
    supabase.from("valuation_requests").select("agent_id, contact_id").eq("id", requestId).eq("brokerage_id", brokerageId).maybeSingle(),
    supabase.from("brokerages").select("state").eq("id", brokerageId).maybeSingle(),
  ])
  if (requestError || brkErr || !request) return unavailable
  const agentId = (request as { agent_id?: string | null }).agent_id ?? null
  const { data: agent, error: agentError } = agentId
    ? await supabase.from("agents").select("id, user_id, profile_image_url, is_active, users(first_name, last_name)").eq("id", agentId).eq("brokerage_id", brokerageId).maybeSingle()
    : { data: null, error: null }
  if (agentError) return unavailable
  const row = agent as { id: string; user_id: string | null; profile_image_url: string | null; is_active: boolean | null; users?: unknown } | null
  if (!row || row.is_active === false) {
    return { success: false, error: (await askLeadDesk(supabase, brokerageId, requestId)) ? "Thanks — your brokerage has been asked to have someone reach out to set a time." : unavailable.error }
  }

  // The floor is seven FULL days in the appointment's zone (the one policy), so the window runs past it. The zone is the
  // brokerage's market (its state), the SAME zone the booking is judged in, so an offered slot is never refused.
  const zone = resolveListingAppointmentTimeZone({ brokerageState: (brkRow as { state?: string | null } | null)?.state ?? null }).zone
  const offered = await readOfferedSlots(supabase, brokerageId, row, zone, earliestListingAppointmentAt(new Date(), zone), LISTING_APPOINTMENT_MIN_LEAD_DAYS + 15)
  if (!offered.ok) {
    if (offered.why === "read") return unavailable
    await noteCalendarUnreadable(supabase, brokerageId, row.user_id, (request as { contact_id?: string | null }).contact_id ?? null)
    return { success: false, error: reachOut(firstNameOf(row)) }
  }
  if (offered.slots.length === 0) return { success: false, error: reachOut(firstNameOf(row)) }
  const user = (Array.isArray(row.users) ? row.users[0] : row.users) as { first_name?: string | null; last_name?: string | null } | null
  return {
    success: true,
    agents: [{ id: row.id, firstName: user?.first_name ?? "", lastName: user?.last_name ?? "", profileImageUrl: row.profile_image_url ?? null, slots: offered.slots.slice(0, 20) }],
  }
}

// ============================================================================
// scheduleSellerListingAppointment — THE ≥7-DAY BOOKING
//
// "both the email and the portal will be given a way to schedule a listing
//  appotintment as well which needs to be atleast 7 days out"
//
// The floor is enforced HERE, on the server, because that is the only place it
// can be enforced. getListingAppointmentSlots offers nothing earlier, but a
// client can post any timestamp it likes straight at this action, so filtering
// the offered slots is presentation — this is the authority.
//
// It writes calendar_events.event_type = 'listing_appointment' — the SAME value
// lib/application/listing-lifecycle.ts writes for an agent-booked listing
// consult, so this seller's meeting is the same first-class kind of event on the
// agent's calendar and not a private synonym. entity_type is 'agent' (not
// 'listing') because this seller has no listing row yet; there is nothing to
// point at and inventing one would be a fabricated record.
// ============================================================================

export async function scheduleSellerListingAppointment(args: {
  contactId: string
  agentId: string
  brokerageId: string
  startAt: string // ISO
  endAt: string // ISO
  propertyAddress: string
  contactName: string
  /** The valuation request this booking answers; without it, the contact's newest one. */
  requestId?: string
}): Promise<{ success: boolean; calendarEventId?: string; error?: string; sellerIntakeToken?: string | null }> {
  // PUBLIC lane: the caller is an unauthenticated seller (result page) or a
  // portal contact. Every id it hands us is therefore UNTRUSTED.
  const supabase = createServiceClient()

  const start = new Date(args.startAt)
  const end = new Date(args.endAt)
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
    return { success: false, error: "That time is not valid. Please pick another." }
  }

  // ── THE LEAD-TIME FLOOR ────────────────────────────────────────────────────
  // The ONE appointment this lane books carries it. Unconditional: there is no
  // second, floor-less kind of home-value booking any more. WAVE 157 (157M.1): judged
  // by THE policy (seven full local days, the brokerage market's zone — the same zone the
  // offered slots use), and a seller can never grant themselves the short-notice exception:
  // only the agent can, through the agent calendar.
  const { data: brkRow, error: brkErr } = await supabase.from("brokerages").select("state").eq("id", args.brokerageId).maybeSingle()
  if (brkErr) {
    console.error("[home-value] brokerage read refused:", brkErr.message)
    return { success: false, error: "Booking is unavailable right now. Please try again." }
  }
  const bookingZone = resolveListingAppointmentTimeZone({ brokerageState: (brkRow as { state?: string | null } | null)?.state ?? null })
  const leadTime = decideListingAppointmentBooking({ startAt: args.startAt, timeZone: bookingZone.zone, zoneSource: bookingZone.source, allowException: false })
  if (!leadTime.ok) {
    return { success: false, error: leadTime.message }
  }

  // ── TENANCY. The service client bypasses RLS, so the ids in the payload are
  // verified against the brokerage before anything is written. Without this a
  // caller could book on any agent in any tenant on behalf of any contact.
  const [agentCheck, contactCheck, requestCheck] = await Promise.all([
    supabase
      .from("agents")
      .select("id, user_id, users(first_name)")
      .eq("id", args.agentId)
      .eq("brokerage_id", args.brokerageId)
      .eq("is_active", true)
      .maybeSingle(),
    supabase
      .from("contacts")
      .select("id, first_name, last_name")
      .eq("id", args.contactId)
      .eq("brokerage_id", args.brokerageId)
      .maybeSingle(),
    (args.requestId
      ? supabase.from("valuation_requests").select("property_address, agent_id").eq("id", args.requestId)
      : supabase.from("valuation_requests").select("property_address, agent_id"))
      .eq("contact_id", args.contactId)
      .eq("brokerage_id", args.brokerageId)
      .order("submitted_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ])
  if (agentCheck.error || contactCheck.error || requestCheck.error) {
    console.error(
      "[home-value] booking identity check refused:",
      agentCheck.error?.message ?? contactCheck.error?.message ?? requestCheck.error?.message,
    )
    return { success: false, error: "Booking is unavailable right now. Please try again." }
  }
  // THE REQUEST'S AGENT ONLY (wave 160 F6): this public door books the agent the home-value request was assigned to.
  if (!agentCheck.data || !contactCheck.data || (requestCheck.data as { agent_id?: string | null } | null)?.agent_id !== args.agentId) {
    return { success: false, error: "We couldn't match that agent and contact. Please reload and try again." }
  }
  const agentUserId: string | null = agentCheck.data.user_id ?? null
  // THE RECORD'S NAMES, NOT THE POSTED WORDS (wave 160 F6): these two strings are shown to the agent and stamped on their
  // calendar, and this door is public. The posted values are only a fallback when the record holds none.
  const contact = contactCheck.data as { first_name?: string | null; last_name?: string | null }
  const contactName = [contact.first_name, contact.last_name].filter(Boolean).join(" ") || "A homeowner"
  const propertyAddress = (requestCheck.data as { property_address?: string | null } | null)?.property_address || args.propertyAddress
  const eventTitle = `Listing Appointment — ${propertyAddress}`

  // THE TIME MUST BE ONE WE WOULD OFFER NOW (wave 160 F6): the same read that builds the offered list — the agent's own
  // calendar, their working hours and every live event. A posted time off the grid or over another booking is refused.
  const offered = await readOfferedSlots(supabase, args.brokerageId, agentCheck.data as SlotAgent, bookingZone.zone, earliestListingAppointmentAt(new Date(), bookingZone.zone), 90)
  if (!offered.ok) {
    if (offered.why === "read") return { success: false, error: "Booking is unavailable right now. Please try again." }
    await noteCalendarUnreadable(supabase, args.brokerageId, agentUserId, args.contactId)
    return { success: false, error: reachOut(firstNameOf(agentCheck.data)) }
  }
  const slot = offered.slots.find((o) => o.startAt === start.toISOString())
  if (!slot) return { success: false, error: "That time slot is no longer available. Please select another." }

  // Insert calendar event
  const { data: calEvent, error: calError } = await supabase
    .from("calendar_events")
    .insert({
      brokerage_id: args.brokerageId,
      entity_type: "agent",
      entity_id: args.agentId,
      event_type: "listing_appointment",
      // The column is nullable with no default: a blank status is invisible to every `status <> 'cancelled'` read and index.
      status: "scheduled",
      start_at: slot.startAt,
      end_at: slot.endAt,
      is_system_generated: false,
      title: eventTitle,
      // agent_user_id is the USERS id — the column downstream calendar sync and
      // the Zoom/transcript lanes read. agents.id lives in entity_id.
      agent_user_id: agentUserId,
      ...(bookingZone.source === "fallback" ? {} : { timezone_name: bookingZone.zone }),
      metadata: {
        contact_id: args.contactId,
        agent_id: args.agentId,
        property_address: propertyAddress,
        contact_name: contactName,
        source: "home_value_page",
        lead_time_policy: listingAppointmentPolicyStamp(leadTime, new Date(), "seller_self_booking"),
      },
    })
    .select("id")
    .single()

  // Two sellers can read the same free slot; the unique live-appointment index (m1603) is the backstop for that race.
  if (calError?.code === "23505") return { success: false, error: "That time slot is no longer available. Please select another." }
  if (calError || !calEvent) {
    console.error("[home-value] calendar_events insert failed:", calError?.message)
    return { success: false, error: "Failed to book appointment. Please try again." }
  }

  // Insert activity record. activities is a consequential ledger — the broker's
  // evidence of what happened — so the write checks its own error.
  const { error: activityError } = await supabase.from("activities").insert({
    brokerage_id: args.brokerageId,
    agent_id: args.agentId,
    contact_id: args.contactId,
    activity_type: "listing_appointment",
    title: eventTitle,
    description: `Scheduled by ${contactName} via the home value tool.`,
    scheduled_at: slot.startAt,
    status: "scheduled",
    priority: "high",
  })
  if (activityError) {
    console.error("[home-value] appointment activity write failed:", activityError.message)
  }

  // Notify the agent. notifications.user_id is a USERS id.
  if (agentUserId) {
    const when = slot.label
    const { error: notifyError } = await supabase.from("notifications").insert({
      user_id: agentUserId,
      brokerage_id: args.brokerageId,
      type: "appointment_scheduled",
      title: "Listing Appointment Booked",
      body: `${contactName} booked a listing appointment for ${propertyAddress} on ${when}.`,
      entity_type: "contact",
      entity_id: args.contactId,
      priority: "high",
      is_read: false,
      channel: "in_app",
    })
    if (notifyError) {
      console.error("[home-value] appointment notification write failed:", notifyError.message)
    }
  }

  // THE SELLER'S OWN BOOKING STARTS THEIR LISTING-PRESENTATION PREP (lane 87B, owner
  // wave 87: "listing presentation prep which inlcudes the cma needs to be for a seller
  // as this is started from the listing appointmtent booking"). This is the report
  // page's AND the portal's booking door; until now it started nothing and the seller
  // waited for the daily cron. The listing-appt-prep chain's own trigger (lane 88D)
  // reads the row written above (its tenant was verified against the agent and the
  // contact before the insert), proves the contact is a seller (their valuation request
  // is the evidence), takes the property from that valuation request (matched to the
  // address booked about), and records ONE listing.appointment_set event for this
  // booking. Best-effort: the booking stands if prep cannot start.
  const { fireListingAppointmentSetForBooking } = await import("@/lib/workflow-orchestrator/chains/listing-appt-prep")
  const prep = await fireListingAppointmentSetForBooking(supabase, {
    calendarEventId: calEvent.id,
    expectedBrokerageId: args.brokerageId,
    origin: "seller_self_booking",
  })
  if (prep.status === "error") console.error("[home-value] listing prep did not start:", prep.reason)

  // WAVE 158 (158E): the ONE seller intake was opened by that trigger; the seller gets their bearer link token here, ONCE, so the
  // booking card can ask the questions right after booking (null when the intake already existed — the agent can re-send a link).
  const sellerIntakeToken = prep.intake && prep.intake.ok ? prep.intake.sellerToken : null
  return { success: true, calendarEventId: calEvent.id, sellerIntakeToken }
}

// ============================================================================
// THE SELLER INTAKE — the seller's half (WAVE 158, lane 158E)
//
// PUBLIC lane, like scheduleSellerListingAppointment above: the seller is not signed in. The token is an UNTRUSTED BEARER
// capability minted at booking (lib/cma/seller-upgrades.ts openSellerIntakeForBooking; only its sha-256 is stored); the tenant,
// the seller and the speaker all come from the intake row it resolves to, never from the request. A wrong, rotated or closed
// token gets one neutral refusal. Every answer is optional; "I'll send this later" is a real answer.
// ============================================================================

const INTAKE_TOKEN_SHAPE = /^[A-Za-z0-9_-]{20,64}$/
const INTAKE_LINK_INACTIVE = "This link is no longer active. Please contact your agent."

type SellerIntakeScope = { intakeId: string; brokerageId: string; status: string }

// THE DECISION ON THE SELLER'S LINK (integration, wave 158): these doors take a write from someone who is not signed in, so they
// decide the way every other public door does — lib/security/public-rate-limit.ts decidePublicDoor. The per-connection cap comes
// FIRST, so a flood or a run of guessed tokens never reaches the lookup; then the tenant's own opt-in, which here is the sealed
// link the tenant issued: the open intake row the token's hash resolves to. The tenant the write uses is THAT row's. Fail closed.
async function decideSellerIntakeDoor(svc: ReturnType<typeof createServiceClient>, token: string): Promise<{ ok: true; scope: SellerIntakeScope } | { ok: false; error: string }> {
  const { decidePublicDoor, publicCallerIp } = await import("@/lib/security/public-rate-limit")
  const { sellerIntakeScopeForToken } = await import("@/lib/cma/seller-upgrades")
  const seen: { scope: SellerIntakeScope | null; reason: string | null } = { scope: null, reason: null }
  const door = await decidePublicDoor({
    surface: "seller-intake-link", callerKey: await publicCallerIp(), cap: { limit: 40, windowMs: 10 * 60_000 },
    optIn: async () => {
      const s = await sellerIntakeScopeForToken(svc, token)
      if (!s.ok) { seen.reason = s.reason; return null }
      seen.scope = { intakeId: s.intakeId, brokerageId: s.brokerageId, status: s.status }
      return { brokerageId: s.brokerageId, basis: "seller_intakes.seller_token_hash — an open intake the tenant issued a link for" }
    },
  })
  if (!door.allowed) return { ok: false, error: door.reason === "rate_limited" ? "Too many attempts from this connection. Please try again in a few minutes." : seen.reason ?? INTAKE_LINK_INACTIVE }
  if (!seen.scope) return { ok: false, error: INTAKE_LINK_INACTIVE }
  return { ok: true, scope: seen.scope }
}

export async function getSellerIntakeForm(token: string): Promise<{ success: boolean; error?: string; questions?: Array<{ key: string; ask: string; why: string; kind: string; choices?: readonly string[] }>; answered?: string[] }> {
  if (typeof token !== "string" || !INTAKE_TOKEN_SHAPE.test(token)) return { success: false, error: INTAKE_LINK_INACTIVE }
  const { sellerIntakeFormForToken } = await import("@/lib/cma/seller-upgrades")
  const svc = createServiceClient()
  const door = await decideSellerIntakeDoor(svc, token)
  if (!door.ok) return { success: false, error: door.error }
  const r = await sellerIntakeFormForToken(svc, token)
  return r.ok ? { success: true, questions: r.questions, answered: r.answered } : { success: false, error: r.reason }
}

// LAW 5 (158E second follow-up): both seller writes below leave ONE ledger receipt each — WHO is the token holder (actor `system`,
// door `anonymous_public_request`, systemSource `seller_intake_link`: the seller is not a user, so no user id is invented), WHAT
// changed (the question keys offered and the keys actually recorded, never the seller's words — those live on the intake row with
// their own provenance), WHEN (the row's created/settled stamps). The tenant is the one the TOKEN proved
// (sellerIntakeScopeForToken), never one from the request. No idempotency key: a corrected answer is a new answer and must run.
export async function submitSellerIntakeAnswers(token: string, answers: Record<string, unknown>): Promise<{ success: boolean; error?: string; saved?: number }> {
  if (typeof token !== "string" || !INTAKE_TOKEN_SHAPE.test(token)) return { success: false, error: INTAKE_LINK_INACTIVE }
  const { recordSellerIntakeAnswers } = await import("@/lib/cma/seller-upgrades")
  const svc = createServiceClient()
  const door = await decideSellerIntakeDoor(svc, token)
  if (!door.ok) return { success: false, error: door.error }
  const scope = door.scope
  const offered = answers && typeof answers === "object" ? Object.keys(answers).slice(0, 20) : []
  const { withActionLedger, doorTrust } = await import("@/lib/kernel/action-ledger")
  type Saved = { success: boolean; error?: string; saved?: number; recorded?: string[] }
  const out = await withActionLedger<Saved>({
    brokerageId: scope.brokerageId, action: "listing.seller_intake.seller_answer", actor: { type: "system", userId: null }, ...doorTrust("anonymous_public_request"),
    subject: { type: "seller_intake", id: scope.intakeId }, riskClass: "LOW_RISK_WRITE", reasonCode: "CONVERSATION_RESPONSE",
    reasonDetail: "the seller answered the pre-meeting questions through their intake link", channel: "web", systemSource: "seller_intake_link",
    detail: { via: "seller_token_link", said_by: "seller", door: "seller_self_booking", keys_offered: offered, status_before: scope.status },
  }, async (): Promise<Saved> => {
    const r = await recordSellerIntakeAnswers(svc, { target: { sellerToken: token }, speaker: "seller", speakerUserId: null, door: "seller_self_booking", answers })
    return r.ok ? { success: true, saved: r.recorded.length, recorded: r.recorded } : { success: false, error: r.reason }
  }, {
    settle: (r) => r.success
      ? { status: "executed", outcome: (r.saved ?? 0) > 0 ? `recorded:${(r.recorded ?? []).join(",")}`.slice(0, 200) : "nothing_new_recorded" }
      : { status: "failed", outcome: "seller_answers_not_saved", error: r.error ?? null },
    replay: (claim) => ({ success: false, error: claim.kind === "refused" ? "Your answers couldn't be saved just now. Please try again." : "Your answers are already being saved." }),
  }, { client: svc })
  return out.success ? { success: true, saved: out.saved } : { success: false, error: out.error }
}

export async function deferSellerIntakeAnswers(token: string): Promise<{ success: boolean; error?: string }> {
  if (typeof token !== "string" || !INTAKE_TOKEN_SHAPE.test(token)) return { success: false, error: INTAKE_LINK_INACTIVE }
  const { deferSellerIntake } = await import("@/lib/cma/seller-upgrades")
  const svc = createServiceClient()
  const door = await decideSellerIntakeDoor(svc, token)
  if (!door.ok) return { success: false, error: door.error }
  const scope = door.scope
  const { withActionLedger, doorTrust } = await import("@/lib/kernel/action-ledger")
  type Deferred = { success: boolean; error?: string }
  return await withActionLedger<Deferred>({
    brokerageId: scope.brokerageId, action: "listing.seller_intake.seller_defer", actor: { type: "system", userId: null }, ...doorTrust("anonymous_public_request"),
    subject: { type: "seller_intake", id: scope.intakeId }, riskClass: "LOW_RISK_WRITE", reasonCode: "CONVERSATION_RESPONSE",
    reasonDetail: "the seller chose \"I'll send this later\" through their intake link", channel: "web", systemSource: "seller_intake_link",
    detail: { via: "seller_token_link", said_by: "seller", status_before: scope.status },
  }, async (): Promise<Deferred> => {
    const r = await deferSellerIntake(svc, { target: { sellerToken: token } })
    return r.ok ? { success: true } : { success: false, error: r.reason }
  }, {
    settle: (r) => r.success ? { status: "executed", outcome: "seller_deferred" } : { status: "failed", outcome: "seller_defer_not_saved", error: r.error ?? null },
    replay: (claim) => ({ success: false, error: claim.kind === "refused" ? "That wasn't saved just now. Please try again." : "That is already being saved." }),
  }, { client: svc })
}

// ============================================================================
// getAgentBySlug (for personalization)
// ============================================================================

export async function getAgentBySlug(slug: string) {
  // PUBLIC read — the landing page personalises itself for an anonymous visitor.
  // public_slug is a globally-unique public handle: the row IS the scope.
  const supabase = createServiceClient()

  const { data: agent, error } = await supabase
    .from("agents")
    .select("id, user_id, phone_mobile, profile_image_url, brokerage_id, users(first_name, last_name, email)")
    .eq("public_slug", slug)
    .maybeSingle()

  if (error) {
    console.error("[home-value] agent slug read refused:", error.message)
    return null
  }
  if (!agent) return null
  const user = Array.isArray(agent.users) ? agent.users[0] : (agent.users as any)
  return {
    id: agent.id,
    user_id: agent.user_id,
    first_name: user?.first_name ?? "",
    last_name: user?.last_name ?? "",
    email: user?.email ?? null,
    phone_mobile: agent.phone_mobile ?? null,
    profile_image_url: agent.profile_image_url ?? null,
    brokerage_id: agent.brokerage_id,
  }
}

// ============================================================================
// HomeValuePageConfig types
// ============================================================================

export interface WorkingHourSlot {
  day: number        // 0=Sun … 6=Sat
  start_hour: number // 0–23
  end_hour: number   // 0–23 (exclusive, so 20 means last slot starts at 19:00)
}

export interface HomeValuePageConfig {
  id?: string
  agentId: string
  brokerageId: string
  headline: string
  subheadline: string
  ctaButtonText: string
  primaryColor: string
  agentBioOverride: string | null
  showQSellTimeline: boolean
  showQMotivation: boolean
  showQMortgageStatus: boolean
  showQPriceExpectation: boolean
  showQHasAgent: boolean
  showQBuyAfterSell: boolean
  showQAdditionalNotes: boolean
  labelSellTimeline: string | null
  labelMotivation: string | null
  labelMortgageStatus: string | null
  labelPriceExpectation: string | null
  labelHasAgent: string | null
  labelBuyAfterSell: string | null
  workingHours: WorkingHourSlot[]
  showScheduler: boolean
  /** Whether visitors may submit (home_value_page_configs.is_active, default on). Off pauses the page: the public doors refuse
   *  it even when the tenant has a published site (homeValuePageOptIn, lib/security/public-rate-limit.ts). */
  isActive?: boolean
}

// ============================================================================
// savePageConfig
// ============================================================================

export async function savePageConfig(config: HomeValuePageConfig): Promise<{ success: boolean; id?: string; error?: string }> {
  const supabase = await createClient()
  const run = async (): Promise<{ success: boolean; id?: string; error?: string }> => {

  const row = {
    agent_id: config.agentId,
    brokerage_id: config.brokerageId,
    headline: config.headline,
    subheadline: config.subheadline,
    cta_button_text: config.ctaButtonText,
    primary_color: config.primaryColor,
    agent_bio_override: config.agentBioOverride,
    show_q_sell_timeline: config.showQSellTimeline,
    show_q_motivation: config.showQMotivation,
    show_q_mortgage_status: config.showQMortgageStatus,
    show_q_price_expectation: config.showQPriceExpectation,
    show_q_has_agent: config.showQHasAgent,
    show_q_buy_after_sell: config.showQBuyAfterSell,
    show_q_additional_notes: config.showQAdditionalNotes,
    label_sell_timeline: config.labelSellTimeline,
    label_motivation: config.labelMotivation,
    label_mortgage_status: config.labelMortgageStatus,
    label_price_expectation: config.labelPriceExpectation,
    label_has_agent: config.labelHasAgent,
    label_buy_after_sell: config.labelBuyAfterSell,
    working_hours: config.workingHours,
    show_scheduler: config.showScheduler,
    is_active: config.isActive !== false,
    updated_at: new Date().toISOString(),
  }

  const { data, error } = await supabase
    .from("home_value_page_configs")
    .upsert(row, { onConflict: "agent_id" })
    .select("id")
    .single()

  if (error) return { success: false, error: error.message }
  return { success: true, id: data.id }
  }
  // THE TENANT IS THE SESSION'S (CLAUDE.md §4). This export wrote `brokerage_id` straight from its argument. Now: a signed-in
  // caller; a body tenant that names a DIFFERENT brokerage is refused through the one decision table (decideClaimedTenant),
  // never silently replaced; and the row carries the session's tenant. A session with no tenant (platform staff) runs as
  // before, unrecorded — there is no tenant to record against and none is invented.
  const { data: { user: cfgUser } } = await supabase.auth.getUser()
  if (!cfgUser) return { success: false, error: "Unauthorized" }
  const { data: cfgTenant, error: cfgTenantError } = await supabase.from("users").select("brokerage_id").eq("id", cfgUser.id).maybeSingle()
  if (cfgTenantError) return { success: false, error: "Could not verify your workspace. Try again." }
  if (!cfgTenant?.brokerage_id) return run()
  const tenant = decideClaimedTenant({ actingBrokerageId: cfgTenant.brokerage_id as string, claimedBrokerageId: config.brokerageId })
  if (!tenant.ok) return { success: false, error: "Forbidden: that brokerage is not yours." }
  config = { ...config, brokerageId: tenant.brokerageId }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: cfgTenant.brokerage_id as string, action: "marketing.home_value_page.save", actor: { type: "user", userId: cfgUser.id }, subject: { type: "agent", id: config.agentId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, run)
}

// ============================================================================
// getPageConfig — for the dashboard builder
// ============================================================================

export async function getPageConfig(agentId: string): Promise<HomeValuePageConfig | null> {
  // Read by BOTH the authenticated dashboard builder and the PUBLIC landing page
  // (getPageConfigByAgentId). The row is public-facing branding for one agent,
  // scoped by that agent_id — the anon client returned nothing for the public
  // caller, so every visitor saw the default headline instead of the agent's.
  const supabase = createServiceClient()

  const { data, error } = await supabase
    .from("home_value_page_configs")
    .select("*")
    .eq("agent_id", agentId)
    .maybeSingle()

  if (error) {
    console.error("[home-value] page config read refused:", error.message)
    return null
  }
  if (!data) return null

  return {
    id: data.id,
    agentId: data.agent_id,
    brokerageId: data.brokerage_id,
    headline: data.headline,
    subheadline: data.subheadline,
    ctaButtonText: data.cta_button_text,
    primaryColor: data.primary_color,
    agentBioOverride: data.agent_bio_override,
    showQSellTimeline: data.show_q_sell_timeline,
    showQMotivation: data.show_q_motivation,
    showQMortgageStatus: data.show_q_mortgage_status,
    showQPriceExpectation: data.show_q_price_expectation,
    showQHasAgent: data.show_q_has_agent,
    showQBuyAfterSell: data.show_q_buy_after_sell,
    showQAdditionalNotes: data.show_q_additional_notes,
    labelSellTimeline: data.label_sell_timeline,
    labelMotivation: data.label_motivation,
    labelMortgageStatus: data.label_mortgage_status,
    labelPriceExpectation: data.label_price_expectation,
    labelHasAgent: data.label_has_agent,
    labelBuyAfterSell: data.label_buy_after_sell,
    workingHours: (data.working_hours as WorkingHourSlot[]) ?? [],
    showScheduler: data.show_scheduler,
    isActive: data.is_active !== false,
  }
}

// ============================================================================
// getPageConfigByAgentId — public-facing, used by home-value/page.tsx
// ============================================================================

export async function getPageConfigByAgentId(agentId: string): Promise<HomeValuePageConfig | null> {
  return getPageConfig(agentId)
}
