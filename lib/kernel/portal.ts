// lib/kernel/portal.ts
// LAYER 0 — Portal-facing display functions.
// Reads milestone timeline for contact portal. Source of truth:
// lifecycle_events only. Does NOT query activities. The lifetime education
// track lived here (getLifetimeTrack) and is now tombstoned below — MOUNTED
// onto lib/kernel/education.ts's getEducationPlan pipeline (see the tombstone
// for the wave-55 detail).

import { createClient } from "@/lib/supabase/server"
import { processKernelEvent } from "./notification-engine"
import { KernelEvent } from "./events"
import type { SupabaseClient } from "@supabase/supabase-js"
import { resolveMilestoneIdentity } from "@/lib/transactions/milestone-identity"
// EIGHT of this block's twelve names were imported and never used. They split
// cleanly into two classes, and neither is a build:
//
// 1. WRONG LAYER — `PORTAL_ERRORS`, `createPortalSuccess`,
//    `createPortalErrorResponse` and `PORTAL_VALIDATION_RULES` shape an HTTP
//    RESPONSE. This file is Layer 0: it returns data, it does not answer
//    requests. The three that are live are live at the layer that owns them —
//    app/api/portal/[contactId]/view/route.ts:19-21 and
//    app/api/portal/[contactId]/modules/route.ts:19-21 both import and use them
//    on every exit path. (`PORTAL_VALIDATION_RULES` has no consumer at all; that
//    is an ORPHANED-EXPORT question about portal-contracts.ts, not a missing
//    wire here, and it is left for that census.)
//
// 2. A DUPLICATE OF THE WIRED SHAPES — `PortalVisibilityInput/Output` and
//    `NavigationBuildInput/Output` describe two functions this module already
//    has under different names, which is the one-vocabulary defect, not a gap:
//      · visibility  → `determinePortalModules` (:287) returns exactly those
//        booleans (buyer_smart_search, seller_listing_actions, …) and
//        `requireContactAccess` (lib/portal/require-contact-access) answers the
//        `canAccessPortal` half for both routes.
//      · navigation  → `buildPortalNav` (:452), whose `NavItem[]` is what the
//        one real caller consumes (app/portal/[contactId]/layout.tsx:258).
//    The wired pair is the survivor; the declared-but-unconsumed pair is the
//    duplicate. Nothing was lost, and no capability disappeared with the import.
import type {
  PortalViewOutput,
  PortalModulesOutput,
  PortalViewInput,
  PortalModulesInput,
} from "./portal-contracts"

// ─── PORTAL VIEW TYPES ────────────────────────────────────────────────────────

export type PortalView = 'buyer' | 'seller' | 'lifetime'

export interface NavItem {
  label: string
  href: string
  icon?: string
}

import type { SaleBeforeBuyDependency } from "./dual-intent-linker"
import { journeyUserKey } from "./dual-intent-linker"
import { TXN_STATUSES_ACTIVE } from "@/lib/enrichment/deal-vocabulary"
import { TRANSACTION_STATUSES_IN_ESCROW } from "@/lib/transactions/transaction-status"

/**
 * The dual-journey resolution that sits ON TOP of determinePortalView — it does
 * NOT replace it. determinePortalView still returns the single canonical view
 * (buyer | seller | lifetime) for everyone, unchanged. resolveDualPortalView
 * adds the orthogonal question the single resolver never answered: does this ONE
 * contact carry BOTH journeys (the "must sell to buy" case)? When it does, the
 * page renders a TABBED Buy | Sell portal instead of collapsing to one side.
 */
export interface DualPortalResolution {
  /** True when the contact is genuinely dual (contact_type='both' OR both journey_states sides exist). */
  isDual: boolean
  /** The single-journey view determinePortalView resolves — preserved verbatim for non-dual contacts AND as the dual portal's default tab. */
  baseView: PortalView
  /** Why dual was (or was not) concluded — for logging/debugging. */
  reason: string
  /** The cross-journey sale→buy dependency stamped on the journey_states rows (when dual). */
  dependency: SaleBeforeBuyDependency | null
}

/**
 * dualBannerPredicate — pure: should the page show the "your purchase is
 * contingent on selling your current home" dependency BANNER? Only when the
 * dependency exists, is gating, and is NOT yet satisfied (the sale hasn't closed).
 * A non-gated dependency (cash buyer / independent funding) or a satisfied one
 * (sale already closed) → no banner. Honest when there is no dependency at all.
 */
export function dualBannerPredicate(dependency: SaleBeforeBuyDependency | null): boolean {
  if (!dependency) return false
  return dependency.gated && !dependency.satisfied
}

/**
 * KERNEL CONTRACT: resolveDualPortalView — the additive dual-journey resolver.
 *
 * Runs determinePortalView FIRST (so the single-journey resolution is byte-for-byte
 * unchanged for everyone — buyer/seller/lifetime + every reason code), THEN asks the
 * orthogonal dual question:
 *   · contact_type = 'both'  → dual, OR
 *   · BOTH journey_states sides exist for this contact (`${id}:buyer` AND `${id}:seller`,
 *     the rows the dual-intent linker writes) → dual.
 * Non-dual contacts get { isDual:false, baseView } and the page behaves exactly as before.
 *
 * When dual, it reads the sale→buy dependency the linker stamped into the journey_states
 * metadata_json so the page can surface the gate banner without recomputing anything.
 */
