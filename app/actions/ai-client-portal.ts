"use server"

import { createClient } from "@/lib/supabase/server"
import { computeDaysOnMarket } from "@/lib/listings/compute-dom"

// `getEducationResources({ contactId, personaType?, brokerageId? })` — DELETED
// (orphan burn-down, category C).
//
// SURVIVOR: `app/actions/portal-education.ts:176 getLessonFeed(contactId)`, which
// is what the portal's Learn tab actually calls
// (app/portal/[contactId]/learn/page.tsx:4). It is a strict superset of this:
// same published learning_modules catalog, same learning_assignments completion
// join, PLUS the education context (portal view, current milestone, age segment)
// and the kernel education plan that order the feed.
//
// It is also the only one of the two that GATES. `getLessonFeed` opens with
// `requireContactAccess(contactId)` and returns EMPTY_FEED when the caller is not
// that contact. This function did not: it was a `"use server"` endpoint that took
// a `contactId` AND an optional `brokerageId` straight off the wire and, when
// `brokerageId` was supplied, skipped the contact lookup entirely — so any
// authenticated caller could enumerate another brokerage's published curriculum
// by posting its id. The caller-supplied tenant id was the whole tenant boundary,
// which is exactly the shape this audit removes.

// Get recommended properties for a contact
export async function getRecommendedProperties(params: {
  contactId: string
  limit?: number
}) {
  // WAVE 159 round Z (lane ZD3, P11) — THE CONTACT GATE FIRST (CLAUDE.md §4: a "use server" export is a public endpoint). This
  // reader leaned on the session client's row security alone; it now opens with the same gate the portal's other readers use
  // (lib/portal/require-contact-access.ts requireContactAccess, read intent) and anchors the listing pool to the GATE's tenant.
  const { requireContactAccess } = await import("@/lib/portal/require-contact-access")
  const access = await requireContactAccess(params.contactId, { intent: "read" })
  if (!access.ok) return { success: false, error: access.error, properties: [], plan: null }
  const supabase = await createClient()
  
  try {
    // Budget lives on contacts; beds/cities criteria live in property_preferences. The old
    // code selected desired_neighborhoods/bedrooms_min/etc. off contacts (phantom columns) →
    // the query errored and the portal returned no matches.
    // WAVE 159 round Z (lane ZD3, P11): the persona and the client's own stated criteria (contacts.metadata) decide the
    // ORDER and the next step (lib/portal/persona-config.ts planPersonaRecommendations) — an investor and a first-time buyer
    // in one ZIP no longer get the same homes in the same order. The read's error is read: a refused read is not "no homes".
    const { data: contact, error: contactError } = await supabase
      .from("contacts")
      .select("budget_min, budget_max, brokerage_id, contact_persona, metadata")
      .eq("id", params.contactId)
      .maybeSingle()

    if (contactError) throw contactError
    if (!contact) {
      return { success: true, properties: [], plan: null }
    }

    const { loadBuyerCriteria, provenanceOf } = await import("@/lib/buyer-search/buyer-criteria")
    const criteria = await loadBuyerCriteria(supabase as unknown as Parameters<typeof loadBuyerCriteria>[0], params.contactId)
    // PHASE 2 (lane ZD3, item 4 — gate PF): only STATED constraints filter and order. The contact's own budget columns are
    // what the client told the brokerage; a criterion from property_preferences counts only when its provenance says the
    // buyer SAID it (provenanceOf). An inferred value used to filter the pool here too — while the plan told the buyer "your
    // budget is not on file, so nothing was filtered by it". An inference is not a statement, so it no longer constrains.
    const said = (f: Parameters<typeof provenanceOf>[1]) => !!criteria && provenanceOf(criteria, f) === "said"
    const statedMinBeds = said("minBeds") ? criteria?.minBeds ?? null : null
    const statedMinBaths = said("minBaths") ? criteria?.minBaths ?? null : null

    // Build query based on preferences
    let query = supabase
      .from("listings")
      .select("*")
      // tenant anchor (scope burn-down): recommendations come from the contact's own brokerage
      .eq("brokerage_id", access.brokerageId)
      .eq("status", "active")
      .order("created_at", { ascending: false })
      // The pool the persona ranks: wider than what is shown, so the order is a choice, not the newest few re-sorted.
      .limit(Math.min(40, (params.limit || 10) * 4))

    const minPrice = contact.budget_min ?? (said("minPrice") ? criteria?.minPrice ?? null : null)
    const maxPrice = contact.budget_max ?? (said("maxPrice") ? criteria?.maxPrice ?? null : null)
    if (minPrice) {
      query = query.gte("list_price", minPrice)
    }
    if (maxPrice) {
      query = query.lte("list_price", maxPrice)
    }
    if (statedMinBeds) {
      query = query.gte("bedrooms", statedMinBeds)
    }

    const { data: listings, error } = await query

    if (error) throw error

    // DOM is computed from go_live_date — the column does not exist on
    // listings. Materialize it before returning so client UIs can read
    // `days_on_market` directly.
    const pool = (listings || []).map((l: any) => ({
      ...l,
      days_on_market: computeDaysOnMarket(l.go_live_date),
    }))
    const metadata = typeof contact.metadata === "string"
      ? (() => { try { return JSON.parse(contact.metadata || "{}") } catch { return {} } })()
      : (contact.metadata ?? {})
    const { planPersonaRecommendations } = await import("@/lib/portal/persona-config")
    const planArgs = { persona: contact.contact_persona, listings: pool, customFields: metadata, budgetMax: maxPrice, statedMinBeds, statedMinBaths, contactId: params.contactId }
    let plan = planPersonaRecommendations(planArgs)
    const shown = params.limit || 10
    // A CAP RATE ONLY FROM A SOURCED RENT (gate PF): when the investor's STATED goal is rental income, the homes about to be
    // shown get a rent from the one rent reader (lib/property/rent-estimate.ts — eligibility and the tenant's vendor budget
    // are decided there, before any spend), and the order is decided again with those figures. Any other goal, or none,
    // spends nothing and shows no cap rate.
    if (plan.wantsCapRates) {
      const shownIds = plan.ranked.slice(0, shown).map((r) => r.id)
      // LAW 5 (CLAUDE.md §1: consequential actions leave evidence) — the rent lookups are PAID provider requests, so the spend
      // leaves one action-ledger receipt naming who asked (the gate's session user), for whom (the contact), under which tenant
      // (the GATE's) and how many lookups it could make. A refused receipt means no lookup ran: every shown home is HELD and
      // says so — never a figure made without the record.
      const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
      let ran = false
      const sourced = await ledgerSessionAction({
        brokerageId: access.brokerageId, action: "portal.investor_cap_rate.source", actor: { type: "user", userId: access.userId },
        subject: { type: "contact", id: params.contactId }, riskClass: "READ", reasonCode: "HUMAN_REQUESTED",
        detail: { homes_shown: shownIds.length, max_rent_lookups: RENT_LOOKUPS_PER_VIEW, goal: plan.goal ?? null },
      }, async () => { ran = true; return sourceCapRatesForShownHomes(pool, shownIds, access.brokerageId, params.contactId) })
      const capRates: Record<string, import("@/lib/portal/persona-config").CapRateFigure> = ran
        ? sourced as Record<string, import("@/lib/portal/persona-config").CapRateFigure>
        : Object.fromEntries(shownIds.map((id) => [id, { status: "held" as const, reason: "Cap rate held. The rent lookups could not be recorded, so none was made. Nothing was estimated in its place." }]))
      plan = planPersonaRecommendations({ ...planArgs, capRates })
    }
    const byId = new Map(pool.map((l: any) => [l.id, l]))
    const properties = plan.ranked.slice(0, shown).map((r) => ({ ...byId.get(r.id), match_reason: r.reasons.join(" · ") || null, cap_rate: r.capRate }))
    return { success: true, properties, plan: { lens: plan.lens, goal: plan.goal, personalized: plan.personalized, orderedBy: plan.orderedBy, nextStep: plan.nextStep, asks: plan.asks, capRateNote: plan.capRateNote } }
  } catch (error) {
    console.error("[getRecommendedProperties] Error:", error)
    return { success: false, error: "Failed to fetch recommended properties", properties: [], plan: null }
  }
}

