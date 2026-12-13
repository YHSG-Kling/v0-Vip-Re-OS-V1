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
    // WAVE 159 round Z (lane ZRA, A1) — NAMED PUBLIC COLUMNS, NEVER `*` (CLAUDE.md §5: contacts see no financials). These
    // rows reach the browser (the portal page hands them to a "use client" dashboard), and `*` carried the seller's walk-away
    // price, the commission rate, the marketing budget, the seller's contact id, appointment notes and showing instructions to
    // the buyer. Read only what the ranking, the rent query and the card use; the returned object is built from
    // portalListingFields below, never by spreading the row.
    let query = supabase
      .from("listings")
      .select("id, address, city, state, zip, list_price, bedrooms, bathrooms, sqft, status, property_type, primary_photo_url, hoa_dues, year_built, go_live_date, last_price_change_at, created_at")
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
      // LAW 5 (CLAUDE.md §1: consequential actions leave evidence) — each rent lookup is a PAID provider request, so each one
      // leaves its own action-ledger receipt naming who asked (the gate's session user), for whom (the contact), under which
      // tenant (the GATE's) and which area it asked about. WAVE 159 round Z (lane ZRA, A3): the receipt is keyed per tenant,
      // contact, area query and UTC day and carries the figure it bought, so a second view the same day reads that figure back
      // and asks the provider NOTHING (a reload loop used to repeat up to three paid requests per view: the receipt had no key
      // and the rental search is uncached by design). A lookup that could not be recorded is HELD — never a figure made
      // without the record.
      const capRates = await sourceCapRatesForShownHomes(pool, shownIds, {
        brokerageId: access.brokerageId, contactId: params.contactId, userId: access.userId, goal: plan.goal ?? null,
      })
      plan = planPersonaRecommendations({ ...planArgs, capRates })
    }
    const byId = new Map(pool.map((l: any) => [l.id, l]))
    const properties = plan.ranked.slice(0, shown).map((r) => ({ ...portalListingFields(byId.get(r.id) ?? { id: r.id }), match_reason: r.reasons.join(" · ") || null, cap_rate: r.capRate }))
    return { success: true, properties, plan: { lens: plan.lens, goal: plan.goal, personalized: plan.personalized, orderedBy: plan.orderedBy, nextStep: plan.nextStep, asks: plan.asks, capRateNote: plan.capRateNote } }
  } catch (error) {
    console.error("[getRecommendedProperties] Error:", error)
    return { success: false, error: "Failed to fetch recommended properties", properties: [], plan: null }
  }
}

/**
 * WAVE 159 round Z (lane ZRA, A1) — the ONLY fields a returned home carries: public listing facts. What the persona order
 * ranks on (lib/portal/persona-config.ts PersonaRecommendationListing), what a rent query is built from (area, bedrooms,
 * property type) and what the picked-for-you card renders (app/components/portal/PersonaPropertiesDashboard.tsx).
 * `go_live_date` is read for the time on market and is not returned. Never a seller figure, a commission, a budget, a note or
 * a private contact: the reader above does not even select those columns. `primary_image_url` is the name the card reads;
 * the column is `primary_photo_url`.
 */
function portalListingFields(l: Record<string, any>) {
  return {
    id: l.id, address: l.address ?? null, city: l.city ?? null, state: l.state ?? null, zip: l.zip ?? null,
    list_price: l.list_price ?? null, bedrooms: l.bedrooms ?? null, bathrooms: l.bathrooms ?? null, sqft: l.sqft ?? null,
    status: l.status ?? null, property_type: l.property_type ?? null, primary_image_url: l.primary_photo_url ?? null,
    hoa_dues: l.hoa_dues ?? null, year_built: l.year_built ?? null, days_on_market: l.days_on_market ?? null,
    last_price_change_at: l.last_price_change_at ?? null, created_at: l.created_at ?? null,
  }
}

/** At most this many rent queries (each a paid provider request, or today's receipt of one) are answered for one view. */
const RENT_LOOKUPS_PER_VIEW = 3
/** The ledger action every rent lookup for the investor's list is receipted under (one spelling, CLAUDE.md §6). */
const CAP_RATE_ACTION = "portal.investor_cap_rate.source"

