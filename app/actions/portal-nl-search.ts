"use server"

/**
 * app/actions/portal-nl-search.ts — NATURAL-LANGUAGE property search for the
 * BUYER (owner rule: "buyers can search for properties from rentcast/idx
 * using natural language"). The engine already existed (searchPropertiesCore:
 * intent parser → our inventory + RentCast/IDX, Fair-Housing-sanitized
 * explanations) but only agents and the voice admin could reach it — this is
 * the buyer's own doorway on the portal search page. Contact-anchored like
 * every portal action (the buyer's portal user is not the agent); the search
 * logs to client_portal_activity so the "I saw you" recognition and search
 * signals see it.
 *
 * THE FIFTH SIBLING, NOW GATED. Wave 15 put `requireContactAccess` in front of
 * the four buyer-facing tools in buyer-offer-tools.ts and wrote this one down as
 * out of scope. It is the same defect verbatim: a bare `contactId` on a
 * "use server" export, straight onto the service client. Any authenticated user
 * holding a contact uuid could run a PAID RentCast/IDX search billed to that
 * contact's brokerage and stamp an activity row on someone else's client that
 * their agent reads as their buyer's intent. It authorizes through the same one
 * helper, in the same shape, so there is no second auth pattern to keep in step.
 *
 * The gate is not narrower than the surface: it admits the contact themselves
 * (linked user id, matching email, or an accepted+unexpired portal invite) and
 * staff in the contact's own brokerage — exactly the set the portal page at
 * app/portal/[contactId]/ already admits. No real user loses the button.
 */

import { createServiceClient } from "@/lib/supabase/service"
import { requireContactAccess, accessRefusal } from "@/lib/portal/require-contact-access"
import type { CriteriaFit } from "@/lib/buyer-search/explanation-generator"
import type { CriteriaChip } from "@/lib/buyer-search/conversational-search"
import type { ExplanationClaim } from "@/lib/buyer-search/explanation-evidence"
import type { ConstraintAnswer } from "@/lib/buyer-search/explanation-evidence"

export interface PortalSearchResult {
  address: string | null
  city: string | null
  price: number | null
  bedrooms: number | null
  bathrooms: number | null
  headline: string | null
  source: string
  listingId: string | null
  /** Wave 147C (C10): matches / misses / UNKNOWNS against the buyer's criteria — never a guess. */
  fit: CriteriaFit | null
  /** Wave 147C: the neighbourly explanation composed only from `fit`. */
  explanation: string | null
  /**
   * WAVE 148 (148Z — lane 148E Outside-lane 2, owner ruling 8 + contract C18): passed through from the one search engine —
   * WHAT this result is ("Listed by our brokerage" / "MLS listing via IDX" / "RentCast property data — not a verified active
   * listing"), every buyer-facing claim with its evidence, the one gentle question and the offer to meet the agent. The portal
   * derived the label from `source` before; it now shows the engine's own words.
   */
  sourceLabel: string | null
  sourceIsVerifiedActiveListing: boolean | null
  claims: ExplanationClaim[] | null
  followUpQuestion: string | null
  agentOffer: string | null
  /** Wave 150 (lane 150W): the originating MLS a RentCast listing names (its source) and its MLS number — what a save carries. */
  mlsName: string | null
  mlsNumber: string | null
}

/** The action's public answer — named only so the body is one unambiguous
 *  block. A type alias is not an export, and a "use server" file constrains
 *  only what it EXPORTS (async functions). Wave 147C adds the stored criteria
 *  the search ran on (as provenance-labelled chips). */
type PortalSearchOutcome =
  | { ok: true; results: PortalSearchResult[]; criteria: CriteriaChip[]; constraints: ConstraintAnswer | null }
  | { ok: false; error: string }

// TOMBSTONE: local PortalAccessRefusal type + accessRefusal merged onto
// lib/portal/require-contact-access.ts's PortalAccessRefusal / accessRefusal
// (imported above) — §1/§6 SAME BODY census round 3, 2026-09-09.