/** At most this many rent lookups (each a paid provider request) are made for one view of the list. */
const RENT_LOOKUPS_PER_VIEW = 3

/**
 * NOT EXPORTED (a "use server" export is a public endpoint; this spends, so it is reachable only through the gated door
 * above, with the GATE's tenant). One rent lookup per comparable-rental query — the same area, bedrooms and property type
 * share one median, so they share one paid request — up to RENT_LOOKUPS_PER_VIEW; a shown home past the limit is HELD and
 * says so. The rent reader never throws by contract; a throw anyway is held, never a figure.
 */
async function sourceCapRatesForShownHomes(
  pool: Array<Record<string, any>>, shownIds: string[], brokerageId: string, contactId: string,
): Promise<Record<string, import("@/lib/portal/persona-config").CapRateFigure>> {
  const { estimateMonthlyRentFromComps, capRateFromProviderRent } = await import("@/lib/property/rent-estimate")
  const byId = new Map(pool.map((l) => [String(l.id), l]))
  const groups = new Map<string, string[]>()
  for (const id of shownIds) {
    const l = byId.get(id)
    if (!l) continue
    const key = [l.zip ?? "", l.city ?? "", l.state ?? "", l.bedrooms ?? "", l.property_type ?? ""].join("|")
    groups.set(key, [...(groups.get(key) ?? []), id])
  }
  const out: Record<string, import("@/lib/portal/persona-config").CapRateFigure> = {}
  let lookups = 0
  for (const members of groups.values()) {
    if (lookups >= RENT_LOOKUPS_PER_VIEW) {
      for (const id of members) out[id] = { status: "held", reason: `Cap rate held. At most ${RENT_LOOKUPS_PER_VIEW} rent lookups are made for one view (each is a paid request), and this home was not among them. Open the home for its own investment snapshot.` }
      continue
    }
    lookups++
    const first = byId.get(members[0])!
    let est: Awaited<ReturnType<typeof estimateMonthlyRentFromComps>> | null = null
    try {
      est = await estimateMonthlyRentFromComps({
        brokerageId, contactId, city: first.city ?? null, state: first.state ?? null, zip: first.zip ?? null,
        bedrooms: first.bedrooms ?? null, bathroomsMin: null, propertyType: first.property_type ?? null,
        // The buyer-portal investment lane (the snapshot's own lane) — never buyer_search.
        systemSource: "portal_investment_snapshot",
      })
    } catch (e) {
      console.error("[getRecommendedProperties] rent lookup threw:", (e as Error)?.message ?? e)
    }
    for (const id of members) {
      if (!est) { out[id] = { status: "held", reason: "Cap rate held. The rent lookup failed, so no rent could be read. Nothing was estimated in its place." }; continue }
      const f = capRateFromProviderRent(est, byId.get(id)?.list_price ?? null)
      out[id] = "held" in f ? { status: "held", reason: f.held } : { status: "sourced", ...f, label: est.label }
    }
  }
  return out
}