export async function resolveDualPortalView(
  supabase: SupabaseClient,
  input: PortalViewInput
): Promise<DualPortalResolution> {
  // The single-journey resolution is the source of truth for the base view — never altered.
  const base = await determinePortalView(supabase, input)

  // An explicit admin override is a deliberate single-view escape hatch — honor it, never dual.
  if (input.overrideView) {
    return { isDual: false, baseView: base.view, reason: 'ADMIN_OVERRIDE_SINGLE', dependency: null }
  }

  try {
    const { contactId } = input

    // Signal 1 — the canonical dual vocabulary on the contact itself.
    const { data: contact } = await supabase
      .from("contacts")
      .select("contact_type")
      .eq("id", contactId)
      .maybeSingle()
    const contactTypeIsBoth = (contact as any)?.contact_type === 'both'

    // Signal 2 — BOTH journey_states sides exist (the linker's two cross-linked rows).
    const buyerKey = journeyUserKey(contactId, "buyer")
    const sellerKey = journeyUserKey(contactId, "seller")
    const { data: journeys } = await supabase
      .from("journey_states")
      .select("user_id, metadata_json")
      .eq("contact_id", contactId)
      .in("user_id", [buyerKey, sellerKey])

    const jList = (journeys ?? []) as Array<{ user_id: string; metadata_json: string | null }>
    const hasBuyerSide = jList.some(j => j.user_id === buyerKey)
    const hasSellerSide = jList.some(j => j.user_id === sellerKey)
    const hasBothSides = hasBuyerSide && hasSellerSide

    // Signal 3 (wave 94) — the DEALS say so: this one contact is the buyer on one live
    // transaction and the seller on another (the "sell one, buy one" client whose
    // contact_type was never changed to 'both' and whom the linker never saw). Statuses
    // are the deal vocabulary's ACTIVE set — never a hand-typed list (§6).
    let activeDealsBothSides = false
    if (!contactTypeIsBoth && !hasBothSides) {
      const { data: deals, error: dealsErr } = await supabase
        .from("transactions")
        .select("buyer_contact_id, seller_contact_id, status")
        .or(`buyer_contact_id.eq.${contactId},seller_contact_id.eq.${contactId}`)
        .in("status", [...TXN_STATUSES_ACTIVE])
      if (dealsErr) console.warn("[Portal] resolveDualPortalView deal-side read refused:", dealsErr.message)
      const dl = (deals ?? []) as Array<{ buyer_contact_id: string | null; seller_contact_id: string | null }>
      // A dual-AGENCY deal (one contact on both sides of ONE row) is not a dual client.
      const buys = dl.some(d => d.buyer_contact_id === contactId && d.seller_contact_id !== contactId)
      const sells = dl.some(d => d.seller_contact_id === contactId && d.buyer_contact_id !== contactId)
      activeDealsBothSides = buys && sells
    }

    const isDual = contactTypeIsBoth || hasBothSides || activeDealsBothSides
    if (!isDual) {
      return { isDual: false, baseView: base.view, reason: 'SINGLE_JOURNEY', dependency: null }
    }

    // Recover the dependency the linker stamped on either side (buyer side preferred —
    // it carries the gate it's gated ON). Read-only; we never recompute or fabricate.
    let dependency: SaleBeforeBuyDependency | null = null
    const preferred = jList.find(j => j.user_id === buyerKey) ?? jList[0]
    if (preferred?.metadata_json) {
      try {
        const meta = JSON.parse(preferred.metadata_json) as { dependency?: SaleBeforeBuyDependency }
        dependency = meta?.dependency ?? null
      } catch {
        dependency = null
      }
    }

    return {
      isDual: true,
      baseView: base.view,
      reason: contactTypeIsBoth ? 'CONTACT_TYPE_BOTH' : hasBothSides ? 'BOTH_JOURNEY_STATES' : 'ACTIVE_DEALS_BOTH_SIDES',
      dependency,
    }
  } catch (error) {
    // Any failure falls back to the single-journey behavior — dual is purely additive.
    console.warn("[Portal] resolveDualPortalView fell back to single view:", error)
    return { isDual: false, baseView: base.view, reason: 'DUAL_RESOLVE_ERROR', dependency: null }
  }
}

// ─── THE PORTAL LAYOUTS — ONE KERNEL ANSWER FOR EVERY SURFACE (wave 94) ───────
//
// OWNER RULING, verbatim: "on a dual, the seller should see both the seller and buyer
// layout and seller sees the seller's layout which the kernel determines the portal
// layout which is built."
//
// The kernel already decided this — resolveDualPortalView above — but only the portal
// HOME asked it. The shell (layout.tsx: nav + modules) and every sub-page asked the
// single-view determinePortalView instead, so a dual client saw both journeys on the
// home tab and then a seller-only (or buyer-only) nav, and was bounced off Smart
// Search / Showings / Properties for the half of their move the home had just shown
// them. This is the ONE question every surface now asks: WHICH LAYOUTS does this
// contact's portal show? Built on resolveDualPortalView (no second resolver), so the
// single-journey answer for everyone else is byte-for-byte what it was.
//
//   dual client      → ["seller", "buyer"]   (seller first: a "must sell to buy" move
//                                              starts with the home they own)
//   seller only      → ["seller"]
//   buyer only       → ["buyer"]
//   lifetime         → ["lifetime"]           (a closed client with no live deal)

export interface PortalLayoutResolution extends DualPortalResolution {
  /** Every layout this contact's portal shows, primary first. Never empty. */
  layouts: PortalView[]
  /** The layout the shell, labels and default tab lead with. */
  primary: PortalView
  /** Wave 102 (102B), READ ONLY: the co-buyer / spouse contacts the relationship graph knows for
   *  this client (lib/kernel/relationship-graph.ts household). Never changes the layouts. */
  householdContactIds: string[]
}

/**
 * PURE — the layouts for a dual resolution. Exported so the proof drives every arm.
 *
 * `hasClosedDeal` (wave 95): a client who CLOSED a deal with us and is ALSO on a live
 * one — the seller who sold and is now buying their next home — keeps the LIFETIME
 * layout (their sold/owned home, value, touchpoints) beside the live journey's
 * layout(s), lifetime LAST so the live deal still leads. Omitted / false → the
 * wave-94 answer, byte for byte.
 */
export function portalLayoutsFor(
  res: Pick<DualPortalResolution, "isDual" | "baseView"> & { hasClosedDeal?: boolean },
): PortalView[] {
  if (res.baseView === "lifetime") return ["lifetime"]
  const live: PortalView[] = res.isDual ? ["seller", "buyer"] : [res.baseView]
  return res.hasClosedDeal ? [...live, "lifetime"] : live
}

/**
 * The client the layout resolution reads deals with. A PORTAL CLIENT CANNOT SEE ITS OWN
 * DEALS through its session: public.transactions' SELECT policies admit agents, team
 * leads, brokerage staff, vendors and platform admins — no contact-self policy — so every
 * deal read below came back successfully EMPTY for the client themselves (live walk,
 * wave 95: a seller whose sale had CLOSED resolved to ["buyer"], reason SINGLE_JOURNEY,
 * and never saw the lifetime home). Gate first, then the service client (CLAUDE.md §4):
 * requireContactAccess admits the contact themselves or same-brokerage staff. A refused
 * or failed gate elevates NOTHING — the caller's own (RLS) client is used, which can
 * only show less, never another tenant's deals.
 */
async function portalLayoutClient(
  supabase: SupabaseClient,
  input: PortalViewInput,
): Promise<{ client: SupabaseClient; brokerageId: string | null }> {
  if (input.overrideView) return { client: supabase, brokerageId: null }
  try {
    const { requireContactAccess } = await import("@/lib/portal/require-contact-access")
    const access = await requireContactAccess(input.contactId, { client: supabase })
    if (!access.ok) return { client: supabase, brokerageId: null }
    const { createServiceClient } = await import("@/lib/supabase/service")
    return { client: createServiceClient() as unknown as SupabaseClient, brokerageId: access.brokerageId }
  } catch {
    return { client: supabase, brokerageId: null }
  }
}

/**
 * KERNEL CONTRACT: the client a portal SUB-PAGE reads this contact's deals with (wave 96).
 * The same gate as the layout resolution — it IS portalLayoutClient, not a second gate —
 * because every app/portal/[contactId] page that read `transactions` (and the deal tables
 * whose RLS hangs off it) with the client's own session came back successfully EMPTY
 * for the client themselves. Admitted → the service client plus the tenant the gate
 * resolved; EVERY read through it must stay scoped to this contact's deals (via
 * clientTransactionFilter / a deal id that came from such a read) AND, where the table
 * carries it, `.eq("brokerage_id", brokerageId)`. Refused or failed → the caller's own
 * session client and brokerageId null: RLS still applies, so it can only show less.
 * The session client is PASSED IN — this module never builds the cookie client.
 */
export async function portalDealClient(
  supabase: SupabaseClient,
  contactId: string,
): Promise<{ client: SupabaseClient; brokerageId: string | null }> {
  return portalLayoutClient(supabase, { contactId })
}

/**
 * Pin a query read through portalDealClient to the tenant its gate resolved. A null
 * tenant means the gate did not elevate — the client is the caller's own session and
 * RLS scopes the read — so the query is returned untouched (never `.eq(…, null)`).
 */