/**
 * NOT EXPORTED (a "use server" export is a public endpoint; this spends, so it is reachable only through the gated door
 * above, with the GATE's tenant). One rent query per comparable-rental group — the same area, bedrooms and property type
 * share one median, so they share one paid request — for the first RENT_LOOKUPS_PER_VIEW groups; a shown home past the limit
 * is HELD and says so. The rent reader never throws by contract; a throw anyway is held, never a figure.
 *
 * WAVE 159 round Z (lane ZRA, A3) — ONE PAID REQUEST PER AREA PER CONTACT PER DAY. Each query's receipt is keyed on the tenant,
 * the contact, the query and the UTC day (its explicit idempotency key, UNIQUE on agent_action_ledger), and on success the
 * figure it bought is attached to that same receipt (attachActionEvidence: the median rent and the sample size the cap rate
 * is computed from — never a comparable row, because rental listings are never cached, lib/property/rentcast.ts). Before asking, today's receipts are read (service
 * client, tenant-pinned, error read): a query with an executed receipt is answered from it and the provider is not asked. A
 * racing view loses the key (23505), is not run, and reads the winner's figure back. A failure that may pass (the provider
 * did not answer, the reader threw, the IDX check could not be read) settles `failed`, so a later view may ask again, and the
 * ledger's loop cap stops it after three unchanged failures. A refused read of today's receipts asks NOTHING (fail closed).
 */