// Mark education resource as completed
// Post-1043: completion lives on learning_assignments(contact_id, module_id).
// `resourceId` is now a learning_modules.id (uuid).
export async function markResourceCompleted(params: {
  contactId: string
  resourceId: string
  brokerageId?: string
  completionData?: Record<string, unknown>
}) {
  // WAVE 155 (lane 155S3): THE CONTACT GATE FIRST — requireContactAccess (lib/portal/require-contact-access.ts), the gate the
  // Learn tab's own reader getLessonFeed opens with. This export had NONE and took its tenant from the BODY `brokerageId`
  // (the contact lookup was skipped whenever one was supplied): any caller could file a completion for any contact under
  // any brokerage. The row says `signal_source: "self:portal_complete"`, so only THE CONTACT THEMSELVES may write it — a
  // staff seat previewing the portal is refused rather than recorded as the client's own act. The tenant is the
  // contact's (from the gate); a body tenant naming another brokerage is refused through decideClaimedTenant.
  const { requireContactAccess } = await import("@/lib/portal/require-contact-access")
  const access = await requireContactAccess(params.contactId)
  if (!access.ok) return { success: false, error: access.error }
  if (!access.isContactSelf) return { success: false, error: "Only the client can mark their own lesson complete" }
  const { decideClaimedTenant } = await import("@/lib/platform/acting-context")
  const claimed = decideClaimedTenant({ actingBrokerageId: access.brokerageId, claimedBrokerageId: params.brokerageId })
  if (!claimed.ok) return { success: false, error: "Not authorized for that brokerage" }
  const brokerageId = claimed.brokerageId
  const supabase = await createClient()

  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId, action: "portal.learning_module.complete", actor: { type: "user", userId: access.userId }, subject: { type: "contact", id: params.contactId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { module_id: params.resourceId, signal_source: "self:portal_complete" } }, async (): Promise<{ success: boolean; error?: string }> => {
  try {
    const { error } = await supabase
      .from("learning_assignments")
      .upsert({
        brokerage_id:   brokerageId,
        module_id:      params.resourceId,
        contact_id:     params.contactId,
        signal_source:  "self:portal_complete",
        priority_score: 50,
        status:         "completed",
        completed_at:   new Date().toISOString(),
      }, { onConflict: "contact_id,module_id" })

    if (error) throw error

    return { success: true }
  } catch (error) {
    console.error("[markResourceCompleted] Error:", error)
    return { success: false, error: "Failed to mark resource as completed" }
  }
  })
}