export function scopeToDealTenant<Q>(query: Q, brokerageId: string | null): Q {
  return brokerageId ? ((query as unknown as { eq: (c: string, v: string) => Q }).eq("brokerage_id", brokerageId)) : query
}

/**
 * WAVE 159 · ROUND QZ · LANE XB — WHICH OF THE TENANT HOMES A PORTAL CLIENT IS LOOKING AT ARE UNDER CONTRACT.
 *
 * `listings.status` moves only through the listing's own lifecycle machine (lifecycle.ts statusForStage). An accepted offer
 * that becomes a deal through the compliance gate (app/actions/buyer-offer/submit-to-compliance.ts → lib/transactions/
 * offer-bridge.ts createTransactionFromOffer) moves the TRANSACTION to under contract and leaves the listing row "active" — the
 * agent's listings board derives its row from the deal for that reason (lane FQ4, app/dashboard/listings/page.tsx). A buyer's
 * saved home then read "Request a showing", nothing on its card saying otherwise, while the title and lender portals showed
 * the same house under contract.
 *
 * The buyer may not read that deal — it is someone else's (no contact policy on transactions; CLAUDE.md §5) — so this answers
 * ONE question and returns nothing else: which of THESE listing ids (the caller passes the ids of homes the client saved or is
 * shown) carry a deal IN ESCROW (TRANSACTION_STATUSES_IN_ESCROW). Never a deal id, a party, a price or a date. Gate first —
 * portalLayoutClient, i.e. requireContactAccess — then the service client pinned to the gate's tenant (unconditionally: a gate
 * that did not resolve a tenant answers `unavailable` and reads nothing). A refused read is also `unavailable`, with no ids:
 * the caller then shows the listing's own status, which can only say less.
 */
export async function portalListingsInEscrow(
  supabase: SupabaseClient,
  contactId: string,
  listingIds: readonly (string | null | undefined)[],
): Promise<{ ids: Set<string>; unavailable: boolean }> {
  const ids = [...new Set(listingIds.filter((id): id is string => typeof id === "string" && PORTAL_UUID_RE.test(id)))]
  if (ids.length === 0) return { ids: new Set(), unavailable: false }
  const { client, brokerageId } = await portalLayoutClient(supabase, { contactId })
  if (!brokerageId) return { ids: new Set(), unavailable: true }
  const { data, error } = await client
    .from("transactions")
    .select("listing_id")
    .eq("brokerage_id", brokerageId)
    .in("listing_id", ids)
    .in("status", [...TRANSACTION_STATUSES_IN_ESCROW])
    .is("deleted_at", null)
  if (error) {
    console.error("[portal] listings-in-escrow read refused — saved homes keep their listing's own status:", error.message)
    return { ids: new Set(), unavailable: true }
  }
  return { ids: new Set(((data ?? []) as Array<{ listing_id: string | null }>).map((r) => r.listing_id).filter((id): id is string => !!id)), unavailable: false }
}

// ─── CLIENT-VISIBLE DEAL DOCUMENTS (wave 98) — the RULE lives in the client-safe pure module
// lib/kernel/deal-document-visibility.ts (the staff toggle, a client component, needs it and this
// module imports the cookie client); every portal READ of transaction_documents goes through
// portalDealClient above and filters with that module's isClientVisibleDealDocument.

/**
 * Wave 100 (lane 100C) — the staff Show/Hide flags of the client's own folder
 * (client_documents.client_visible, m695), read SEPARATELY from the row list so a refused
 * read (42703 before m695 is applied, or any refusal) FAILS CLOSED to "nothing staff-shown"
 * without also hiding the documents the client uploaded themselves (those pass on
 * uploaded_by alone — isClientVisibleClientDocument). Returns id → flag; absent = false.
 */
export async function readClientDocumentVisibilityFlags(
  db: { from: (t: string) => any },
  ids: string[],
): Promise<Map<string, boolean>> {
  const flags = new Map<string, boolean>()
  if (ids.length === 0) return flags
  const { data, error } = await db.from("client_documents").select("id, client_visible").in("id", ids)
  if (error) {
    console.error("[portal] client_documents visibility flags refused — treating every row as staff-hidden:", error.message)
    return flags
  }
  for (const r of (data ?? []) as Array<{ id: string; client_visible?: boolean | null }>) flags.set(r.id, r.client_visible === true)
  return flags
}

/** KERNEL CONTRACT: the portal layouts for a contact — what every portal surface reads. */
export async function resolvePortalLayouts(
  supabase: SupabaseClient,
  input: PortalViewInput,
): Promise<PortalLayoutResolution> {
  const { client, brokerageId } = await portalLayoutClient(supabase, input)
  const dual = await resolveDualPortalView(client, input)
  // Has this client CLOSED a deal with us (any side)? Only asked when the base view is a
  // live journey — a lifetime base already shows the home — and only on the gated,
  // tenant-scoped path. A refused read adds nothing.
  let hasClosedDeal = false
  if (dual.baseView !== "lifetime" && brokerageId) {
    const { data: closed, error: closedErr } = await client
      .from("transactions")
      .select("id")
      .eq("brokerage_id", brokerageId)
      .or(clientTransactionFilter(input.contactId))
      .eq("status", "closed")
      .limit(1)
    if (closedErr) console.warn("[Portal] resolvePortalLayouts closed-deal read refused:", closedErr.message)
    hasClosedDeal = !closedErr && (closed ?? []).length > 0
  }
  const layouts = portalLayoutsFor({ ...dual, hasClosedDeal })
  // RELATIONSHIP GRAPH (wave 102, lane 102B) — READ ONLY, NO LAYOUT CHANGE: the co-buyer / spouse
  // contacts the graph knows (lib/kernel/relationship-graph.ts household) ride on the resolution so a
  // dual-client surface can NAME the other party; the layouts above are byte-for-byte unchanged.
  // Gated, tenant-scoped client; a refused read (or no graph yet) is an empty household.
  let householdContactIds: string[] = []
  if (brokerageId) {
    try {
      const { household } = await import("@/lib/kernel/relationship-graph")
      const hh = await household(client, { brokerageId, contactId: input.contactId })
      if (!hh.ok && hh.error) console.warn("[Portal] resolvePortalLayouts household read refused:", hh.error)
      householdContactIds = hh.members.filter((m) => m.type === "co_buyer" || m.type === "spouse_partner").map((m) => m.contactId)
    } catch (e) {
      console.warn("[Portal] resolvePortalLayouts household read failed:", e)
    }
  }
  return { ...dual, layouts, primary: layouts[0], householdContactIds }
}

/** Does this contact's portal show `view`? The gate every sub-page uses. */
export function portalShowsLayout(res: { layouts: readonly PortalView[] }, view: PortalView): boolean {
  return res.layouts.includes(view)
}

/**
 * The shell nav for every layout the contact sees, primary layout's order first, one
 * entry per destination. A single-layout portal gets exactly buildPortalNav's list.
 */
export function buildPortalNavForLayouts(
  layouts: readonly PortalView[],
  modules: Record<string, boolean>,
  contactId: string,
): NavItem[] {
  const seen = new Set<string>()
  const out: NavItem[] = []
  for (const view of layouts) {
    for (const item of buildPortalNav(view, modules, contactId)) {
      if (seen.has(item.href)) continue
      seen.add(item.href)
      out.push(item)
    }
  }
  return out
}