async function sourceCapRatesForShownHomes(
  pool: Array<Record<string, any>>, shownIds: string[], a: { brokerageId: string; contactId: string; userId: string; goal: string | null },
): Promise<Record<string, import("@/lib/portal/persona-config").CapRateFigure>> {
  type Figure = import("@/lib/portal/persona-config").CapRateFigure
  const { estimateMonthlyRentFromComps, capRateFromProviderRent, PROVIDER_RENT_LABEL } = await import("@/lib/property/rent-estimate")
  const { ledgerSessionAction, attachActionEvidence, LEDGER_LOOP_STOPPED } = await import("@/lib/kernel/action-ledger")
  const { createServiceClient } = await import("@/lib/supabase/service")
  type RentEstimate = Awaited<ReturnType<typeof estimateMonthlyRentFromComps>>
  const svc = createServiceClient()
  const byId = new Map(pool.map((l) => [String(l.id), l]))
  const groups = new Map<string, string[]>()
  for (const id of shownIds) {
    const l = byId.get(id)
    if (!l) continue
    const q = [l.zip ?? "", l.city ?? "", l.state ?? "", l.bedrooms ?? "", l.property_type ?? ""].map((v) => String(v).trim().toLowerCase()).join("|")
    groups.set(q, [...(groups.get(q) ?? []), id])
  }
  const out: Record<string, Figure> = {}
  const hold = (ids: string[], reason: string) => { for (const id of ids) out[id] = { status: "held", reason } }
  const entries = [...groups.entries()]
  for (const [, members] of entries.slice(RENT_LOOKUPS_PER_VIEW)) {
    hold(members, `Cap rate held. At most ${RENT_LOOKUPS_PER_VIEW} rent lookups are made for one view (each is a paid request), and this home was not among them. Open the home for its own investment snapshot.`)
  }
  const asked = entries.slice(0, RENT_LOOKUPS_PER_VIEW)
  if (asked.length === 0) return out
  const day = new Date().toISOString().slice(0, 10)
  // The receipt's explicit key (an explicit key wins over a derived one): the action, the tenant, the contact, the day, the query.
  const keyOf = (q: string) => [CAP_RATE_ACTION, a.brokerageId, a.contactId, day, q].join(":")

  // The figure a receipt stores, and the estimate it stands for (capRateFromProviderRent reads only these fields).
  const stored = (detail: unknown): RentEstimate | null => {
    const f = (detail && typeof detail === "object" ? (detail as Record<string, any>).rent_figure : null) as Record<string, any> | null
    if (!f || typeof f !== "object" || typeof f.available !== "boolean") return null
    return {
      kind: "provider_sourced_rent_comps", provider: "rentcast", label: typeof f.label === "string" ? f.label : PROVIDER_RENT_LABEL,
      available: f.available, monthlyRent: typeof f.monthlyRent === "number" ? f.monthlyRent : null, rangeLow: null, rangeHigh: null,
      sampleSize: typeof f.sampleSize === "number" ? f.sampleSize : 0, comps: [], unavailableNote: typeof f.unavailableNote === "string" ? f.unavailableNote : null,
      unavailableReason: f.unavailableReason ?? null, eligibilityReason: null,
    }
  }
  const figuresFrom = (est: RentEstimate, members: string[]) => {
    for (const id of members) {
      const f = capRateFromProviderRent(est, byId.get(id)?.list_price ?? null)
      out[id] = "held" in f ? { status: "held", reason: f.held } : { status: "sourced", ...f, label: est.label }
    }
  }
  // A failure that may pass on its own: the provider did not answer, or the IDX check could not be read. Not kept for the day.
  const mayPass = (est: RentEstimate) => est.unavailableReason === "provider_error" || est.eligibilityReason === "idx_check_unreadable"

  const { data: today, error: todayErr } = await svc.from("agent_action_ledger")
    .select("idempotency_key, status, detail").eq("brokerage_id", a.brokerageId).eq("action", CAP_RATE_ACTION)
    .in("idempotency_key", asked.map(([q]) => keyOf(q)))
  if (todayErr) {
    for (const [, members] of asked) hold(members, "Cap rate held. Today's earlier rent lookups could not be read, so none was made (a paid request is never repeated on an unread record). Nothing was estimated in its place.")
    return out
  }
  const receipts = new Map(((today ?? []) as Array<{ idempotency_key: string; status: string; detail: unknown }>).map((r) => [r.idempotency_key, r]))

  for (const [q, members] of asked) {
    const key = keyOf(q)
    const prior = receipts.get(key)
    const reuse = prior?.status === "executed" ? stored(prior.detail) : null
    if (reuse) { figuresFrom(reuse, members); continue }
    const first = byId.get(members[0])!
    let ran = false
    let est: RentEstimate | null = null
    await ledgerSessionAction({
      brokerageId: a.brokerageId, action: CAP_RATE_ACTION, actor: { type: "user", userId: a.userId },
      subject: { type: "contact", id: a.contactId }, riskClass: "READ", reasonCode: "HUMAN_REQUESTED", idempotencyKey: key,
      detail: {
        homes_shown: shownIds.length, max_rent_lookups: RENT_LOOKUPS_PER_VIEW, goal: a.goal, lookup_day: day,
        rent_query: { zip: first.zip ?? null, city: first.city ?? null, state: first.state ?? null, bedrooms: first.bedrooms ?? null, property_type: first.property_type ?? null },
      },
    }, async (): Promise<{ success: boolean; error?: string }> => {
      ran = true
      try {
        est = await estimateMonthlyRentFromComps({
          brokerageId: a.brokerageId, contactId: a.contactId, city: first.city ?? null, state: first.state ?? null, zip: first.zip ?? null,
          bedrooms: first.bedrooms ?? null, bathroomsMin: null, propertyType: first.property_type ?? null,
          // The buyer-portal investment lane (the snapshot's own lane) — never buyer_search.
          systemSource: "portal_investment_snapshot",
        })
      } catch (e) {
        console.error("[getRecommendedProperties] rent lookup threw:", (e as Error)?.message ?? e)
      }
      const got = est as RentEstimate | null
      if (!got || mayPass(got)) return { success: false, error: "the rent lookup did not complete; a later view may ask again" }
      // The figure rides THIS receipt, found by its own key in this tenant (the claim's id is the ledger's, not handed to run).
      const own = await svc.from("agent_action_ledger").select("id").eq("brokerage_id", a.brokerageId).eq("idempotency_key", key).maybeSingle()
      if (own.error || !own.data?.id) return { success: false, error: `the rent figure could not be recorded: ${own.error?.message ?? "the receipt was not found"}` }
      const kept = await attachActionEvidence({
        id: own.data.id as string, brokerageId: a.brokerageId,
        evidence: { rent_figure: { available: got.available, monthlyRent: got.monthlyRent, sampleSize: got.sampleSize, label: got.label, unavailableNote: got.unavailableNote, unavailableReason: got.unavailableReason } },
      }, { client: svc })
      return kept.ok ? { success: true } : { success: false, error: `the rent figure could not be recorded: ${kept.error}` }
    }, { client: svc })
    const bought = est as RentEstimate | null
    if (ran) {
      // This view paid for the answer, so it shows it — even when the record of it failed (a later view then asks again).
      if (bought) figuresFrom(bought, members)
      else hold(members, "Cap rate held. The rent lookup failed, so no rent could be read. Nothing was estimated in its place.")
      continue
    }
    // Not run: the key was already taken (another view today, or one racing this one). Read that receipt's figure back.
    const back = await svc.from("agent_action_ledger").select("status, outcome, detail").eq("brokerage_id", a.brokerageId).eq("idempotency_key", key).maybeSingle()
    const theirs = !back.error && back.data?.status === "executed" ? stored(back.data.detail) : null
    if (theirs) { figuresFrom(theirs, members); continue }
    hold(members, back.data?.status === "proposed"
      ? "Cap rate held. A rent lookup for this area is already under way; reload in a moment for its figure. Nothing was estimated in its place."
      : back.data?.outcome === LEDGER_LOOP_STOPPED
        ? "Cap rate held. The rent lookup for this area failed three times today, so it is not tried again today. Nothing was estimated in its place."
        : "Cap rate held. The rent lookups could not be recorded, so none was made. Nothing was estimated in its place.")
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