// `getJourneyMilestones({ contactId, transactionId? })` — DELETED (orphan
// burn-down, category C).
//
// SURVIVOR: `lib/kernel/portal.ts:723 getPortalJourneyMilestones(supabase, {
// contactId, transactionId? })`, called by the portal's Journey page
// (app/portal/[contactId]/journey/page.tsx:3). Same table, same ordering, same
// optional-transaction fallback — and one thing this never had.
//
// THE MISSING THING WAS THE CLIENT-VISIBILITY GATE. `transaction_milestones`
// carries `is_client_visible`, which is how an agent decides what the client is
// shown; the kernel reader selects that column and honours it (and layers the
// contact's own `contact_portal_preferences.milestone_overrides` on top). This
// function did `select("*, transactions(*)")` with no such filter, from a
// `"use server"` endpoint that trusted a caller-supplied `contactId`. Wiring it
// to any portal surface would have published every internal milestone — and,
// through the unbounded `transactions(*)` embed, the whole transaction row
// including price fields — to the client the agent had deliberately hidden them
// from. Nothing about it was salvageable onto the survivor.

// `getContactAgent({ contactId })` — DELETED (orphan burn-down, category C).
//
// SURVIVOR: the primary-agent read in `app/portal/[contactId]/team/page.tsx:61`,
// which is the "Your Agent" card this function was written to feed and which has
// been rendering the same `agents` row (with the same `users:user_id` embed, the
// same photo_url→profile_image_url fallback and the same
// phone_mobile→phone_office→users.phone fallback) all along.
//
// MERGED IN BEFORE DELETION: `specializations` and `years_experience`. They were
// the two fields this function selected that the survivor did not, so they were
// added to the team page's select and are now rendered as chips beside the
// agent's name. `specializations` is `character varying` on `agents`, not
// `text[]` — this function passed it through raw; the survivor splits it.
//
// Why the survivor and not this: it destructures `{ data, error }` and renders a
// failed read as a failed read (`agentError`), where this collapsed everything
// into `{ success: false, agent: null }` from a catch — a client whose agent
// lookup was REFUSED would have been told they have no agent. And it is reached
// through a page that has already resolved the portal session, rather than being
// a `"use server"` endpoint that took a bare `contactId` off the wire and
// returned that contact's agent's name, email, phone and bio to anyone who
// guessed a uuid.