/**
 * The module map for every layout the contact sees: a module is on when ANY of the
 * layouts turns it on by default — and an agent's explicit contact_portal_modules
 * override (read inside determinePortalModules) still wins, because it is applied
 * identically in each per-layout read.
 */
export async function determinePortalModulesForLayouts(
  supabase: SupabaseClient,
  input: { contactId: string; layouts: readonly PortalView[] },
): Promise<Record<string, boolean>> {
  const merged: Record<string, boolean> = {}
  for (const view of input.layouts) {
    const out = await determinePortalModules(supabase, { contactId: input.contactId, view })
    for (const [key, on] of Object.entries(out.modules)) merged[key] = (merged[key] ?? false) || on
  }
  return merged
}

// ─── THE LIFETIME HOME — EVERY SIDE THE CLIENT WAS ON (wave 94) ───────────────
//
// The lifetime view read `transactions.contact_id` ONLY — the deal's MAIN contact. On a
// dual deal, or for our seller on any deal where contact_id names the buyer, the client
// was on the deal (buyer_contact_id / seller_contact_id) and still saw NO home, no
// closing documents, and their testimonial carried no transaction. determinePortalView
// already reads both side columns to decide "lifetime"; the lifetime reads now ask the
// same question it asked.

const PORTAL_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * The PostgREST `.or()` filter for every transaction this contact is a CLIENT on —
 * main contact, buyer side or seller side. A non-uuid id matches nothing (it is
 * interpolated into a filter string, so it is validated, never passed through).
 */
export function clientTransactionFilter(contactId: string): string {
  if (!PORTAL_UUID_RE.test(contactId)) return "id.is.null"
  return `contact_id.eq.${contactId},buyer_contact_id.eq.${contactId},seller_contact_id.eq.${contactId}`
}

/**
 * PURE — which closed deal is this lifetime client's HOME? The newest deal where they
 * BOUGHT (that is the house they own now); failing that, the newest deal they were on
 * at all (a seller-only client still sees the deal they closed with us). Rows are
 * expected newest-first, as the reads order them.
 */
export function pickLifetimeHomeTransaction<T extends { buyer_contact_id?: string | null }>(
  rows: readonly T[],
  contactId: string,
): T | null {
  return rows.find((r) => r.buyer_contact_id === contactId) ?? rows[0] ?? null
}