export async function portalNaturalSearchAction(input: {
  contactId: string
  query: string
}): Promise<PortalSearchOutcome> {
  // Shape check only — it reads nothing and spends nothing, and its answer is
  // the same sentence for every caller, so it may stand in front of the gate
  // (analyzeAddressForBuyer orders its own input check the same way).
  const query = (input.query ?? "").trim().slice(0, 300)
  if (query.length < 5) return { ok: false, error: "Tell me a little more — beds, price range, area…" }

  // ── THE GATE — BEFORE THE SERVICE CLIENT, BEFORE THE PROVIDER ──────────────
  // Refusing has to cost nothing: no privileged read is issued and no paid
  // RentCast/IDX call is made until the caller has been proven to be this
  // contact (or staff on them). It FAILS CLOSED — a refused access check comes
  // back as its own answer rather than being laundered into a decision, and
  // never as a cheerful empty result set, because "no homes matched" is what a
  // buyer would read as a real search that found nothing.
  const access = await requireContactAccess(input.contactId)
  if (!access.ok) return { ok: false, error: accessRefusal(access.error) }

  const svc = createServiceClient()
  // THE ROW READ IS STILL NEEDED, and deliberately so: the gate hands back
  // `brokerageId`, but the activity row below also needs `agent_id`, which the
  // gate does not return and could not substitute for — `agents.id`,
  // `users.id` and `contacts.id` are DISJOINT id spaces, so the gate's `userId`
  // is not an agent id in any sense and writing it into that column would put a
  // row in no staff lane at all (or fail the FK outright). What the gate DOES
  // buy here is the bound on the read: the service client bypasses RLS, so the
  // tenant it resolved is applied as a filter rather than trusted implicitly.
  // The error is destructured because supabase-js RESOLVES a refused read —
  // "no contact" and "the read was refused" used to be the same answer here.
  const { data: contact, error: contactError } = await svc.from("contacts")
    .select("id, brokerage_id, agent_id, has_login")
    .eq("id", input.contactId)
    .eq("brokerage_id", access.brokerageId)
    .maybeSingle()
  if (contactError) {
    console.error("[portal-nl-search] contact read refused:", contactError.message)
    return { ok: false, error: "We couldn't reach your account just now — please try again." }
  }
  if (!contact) return { ok: false, error: accessRefusal("Contact not found") }

  // WAVE 147C (C10) — THE ONE STORE. The buyer's criteria, whichever channel said them (this
  // portal, a reply email, a text, a call, the AI conversation), are read from the single store
  // under the tenant the gate resolved, so the search fills what this query left unsaid and every
  // result is explained against what the buyer actually asked for. A refused read degrades to
  // the query alone (loadBuyerCriteria logs it and answers null — "unknown", not "nothing asked").
  // The tenant bound comes from the contact row, which was itself read under the gate's tenant —
  // the same source the activity row below takes its stamps from.
  const { loadBuyerCriteria } = await import("@/lib/buyer-search/buyer-criteria")
  const storedCriteria = await loadBuyerCriteria(svc, input.contactId, { brokerageId: (contact as { brokerage_id: string | null }).brokerage_id })

  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const searched = await ledgerSessionAction({ brokerageId: access.brokerageId, action: "portal.property_search.run", actor: { type: "user", userId: access.userId }, subject: { type: "contact", id: input.contactId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { contact_self: access.isContactSelf } }, async (): Promise<PortalSearchOutcome> => {
  const { searchPropertiesCore } = await import("@/lib/buyer-search/search-engine")
  // The search's tenant is the contact row's, which was read under the gate's tenant above — the same source the criteria
  // load and the activity row take it from (one tenant chain: the gate bounds the read, the row carries the stamp).
  const r: any = await searchPropertiesCore({
    contactId: input.contactId,
    brokerageId: (contact as { brokerage_id: string | null }).brokerage_id,
    naturalLanguageQuery: query,
    options: { limit: 8, logSignals: true, criteria: storedCriteria },
  }).catch(() => null)
  if (!r?.success) return { ok: false, error: "That search didn't run — try rephrasing (beds, price, area)." }

  // The engagement ledger the recognition + preference rails already read. TENANT-STAMPED: the
  // row's SELECT policy admits the agent side only via has_brokerage_access(brokerage_id) or
  // agent_id = current_user_agent_id(), so the unstamped version of this row told the agent
  // nothing about what their buyer is out there searching for — the one signal it exists to carry.
  // Both columns are nullable, so the insert succeeded and the loss was silent. `.then(ok, err)`
  // was standing in for an error check and could never fire: supabase-js RESOLVES a refused write.
  const searchActivityRow = {
    brokerage_id: (contact as { brokerage_id: string | null }).brokerage_id,
    contact_id: input.contactId,
    agent_id: (contact as { agent_id: string | null }).agent_id,
    activity_type: "nl_property_search",
    metadata: { query },
  }
  const { error: activityError } = await svc.from("client_portal_activity").insert(searchActivityRow)
  if (activityError) console.error("[portal-nl-search] portal activity NOT recorded:", activityError.message)

  const results: PortalSearchResult[] = ((r.results ?? []) as any[]).slice(0, 8).map((m) => ({
    address: m.address ?? null,
    city: m.city ?? null,
    price: m.price ?? null,
    bedrooms: m.bedrooms ?? null,
    bathrooms: m.bathrooms ?? null,
    headline: m.headline ?? null,
    source: String(m.source ?? "platform"),
    listingId: m.listing_id ?? null,
    fit: m.fit ?? null,
    explanation: m.explanation_voice ?? null,
    sourceLabel: m.source_label?.label ?? null,
    sourceIsVerifiedActiveListing: typeof m.source_label?.verified_active_listing === "boolean" ? m.source_label.verified_active_listing : null,
    claims: Array.isArray(m.claims) ? m.claims : null,
    followUpQuestion: m.follow_up_question ?? null,
    agentOffer: m.agent_offer ?? null,
    mlsName: m.mls_name ?? null,
    mlsNumber: m.mls_number ?? null,
  }))
  const { criteriaChips } = await import("@/lib/buyer-search/conversational-search")
  // Wave 150 (lane 150W, canary 7): the engine's hold on the buyer's stated must-haves — passed through so an empty page
  // shows the shortage explanation built from the measured figures, never a bare "nothing matches".
  return { ok: true, results, criteria: storedCriteria ? criteriaChips(storedCriteria) : [], constraints: r.constraint_answer ?? null }
  })
  return "ok" in searched ? searched : { ok: false, error: searched.error ?? "That search didn't run — try rephrasing (beds, price, area)." }
}