/** The street line of an address, normalised for comparison ("12 Main St., Austin" → "12 main st"). */
function streetKey(address: string | null | undefined): string {
  return (address ?? "").split(",")[0].toLowerCase().replace(/[.#]/g, "").replace(/\s+/g, " ").trim()
}

/**
 * PURE — the lifetime home's "neighborhood activity" WITHOUT the client's own home
 * (wave 96). The read excluded `transaction.listing_id`, but the lifetime deal read
 * never selected that column, so the exclusion was always the nil uuid and the
 * client's own sold home led their neighbourhood list. Excludes by listing id when
 * the deal has one AND by street line, because a deal on an off-market or outside
 * listing has no listing id while the listings table can still hold that address.
 */
export function excludeOwnHome<T extends { id?: string | null; address?: string | null }>(
  listings: readonly T[],
  home: { listing_id?: string | null; property_address?: string | null } | null,
): T[] {
  if (!home) return [...listings]
  const ownStreet = streetKey(home.property_address)
  return listings.filter((l) =>
    !(home.listing_id && l.id === home.listing_id) &&
    !(ownStreet && streetKey(l.address) === ownStreet))
}

// ─── PORTAL SHELL KERNEL FUNCTIONS ────────────────────────────────────────────

/**
 * KERNEL CONTRACT: Determines the portal view type for a contact.
 * 
 * Input: PortalViewInput { contactId }
 * Output: PortalViewOutput { view, reason, buyerStage, isPropertyOwner }
 * 
 * Decision logic:
 * 1. If buyer_stage = 'BUYER_LIFETIME' → 'lifetime'
 * 2. Else if contact has closed transaction AND no active transaction → 'lifetime'
 * 3. Else if contact_type = 'seller' OR contact has active listing → 'seller'
 * 4. Else → 'buyer'
 */
export async function determinePortalView(
  supabase: SupabaseClient,
  input: PortalViewInput
): Promise<PortalViewOutput> {
  try {
    const { contactId, overrideView } = input

    // Override for testing/admin
    if (overrideView) {
      return {
        view: overrideView,
        reason: 'ADMIN_OVERRIDE',
        buyerStage: 'UNKNOWN',
        isPropertyOwner: false,
      }
    }

    // Fetch contact with related data
    const { data: contact, error: contactError } = await supabase
      .from("contacts")
      .select("contact_type, buyer_stage, agent_id")
      .eq("id", contactId)
      .maybeSingle()

    if (contactError || !contact) {
      console.error("[Portal] Contact not found:", contactId)
      return {
        view: 'buyer',
        reason: 'DEFAULT_FALLBACK',
        buyerStage: 'UNKNOWN',
        isPropertyOwner: false,
      }
    }

    // Check for lifetime status via buyer_stage
    if (contact.buyer_stage === 'BUYER_LIFETIME') {
      return {
        view: 'lifetime',
        reason: 'BUYER_LIFETIME_STATUS',
        buyerStage: contact.buyer_stage,
        isPropertyOwner: true,
      }
    }

    // Check for closed transaction with no active transaction
    const { data: transactions } = await supabase
      .from("transactions")
      .select("id, status")
      .or(`buyer_contact_id.eq.${contactId},seller_contact_id.eq.${contactId}`)

    const hasClosedTransaction = transactions?.some(t => 
      t.status === 'closed' || t.status === 'completed'
    )
    const hasActiveTransaction = transactions?.some(t => 
      t.status !== 'closed' && t.status !== 'completed' && t.status !== 'cancelled'
    )

    if (hasClosedTransaction && !hasActiveTransaction) {
      return {
        view: 'lifetime',
        reason: 'CLOSED_TRANSACTION_NO_ACTIVE',
        buyerStage: contact.buyer_stage,
        isPropertyOwner: true,
      }
    }

    // Check for seller status
    if (contact.contact_type === 'seller') {
      return {
        view: 'seller',
        reason: 'SELLER_CONTACT_TYPE',
        buyerStage: contact.buyer_stage,
        isPropertyOwner: false,
      }
    }

    // Check for an active listing where THIS contact is the seller (not merely
    // any listing owned by their agent — that misrouted buyers to the seller view).
    const { data: listings } = await supabase
      .from("listings")
      .select("id, status")
      .eq("seller_contact_id", contactId)
      .in("status", ["active", "pending", "coming_soon"])

    if (listings && listings.length > 0) {
      return {
        view: 'seller',
        reason: 'ACTIVE_LISTING',
        buyerStage: contact.buyer_stage,
        isPropertyOwner: false,
      }
    }

    return {
      view: 'buyer',
      reason: 'DEFAULT_BUYER',
      buyerStage: contact.buyer_stage,
      isPropertyOwner: false,
    }
  } catch (error) {
    console.error("[Portal] Error determining portal view:", error)
    return {
      view: 'buyer',
      reason: 'ERROR_FALLBACK',
      buyerStage: 'UNKNOWN',
      isPropertyOwner: false,
    }
  }
}

/**
 * WHO ENABLED A MODULE. `contact_portal_modules.enabled_by_agent_id` is stamped
 * by the one writer (lib/transactions/stage-progression.ts, the sold-listing
 * grant) and was read by nothing. It is an AGENTS-class id — the column FKs
 * agents(id), per scripts/agent-fk-columns.ts (AGENT_FK_COLUMNS.contact_portal_modules)
 * and scripts/schema-fk-map.ts — so it is resolved agents → users through
 * `agents.user_id`; it would match nothing against users.id (the two spaces are
 * disjoint, CLAUDE.md §3). Four states, never collapsed and never "the system":
 *   resolved        — the agent's name, found inside the row's own brokerage
 *   unresolved      — an id is stamped but no agent of THIS brokerage carries it
 *   not_recorded    — the column is NULL
 *   lookup_refused  — the name read itself was refused (supabase-js RESOLVES a
 *                     refusal; a swallowed one would read as "unresolved", which
 *                     asserts a fact nobody checked)
 */
interface PortalModuleAttribution {
  moduleKey: string
  isEnabled: boolean
  enabledAt: string | null
  enabledByAgentId: string | null
  enabledByName: string | null
  enabledByState: "resolved" | "unresolved" | "not_recorded" | "lookup_refused"
}

/**
 * KERNEL CONTRACT: Determines which portal modules are enabled for a contact.
 *
 * Input: PortalModulesInput { contactId, view, isPropertyOwner? }
 * Output: PortalModulesOutput { modules, journey, messages, ... } plus
 *         `moduleAttribution` — one entry per stored override, naming the agent
 *         who set it (see PortalModuleAttribution above). The contract type in
 *         portal-contracts.ts is widened here by intersection rather than edited.
 *
 * Reads from contact_portal_modules table if available.
 * Returns all modules enabled as graceful fallback if table not accessible.
 */
export async function determinePortalModules(
  supabase: SupabaseClient,
  input: PortalModulesInput
): Promise<PortalModulesOutput & { moduleAttribution: PortalModuleAttribution[] }> {
  try {
    const { contactId, view, isPropertyOwner } = input

    // Fetch module overrides from database. enabled_by_agent_id / enabled_at /
    // brokerage_id are read so the attribution below can be resolved and
    // TENANT-ANCHORED on the row's own brokerage, never on a caller field.
    const { data: modules, error } = await supabase
      .from("contact_portal_modules")
      .select("module_key, is_enabled, enabled_by_agent_id, enabled_at, brokerage_id")
      .eq("contact_id", contactId)
    if (error) {
      // Read, not swallowed: the reason below carries DEFAULT_FALLBACK, and the
      // log carries WHY so a refused read is distinguishable from "no overrides".
      console.warn("[Portal] contact_portal_modules read refused — rendering defaults:", error.message)
    }

    // Build default module map based on view type
    const defaultModules: Record<string, boolean> = {
      journey: true,
      messages: true,
      documents: true,
      buyer_smart_search: view === 'buyer',
      seller_listing_actions: view === 'seller',
      // A SELLER HAS OFFERS. Gating these two to buyer/lifetime stripped both
      // items straight out of the seller nav — and the seller nav is the one
      // place a seller would go to read the offers on their own house. Both
      // routes exist on disk, and nothing could turn them back on: the only
      // writer to contact_portal_modules stamps a module_key ("sold_listing")
      // that buildPortalNav never consults. The ERROR fallback below has always
      // had these as `true`, so the two maps disagreed about the same product
      // question and only the failure path got it right.
      offers: true,
      showings: view === 'buyer' || view === 'lifetime',
      properties: view === 'buyer',
      calendar: true,
      // All three navs list "Learn", and /portal/[contactId]/learn is a real
      // route for all three. Buyer-only here would hide an item every view
      // currently shows — because the old label-derived filter looked up
      // `learn`, a key that does not exist, and so never hid anything. Keeping
      // this true preserves what clients see today while making the toggle mean
      // something for the first time.
      education: true,
    }

    type ModuleRow = {
      module_key: string
      is_enabled: boolean
      enabled_by_agent_id: string | null
      enabled_at: string | null
      brokerage_id: string | null
    }
    const moduleRows = (!error && modules ? modules : []) as ModuleRow[]

    // Merge database overrides if available
    for (const m of moduleRows) {
      defaultModules[m.module_key] = m.is_enabled
    }

    // Resolve the enabling agents in ONE batched read, anchored on the rows'
    // own brokerage_id (every override for one contact belongs to one tenant;
    // the first stamped tenant is the anchor). agents → users via agents.user_id.
    const agentIds = Array.from(new Set(moduleRows.map((m) => m.enabled_by_agent_id).filter((id): id is string => !!id)))
    const anchorBrokerageId = moduleRows.find((m) => m.brokerage_id)?.brokerage_id ?? null
    const agentNameById = new Map<string, string>()
    let attributionLookupRefused = false
    if (agentIds.length > 0 && anchorBrokerageId) {
      const { data: agentRows, error: agentErr } = await supabase
        .from("agents")
        .select("id, users(first_name, last_name, email)")
        .in("id", agentIds)
        .eq("brokerage_id", anchorBrokerageId)
      if (agentErr) {
        attributionLookupRefused = true
        console.warn("[Portal] module attribution lookup refused:", agentErr.message)
      }
      // agents.user_id is the ONE FK from agents to users, so the embed is a
      // single row at runtime; the generated types spell it as an array, hence
      // the normalisation (same shape the portal pages read).
      type EmbeddedUser = { first_name: string | null; last_name: string | null; email: string | null }
      for (const a of (agentRows ?? []) as unknown as Array<{ id: string; users: EmbeddedUser | EmbeddedUser[] | null }>) {
        const u = Array.isArray(a.users) ? (a.users[0] ?? null) : a.users
        const label = u ? ([u.first_name, u.last_name].filter(Boolean).join(" ") || u.email || "") : ""
        if (label) agentNameById.set(a.id, label)
      }
    } else if (agentIds.length > 0 && !anchorBrokerageId) {
      // An id with no tenant to anchor on cannot be resolved honestly — a
      // cross-tenant name read is exactly the shape §4 forbids.
      attributionLookupRefused = true
      console.warn("[Portal] module attribution skipped — override rows carry no brokerage_id to anchor on")
    }

    const moduleAttribution: PortalModuleAttribution[] = moduleRows.map((m) => {
      const name = m.enabled_by_agent_id ? agentNameById.get(m.enabled_by_agent_id) ?? null : null
      const enabledByState: PortalModuleAttribution["enabledByState"] =
        !m.enabled_by_agent_id ? "not_recorded"
        : name ? "resolved"
        : attributionLookupRefused ? "lookup_refused"
        : "unresolved"
      return {
        moduleKey: m.module_key,
        isEnabled: m.is_enabled,
        enabledAt: m.enabled_at ?? null,
        enabledByAgentId: m.enabled_by_agent_id ?? null,
        enabledByName: name,
        enabledByState,
      }
    })

    return {
      moduleAttribution,
      modules: defaultModules,
      journey: defaultModules.journey,
      messages: defaultModules.messages,
      documents: defaultModules.documents,
      buyer_smart_search: defaultModules.buyer_smart_search,
      seller_listing_actions: defaultModules.seller_listing_actions,
      offers: defaultModules.offers,
      showings: defaultModules.showings,
      properties: defaultModules.properties,
      calendar: defaultModules.calendar,
      education: defaultModules.education,
      reason: error ? 'DEFAULT_FALLBACK' : 'DATABASE_OVERRIDE',
    }
  } catch (error) {
    console.warn("[Portal] Error fetching portal modules:", error)
    return {
      // Nothing was read, so nothing is attributed — an empty list, not a
      // fabricated "enabled by" for the defaults below.
      moduleAttribution: [],
      modules: {
        journey: true,
        messages: true,
        documents: true,
        buyer_smart_search: input.view === 'buyer',
        seller_listing_actions: input.view === 'seller',
        offers: true,
        showings: true,
        properties: input.view === 'buyer',
        calendar: true,
        education: true,
      },
      journey: true,
      messages: true,
      documents: true,
      buyer_smart_search: input.view === 'buyer',
      seller_listing_actions: input.view === 'seller',
      offers: true,
      showings: true,
      properties: input.view === 'buyer',
      calendar: true,
      education: input.view === 'buyer',
      reason: 'ERROR_FALLBACK',
    }
  }
}

/**
 * Logs portal access to portal_access_logs table.
 * Emits PORTAL_ACCESSED kernel event.
 * Fails silently if table not accessible.
 */
export async function logPortalAccess(
  supabase: SupabaseClient,
  contactId: string,
  moduleKey: string,
  action: string,
  agentId?: string
): Promise<void> {
  try {
    // THE CONTACT IS THE LOG LINE'S TENANT. portal_access_logs.contact_id FKs
    // contacts, and the sibling writer (app/actions/workflows.ts grantPortalAccess)
    // already stamps the brokerage on this same table. Unstamped, the row is
    // invisible to the compliance audit trail, which reads portal_access_logs
    // through the caller's tenant-scoped client
    // (app/api/admin/audit-events/route.ts) — portal access is the one event class
    // that exists to be auditable, so a row no brokerage can see is not a log.
    // The `error` is destructured because a refused read resolves in supabase-js:
    // without it, "permission denied" would read as "this contact has no
    // brokerage" and we would write the unanchored row anyway.
    const { data: contactRow, error: contactError } = await supabase
      .from("contacts")
      .select("brokerage_id")
      .eq("id", contactId)
      .maybeSingle()

    if (contactError) {
      console.warn("[Portal] Unable to resolve contact tenant for access log:", contactError.message)
      return
    }
    const brokerageId = contactRow?.brokerage_id ?? null
    if (!brokerageId) {
      console.warn(`[Portal] Contact ${contactId} has no brokerage — skipping the access log rather than writing an untenanted audit row`)
      return
    }

    // Insert access log
    const { error: logError } = await supabase
      .from("portal_access_logs")
      .insert({
        contact_id: contactId,
        brokerage_id: brokerageId,
        module_key: moduleKey,
        action,
        agent_id: agentId,
        accessed_at: new Date().toISOString(),
      })
    if (logError) {
      console.warn("[Portal] Unable to write portal access log:", logError.message)
    }

    // Emit kernel event. brokerageId was the empty string here — a value that
    // matches no tenant — for want of a resolved contact; it now carries the real
    // one resolved above.
    await processKernelEvent({
      event: KernelEvent.PORTAL_ACCESSED,
      entityType: "contact",
      entityId: contactId,
      brokerageId,
    })
  } catch (error) {
    // Fail silently — portal_access_logs table may not exist yet
    console.warn("[Portal] Unable to log portal access:", error)
  }
}

/**
 * Builds the navigation items for a portal view.
 * Respects module enable/disable settings.
 */
export function buildPortalNav(
  view: PortalView,
  modules: Record<string, boolean>,
  contactId: string
): NavItem[] {
  const isEnabled = (key: string) => modules[key] !== false

  const basePath = `/portal/${contactId}`

  // EACH ITEM NAMES ITS OWN MODULE KEY. The filter used to derive the key from
  // the LABEL — item.label.toLowerCase().replace(/ /g, '_') — which silently
  // works only where the label happens to equal the key. It did not for four
  // items: "My Journey" → my_journey (key is `journey`), "Smart Search" →
  // smart_search (`buyer_smart_search`), "My Listing" → my_listing
  // (`seller_listing_actions`), "Learn" → learn (`education`). Those four
  // toggles could be set to false in contact_portal_modules and the nav item
  // would still render, because nothing was looking under that name. An item
  // with no moduleKey is unconditional — Home, Help and My Team are not gated.
  type GatedNavItem = NavItem & { moduleKey?: string }

  const render = (items: GatedNavItem[]): NavItem[] =>
    items
      .filter((item) => !item.moduleKey || isEnabled(item.moduleKey))
      .map(({ moduleKey: _moduleKey, ...item }) => item)

  if (view === 'buyer') {
    return render([
      { label: "Home", href: basePath, icon: "home" },
      { label: "My Journey", href: `${basePath}/journey`, icon: "route", moduleKey: "journey" },
      { label: "Messages", href: `${basePath}/messages`, icon: "message-square", moduleKey: "messages" },
      { label: "Calendar", href: `${basePath}/calendar`, icon: "calendar", moduleKey: "calendar" },
      { label: "Documents", href: `${basePath}/documents`, icon: "file-text", moduleKey: "documents" },
      { label: "Properties", href: `${basePath}/properties`, icon: "building", moduleKey: "properties" },
      { label: "Smart Search", href: `${basePath}/search`, icon: "search", moduleKey: "buyer_smart_search" },
      { label: "Showings", href: `${basePath}/showings`, icon: "eye", moduleKey: "showings" },
      { label: "Offers", href: `${basePath}/offers`, icon: "dollar-sign", moduleKey: "offers" },
      { label: "Learn", href: `${basePath}/learn`, icon: "graduation-cap", moduleKey: "education" },
      // ── ORPHAN-ROUTE SWEEP (lane G) ─────────────────────────────────────────
      // /portal/[contactId]/assistant existed with NOTHING linking to it, so
      // `handleBuyerVoiceAssistant` (app/actions/buyer-execution.ts) — hardened
      // in an earlier wave and then left with no caller at all — has never been
      // reachable by the audience it was written for. This is the entry.
      { label: "Assistant", href: `${basePath}/assistant`, icon: "message-circle" },
      { label: "My Team", href: `${basePath}/team`, icon: "users" },
      { label: "Vendors", href: `${basePath}/vendors`, icon: "briefcase" },
      // /portal/[contactId]/connections — the contact's OWN calendar / social /
      // financial-provider links (getConnectionCenter, scope "contact"). Also an
      // orphan route. NO moduleKey, deliberately: the module vocabulary is the
      // fixed set in determinePortalModules' `defaultModules`
      // (lib/kernel/portal.ts:316), and inventing a key that map does not carry
      // is the two-spellings defect, not a toggle. It joins Home / My Team /
      // Vendors / Help as unconditional.
      { label: "Connections", href: `${basePath}/connections`, icon: "plug" },
      { label: "Help", href: `${basePath}/help`, icon: "help-circle" },
    ])
  }

  if (view === 'seller') {
    return render([
      { label: "Home", href: basePath, icon: "home" },
      { label: "My Journey", href: `${basePath}/journey`, icon: "route", moduleKey: "journey" },
      { label: "Messages", href: `${basePath}/messages`, icon: "message-square", moduleKey: "messages" },
      { label: "Calendar", href: `${basePath}/calendar`, icon: "calendar", moduleKey: "calendar" },
      { label: "Documents", href: `${basePath}/documents`, icon: "file-text", moduleKey: "documents" },
      { label: "My Listing", href: `${basePath}/listing`, icon: "home", moduleKey: "seller_listing_actions" },
      { label: "Offers", href: `${basePath}/offers`, icon: "dollar-sign", moduleKey: "offers" },
      { label: "Insights", href: `${basePath}/insights`, icon: "bar-chart" },
      { label: "Learn", href: `${basePath}/learn`, icon: "graduation-cap", moduleKey: "education" },
      // ── ORPHAN-ROUTE SWEEP (lane G) ─────────────────────────────────────────
      // /portal/[contactId]/social is the SELLER's share-my-listing hub
      // (PortalSocialHub — "available for sellers with an active listing", and
      // the page itself refuses a contact with no listing). It was reachable
      // from nothing, so the seller-amplification loop had no front door. Seller
      // nav only: it is meaningless in the buyer and lifetime views.
      { label: "Share My Listing", href: `${basePath}/social`, icon: "share-2", moduleKey: "seller_listing_actions" },
      { label: "My Team", href: `${basePath}/team`, icon: "users" },
      { label: "Vendors", href: `${basePath}/vendors`, icon: "briefcase" },
      // See the buyer nav above for why this carries no moduleKey.
      { label: "Connections", href: `${basePath}/connections`, icon: "plug" },
      { label: "Help", href: `${basePath}/help`, icon: "help-circle" },
    ])
  }

  // Lifetime view
  return render([
    { label: "Home", href: basePath, icon: "home" },
    { label: "My History", href: `${basePath}/history`, icon: "clock" },
    { label: "Market Updates", href: `${basePath}/market-updates`, icon: "trending-up" },
    { label: "Resources", href: `${basePath}/resources`, icon: "book-open" },
    { label: "Referrals", href: `${basePath}/referrals`, icon: "share-2" },
    { label: "Documents", href: `${basePath}/documents`, icon: "file-text", moduleKey: "documents" },
    { label: "Learn", href: `${basePath}/learn`, icon: "graduation-cap", moduleKey: "education" },
    // See the buyer nav above (orphan-route sweep, lane G) for why this carries
    // no moduleKey. A past client's calendar/social/provider links are theirs in
    // every view, so it is in all three.
    { label: "Connections", href: `${basePath}/connections`, icon: "plug" },
    { label: "Help", href: `${basePath}/help`, icon: "help-circle" },
  ])
}

// ─── PORTAL MILESTONE ─────────────────────────────────────────────────────────

export interface PortalMilestone {
  eventType: string
  description: string
  date: string
  metadata: Record<string, any>
}

// Event types that are system-internal and must never surface to the portal
const EXCLUDED_EVENT_PREFIXES = [
  "lifecycle.noop",
  "system.",
  "internal.",
  "cron.",
  "audit.",
  "compliance.",
]

// Produce a human-readable summary from an event_type string and metadata
function describeEvent(eventType: string, metadata: Record<string, any>): string {
  const type = eventType.toLowerCase()

  // buyer journey
  if (type === "buyer.inquiry")        return "Buyer inquiry submitted"
  if (type === "buyer.pre_approved")   return "Pre-approval obtained"
  if (type === "buyer.touring")        return "Property tours started"
  if (type === "buyer.offer_made")     return `Offer submitted${metadata?.address ? ` on ${metadata.address}` : ""}`
  if (type === "buyer.under_contract") return `Under contract${metadata?.address ? ` — ${metadata.address}` : ""}`
  if (type === "buyer.inspection")     return "Home inspection completed"
  if (type === "buyer.appraisal")      return "Appraisal ordered"
  if (type === "buyer.clear_to_close") return "Clear to close received"
  if (type === "buyer.closed")         return `Purchase closed${metadata?.address ? ` — ${metadata.address}` : ""}`

  // seller journey
  if (type === "seller.inquiry")       return "Seller inquiry submitted"
  if (type === "seller.listed")        return `Property listed${metadata?.address ? ` — ${metadata.address}` : ""}`
  if (type === "seller.offer_received") return "Offer received"
  if (type === "seller.under_contract") return "Property under contract"
  if (type === "seller.inspection")    return "Inspection completed by buyer"
  if (type === "seller.appraisal")     return "Property appraisal completed"
  if (type === "seller.clear_to_close") return "Clear to close received"
  if (type === "seller.closed")        return `Sale closed${metadata?.address ? ` — ${metadata.address}` : ""}`

  // transaction events
  if (type === "transaction.created")       return "Transaction opened"
  if (type === "transaction.docs_sent")     return "Documents sent for signature"
  if (type === "transaction.docs_signed")   return "Documents signed"
  if (type === "transaction.title_ordered") return "Title ordered"
  if (type === "transaction.title_clear")   return "Title cleared"
  if (type === "transaction.closing_scheduled") return `Closing scheduled${metadata?.closing_date ? ` for ${metadata.closing_date}` : ""}`
  if (type === "transaction.closed")        return "Transaction closed"

  // lifecycle. prefix strip
  const label = eventType
    .replace(/^lifecycle\./, "")
    .replace(/\./g, " ")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())

  return label
}

// ─── FUNCTION 1: getPortalMilestones ─────────────────────────────────────────

/**
 * Returns the milestone timeline for a contact's portal view.
 * Queries lifecycle_events filtered to buyer.*, seller.*, and transaction.*
 * event types only. System/internal events are excluded.
 * Results are sorted newest-first.
 */
export async function getPortalMilestones(params: {
  contactId: string
}): Promise<PortalMilestone[]> {
  const supabase = await createClient()

  const { data: events, error } = await supabase
    .from("lifecycle_events")
    .select("event_type, metadata, created_at")
    .eq("entity_id", params.contactId)
    .or(
      [
        "event_type.like.buyer.%",
        "event_type.like.seller.%",
        "event_type.like.transaction.%",
      ].join(","),
    )
    .order("created_at", { ascending: false })

  if (error || !events) return []

  const milestones: PortalMilestone[] = []

  for (const evt of events) {
    // Skip system/internal events
    const isExcluded = EXCLUDED_EVENT_PREFIXES.some((prefix) =>
      evt.event_type.startsWith(prefix),
    )
    if (isExcluded) continue

    const metadata = (evt.metadata ?? {}) as Record<string, any>

    milestones.push({
      eventType: evt.event_type,
      description: describeEvent(evt.event_type, metadata),
      date: evt.created_at,
      metadata,
    })
  }

  return milestones
}

// ─── FUNCTION 1b: PORTAL JOURNEY MILESTONES (transaction_milestones) ───────────
//
// THE KERNEL IS THE DECISION-MAKER for which transaction milestones a CLIENT sees on
// their journey portal. Two concerns are deliberately SEPARATED:
//
//   • VISIBILITY is the agent-controlled `is_client_visible` flag (seeded from the
//     curated CLIENT_VISIBLE_MILESTONES default, then editable by the agent via the
//     drag-and-drop portal-curation UI / milestone_overrides). The flag — not the
//     milestone_type — decides what the client sees, so the agent's explicit choice
//     to show or hide a step is always respected.
//   • IDENTITY is the canonical `milestone_type` (resolveMilestoneIdentity). It drives
//     education, reporting, and labels across thousands of tiers — NOT visibility.
//     Reporting/supporting on free-text names would be a maintenance nightmare, so
//     identity is canonical; but a canonical identity must never silently override an
//     agent who turned a milestone off (or on).
//
// Overrides are keyed on the canonical identity (stable across tier name variants),
// falling back to milestone_name when no identity resolves.

export interface PortalJourneyMilestone {
  id: string
  transaction_id: string
  milestone_name: string
  milestone_type: string | null
  target_date: string | null
  completed_date: string | null
  status: string
  notes: string | null
  is_client_visible: boolean | null
}

// The minimal row shape the kernel visibility rule reads. Loose (optional
// milestone_type / is_client_visible) so any milestone-row type a caller already
// holds — the portal home pages' fetched rows, the journey reader's rows — satisfies
// it without a projection.
export interface MilestoneVisibilityInput {
  milestone_name: string
  milestone_type?: string | null
  is_client_visible?: boolean | null
}

/**
 * isClientVisibleMilestone — the PURE kernel rule for one milestone row.
 *
 *  1. An explicit agent override (contact_portal_preferences.milestone_overrides)
 *     wins. Overrides are keyed by the canonical identity when one resolves, else by
 *     milestone_name. override === false hides; override === true force-shows.
 *  2. Otherwise the agent-controlled is_client_visible flag decides (default true).
 *
 * milestone_type informs IDENTITY (override keys), never visibility on its own.
 */
export function isClientVisibleMilestone(
  m: MilestoneVisibilityInput,
  overrides: Record<string, boolean> = {},
): boolean {
  // (1) explicit agent override — keyed by canonical identity, name as fallback
  const identity = resolveMilestoneIdentity(m)
  const overrideKey =
    identity != null && overrides[identity] !== undefined ? identity : m.milestone_name
  if (overrides[overrideKey] === false) return false
  if (overrides[overrideKey] === true) return true

  // (2) agent-controlled visibility flag (seeded from the curated default)
  return m.is_client_visible !== false
}

/**
 * selectClientMilestones — PURE. Filters a milestone list to the client-visible
 * set using the kernel rule above. Generic so it returns the caller's own row type
 * (it is a filter, not a projection) — portal home pages keep their fetched shape.
 * Unit-tested by the portal simulator.
 */
export function selectClientMilestones<T extends MilestoneVisibilityInput>(
  rows: T[],
  overrides: Record<string, boolean> = {},
): T[] {
  return rows.filter((m) => isClientVisibleMilestone(m, overrides))
}

/**
 * getPortalJourneyMilestones — the single entry point the journey portal calls.
 * Resolves the contact's active transaction (when not supplied), reads ALL of its
 * milestones (the kernel — not the query — decides visibility), applies the agent's
 * per-contact overrides, and returns the client-visible timeline ordered by date.
 */
export async function getPortalJourneyMilestones(
  supabase: SupabaseClient,
  params: { contactId: string; transactionId?: string },
): Promise<PortalJourneyMilestone[]> {
  let transactionId = params.transactionId

  if (!transactionId) {
    const { data: txs } = await supabase
      .from("transactions")
      .select("id")
      .or(`buyer_contact_id.eq.${params.contactId},seller_contact_id.eq.${params.contactId}`)
      .not("status", "in", "(cancelled)")
      .order("created_at", { ascending: false })
      .limit(1)
    transactionId = txs?.[0]?.id
  }

  if (!transactionId) return []

  const [milestonesResult, prefsResult] = await Promise.all([
    supabase
      .from("transaction_milestones")
      .select(
        "id, transaction_id, milestone_name, milestone_type, target_date, completed_date:completed_at, status, notes, is_client_visible",
      )
      .eq("transaction_id", transactionId)
      .order("target_date", { ascending: true, nullsFirst: false }),
    supabase
      .from("contact_portal_preferences")
      .select("milestone_overrides")
      .eq("contact_id", params.contactId)
      .maybeSingle(),
  ])

  if (!milestonesResult.data) return []

  const overrides =
    (prefsResult.data?.milestone_overrides as Record<string, boolean>) ?? {}

  return selectClientMilestones(milestonesResult.data as PortalJourneyMilestone[], overrides)
}

// TOMBSTONE (orphan doctrine §1.2, wave 55): getLifetimeTrack, its private
// resolveJourneyPhase and buildLessonsForSegment helpers, and the
// LifetimeTrackSegment interface deleted — MOUNTED, not discarded (owner
// ruling, wave 55: "just because the capability is not mounted correctly
// doesn't mean you just delete it, you create it to complete another way").
//
// getLifetimeTrack had ZERO callers anywhere in the tree — only re-exported,
// unused, through lib/kernel/index.ts — but it was NOT dead weight: it held
// the ONLY post-journey (lifetime) lesson content that existed anywhere.
// getEducationPlan (lib/kernel/education.ts, the pipeline the REAL "Learn"
// page — app/portal/[contactId]/learn/page.tsx via getLessonFeed,
// app/actions/portal-education.ts — actually calls) had no "post" branch at
// all: journeyPhase's third value existed on the type
// (lib/kernel/types.ts JourneyPhase) and portal-education.ts's
// LIFETIME_CATEGORIES/LIFETIME_CATEGORY_ORDER were already built to receive
// it, but resolveEducationContext (lib/portal/resolve-education-context.ts)
// never computed "post" — a closed/lifetime contact had no active-transaction
// milestone, so it always resolved to "pre" and every lifetime client's Learn
// page showed PRE-JOURNEY content ("Are You Ready to Buy?") forever, no
// matter how long they had owned the home.
//
// resolveJourneyPhase's correct logic (lifecycle_events buyer.closed /
// seller.closed → "post") is now expressed the cheaper way: determinePortalView
// (lib/kernel/portal.ts, already called by every portal page including this
// one) already resolves "lifetime" for exactly this contact — no second
// lifecycle_events scan needed. resolveEducationContext computes
// `journeyPhase: portalView === "lifetime" ? "post" : ...` (its own header
// comment carries the detail) and getLessonFeed reads it instead of
// re-deriving "active"/"pre" on its own, which is exactly how "post" was
// dropped in the first place.
//
// buildLessonsForSegment's five hardcoded post-journey titles per journey
// type are promoted VERBATIM into BUYER_POST_LESSONS / SELLER_POST_LESSONS
// (lib/kernel/education.ts, beside BUYER_ACTIVE_LESSONS), so nothing in the
// content itself was lost — it now flows through the SAME catalog, tags,
// persona-supplement and delivery-format pipeline every other phase uses,
// with REAL per-contact completion tracking (learning_assignments) instead
// of a stub `{ title, format }` shape nothing ever rendered. The persona
// branches (first_time_buyer / military / foreclosure / divorce / probate)
// applied only to pre-journey in the original and were not part of the
// post-journey block being promoted, so nothing there needed carrying.
//
// SURVIVORS: lib/kernel/education.ts BUYER_POST_LESSONS / SELLER_POST_LESSONS
// + the getEducationPlan "post" branch; lib/portal/resolve-education-context.ts
// EducationContext.journeyPhase / .contactType; app/actions/portal-education.ts
// getLessonFeed.
