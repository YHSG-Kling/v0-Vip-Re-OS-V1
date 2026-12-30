"use server"
/**
 * app/actions/listings-kernel.ts
 * Thin "use server" wrappers over lib/kernel/listings.ts.
 *
 * Pattern:
 *   1. Auth — get session user
 *   2. Resolve context — brokerage_id, agent_id (agents.id FK, not users.id)
 *   3. Validate caller scope (same brokerage)
 *   4. Delegate to kernel command
 *   5. revalidatePath on mutation
 *
 * NEVER implement business logic here. All logic lives in lib/kernel/listings.ts.
 */

import { revalidatePath } from "next/cache"
import type { MlsVerification } from "@/lib/listings/mls-verification"
import { createClient } from "@/lib/supabase/server"
import { LISTING_STATUSES, isListingStatus, LISTING_PUBLIC_COLUMNS } from "@/lib/constants"
import { isManuallySettableListingStatus } from "@/lib/listings/listing-status-sync"
import { decideStatusOverride, statusOverrideDetail, type StatusEvidence } from "@/lib/kernel/status-override"
import {
  createListingRecord,
  createOrAttachSellerContact,
  saveListingDraft,
  validateListingLaunchReadiness,
  launchListing,
  prefillListingFormFromRecord,
  type ListingUpdate,
} from "@/lib/kernel/listings"
import { isValidUUID } from "@/lib/validations"
import { getCatalogEntry } from "@/lib/integrations/providers/catalog"
import type { EsignPacketState } from "@/lib/esign/packet-states"
import { recordEsignPacketHop } from "@/lib/esign/packet-state-writer"

// ─── Auth context helper ──────────────────────────────────────────────────────

async function resolveCallerContext() {
  const supabase = await createClient()

  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError) return { error: `Not authenticated: ${authError.message}` as const }
  if (!user) return { error: "Not authenticated" as const }

  // Resolve brokerage_id and the real agents.id (FK, not users.id)
  const [userRow, agentRow] = await Promise.all([
    supabase
      .from("users")
      .select("brokerage_id, user_type, team_id")
      .eq("id", user.id)
      .maybeSingle(),
    supabase
      .from("agents")
      .select("id, brokerage_id")
      .eq("user_id", user.id)
      .maybeSingle(),
  ])

  // A REFUSED IDENTITY READ IS NOT AN ABSENT IDENTITY. Both of these resolve on
  // failure, so an RLS refusal or a dropped connection used to arrive here as
  // "no brokerage found for this user" — which reads as a provisioning problem
  // and sends the agent to fix an account that is fine. Name the real failure.
  if (userRow.error && agentRow.error) {
    return { error: `Could not resolve your identity: ${userRow.error.message}` as const }
  }

  const brokerageId = agentRow.data?.brokerage_id ?? userRow.data?.brokerage_id
  if (!brokerageId) {
    if (userRow.error) return { error: `Could not read your profile: ${userRow.error.message}` as const }
    if (agentRow.error) return { error: `Could not read your agent record: ${agentRow.error.message}` as const }
    return { error: "No brokerage found for this user" as const }
  }

  return {
    userId:      user.id,
    agentId:     agentRow.data?.id ?? null,   // agents.id (NOT users.id); null for broker/admin without an agent profile
    brokerageId,
    /**
     * teams.id — the TEAM rung of the connection ownership cascade
     * (agent → team → brokerage → platform) that
     * `IDXBrokerClient.forBrokerage` walks. Selected here rather than in a
     * second read because this resolver was already reading `users`; without it
     * the IDX feed below skipped the rung entirely and a team that connected
     * its own IDX Broker account lost to the brokerage's (wave 17).
     *
     * A third id space — not agents.id, not users.id. Never substituted.
     */
    teamId:      (userRow.data?.team_id ?? null) as string | null,
    userType:    userRow.data?.user_type ?? "agent",
  }
}

// ─── Action: resolveListingIdByMls ───────────────────────────────────────────

/**
 * Resolve an MLS number typed by an agent to one of THIS brokerage's listing ids.
 *
 * The offer wizard collects an MLS number and used to drop that string straight
 * into `offers.listing_id`, which is a uuid FK — so any agent who actually filled
 * the field in got a failed insert, and any agent who left it blank got an offer
 * with no listing attached. This is the missing translation step.
 *
 * Returns `{ listingId: null }` when nothing matches: an offer on a property this
 * brokerage does not list is completely normal, and it must not block the offer.
 */
export async function resolveListingIdByMlsAction(mlsNumber: string): Promise<{
  success: boolean
  listingId: string | null
  error?: string
}> {
  const ctx = await resolveCallerContext()
  if ("error" in ctx) return { success: false, listingId: null, error: ctx.error }

  const trimmed = mlsNumber?.trim()
  if (!trimmed) return { success: true, listingId: null }

  const supabase = await createClient()
  const { data, error } = await supabase
    .from("listings")
    .select("id")
    .eq("brokerage_id", ctx.brokerageId)
    .eq("mls_number", trimmed)
    .maybeSingle()

  if (error) return { success: false, listingId: null, error: error.message }
  return { success: true, listingId: data?.id ?? null }
}

// ─── Action: createListingWithSellerContact ───────────────────────────────────

/**
 * Called from ListingCreateSheet and from the New Listing wizard (FormWizard,
 * mode="listing").
 *
 * Creates a seller contact (or attaches existing) then creates the listing record.
 * The listing lands as a DRAFT — see createListingRecord for the rule. It becomes
 * a real listing only when the signed agreement clears the compliance check.
 */
export async function createListingWithSellerContact(params: {
  sellerFirstName: string
  sellerLastName: string
  sellerEmail?: string
  sellerPhone?: string
  address: string
  city: string
  state: string
  zip: string
  listPrice?: number
  bedrooms?: number
  bathrooms?: number
  sqft?: number
  propertyType?: string
  /** The PLANNED MLS live date (yyyy-mm-dd) — a plan typed at intake, never verified (wave 143, lane 143A). Optional. */
  plannedMlsLiveDate?: string
  /** Form IDs selected during the listing initiation flow */
  selectedFormIds?: string[]
  /** Field values keyed by form name then field name */
  formFieldValues?: Record<string, Record<string, string>>
}) {
  const ctx = await resolveCallerContext()
  if ("error" in ctx) return { success: false, error: ctx.error }

  // Step 1: Find or create seller contact
  const sellerResult = await createOrAttachSellerContact({
    brokerageId: ctx.brokerageId,
    agentId:     ctx.agentId,
    firstName:   params.sellerFirstName,
    lastName:    params.sellerLastName,
    email:       params.sellerEmail,
    phone:       params.sellerPhone,
  })
  if (!sellerResult.success) return { success: false, error: sellerResult.error }

  // Step 2: Create listing record
  const listingResult = await createListingRecord({
    agentId:          ctx.agentId,
    sellerContactId:  sellerResult.contactId,
    brokerageId:      ctx.brokerageId,
    address:          params.address,
    city:             params.city,
    state:            params.state,
    zip:              params.zip,
    listPrice:        params.listPrice,
    bedrooms:         params.bedrooms,
    bathrooms:        params.bathrooms,
    sqft:             params.sqft,
    propertyType:     params.propertyType,
    plannedMlsLiveDate: params.plannedMlsLiveDate,
    actorUserId:      ctx.userId,
  })
  if (!listingResult.success) return { success: false, error: listingResult.error }

  const newListingId = (listingResult.listing as any).id as string

  // Step 3: Persist form field data collected during the initiation flow (non-fatal)
  if (params.selectedFormIds?.length && params.formFieldValues) {
    try {
      const { saveFormDraft } = await import("@/lib/kernel/forms")
      for (const formId of params.selectedFormIds) {
        const fields = params.formFieldValues[formId]
        if (fields && Object.keys(fields).length > 0) {
          await saveFormDraft({
            brokerage_id: ctx.brokerageId,
            agent_id:     ctx.agentId,
            form_name:    formId,
            context_type: "listing",
            context_id:   newListingId,
            field_values: fields,
          }).catch((err: unknown) => {
            console.error("[createListingWithSellerContact] Form draft save failed (non-fatal):", err)
          })
        }
      }
    } catch (err) {
      console.error("[createListingWithSellerContact] Form draft import failed (non-fatal):", err)
    }
  }

  // ── Step 4: the SELLER-SIDE DEAL and its provider container ────────────────
  //
  // MERGED IN from app/actions/ai-listing-intake.ts `createListing`, which was
  // the ONLY listing-creation path in the product that did either of these — and
  // which nothing called, because its only caller was the equally-uncalled
  // `runCompleteListingIntake` orchestrator. Both are now deleted; this is the
  // named survivor (see the tombstones there).
  //
  // WHAT THE PRODUCT WAS MISSING WHILE THAT CODE SAT UNREACHABLE: every listing
  // created through the real doors — ListingCreateSheet and the FormWizard
  // listing flow, which are the only doors — produced a `listings` row and
  // NOTHING ELSE. No `transactions` row, so the seller side of the deal did not
  // exist for the transaction pipeline, the coordinator surfaces or commission;
  // and no transaction-provider container, so `listings.dotloop_loop_id` was
  // never populated for a dotloop brokerage and documents had nowhere to land.
  //
  // NON-FATAL, same posture the merged code had: a listing that exists without
  // its deal row is recoverable; a listing-creation flow that fails at the last
  // step because a downstream insert was refused is not. Both failures are
  // LOGGED rather than swallowed silently.
  const supabase = await createClient()

  let transaction: unknown = null

  // ── THE TRANSACTION-CREATION GATE, ON THE LISTING-INTAKE SHELL ────────────
  //
  // Owner's rule: "when the transaction is created it is only created after the
  // compliance is good, all documents are present with full signatures and
  // initials."
  //
  // This step opened a real `transactions` row at LISTING INTAKE — the moment a
  // seller's details are typed in, before any listing agreement is signed and
  // before compliance has looked at anything. The listing itself is only a
  // DRAFT at this point (listing_draft_gate: createListingRecord opens 'draft'
  // and the signed-agreement chain promotes it), so a real deal row beside a
  // draft listing is the same defect one level down.
  //
  // The gate is run rather than the insert simply being deleted, because the
  // gate is the thing that decides — and it says exactly why: no offer, so no
  // compliance. The seller-side deal is created when the deal becomes one, on
  // the offer→transaction path, which runs this same gate.
  //
  // NON-FATAL, matching the posture this step already had: a listing that exists
  // without a deal row is recoverable, and a refusal is LOGGED with its reason
  // rather than swallowed.
  const { assertTransactionCreationAllowed } = await import("@/lib/transactions/transaction-creation-gate")
  const intakeGate = await assertTransactionCreationAllowed(supabase as any, {
    brokerageId: ctx.brokerageId,               // SESSION tenant (resolveCallerContext)
    offerId:     null,
    listingId:   newListingId,
    contactIds:  [sellerResult.contactId ?? null],
    agentUserId: ctx.userId ?? null,
    dealType:    "seller",
    stateCode:   params.state ?? null,
    door:        "listing intake seller-side deal",
  })
  let transactionGateRefusal: string | null = null
  if (!intakeGate.allowed) {
    transactionGateRefusal = intakeGate.reason
    console.error(
      "[createListingWithSellerContact] seller deal NOT created — compliance gate refused:",
      intakeGate.reason,
    )
  } else {
    const { data: txRow, error: txError } = await supabase
      .from("transactions")
      .insert({
        agent_id:          ctx.agentId,
        brokerage_id:      ctx.brokerageId,
        // contact_id is the primary in-house client; on a seller-side deal that is
        // the seller. seller_contact_id is the same person in its role slot.
        contact_id:        sellerResult.contactId,
        seller_contact_id: sellerResult.contactId,
        listing_id:        newListingId,
        // Live schema: the column is deal_type (buyer|seller|dual) and status is a
        // fixed CHECK set. The pre-merge spelling in the deleted copy had once been
        // transaction_type/"pre_listing", neither of which the constraint admits —
        // corrected there before the merge and carried across corrected.
        deal_type:         "seller",
        status:            "qualifying",
        deal_name:         params.address, // NOT NULL on transactions
        property_address:  params.address,
      })
      .select()
      .maybeSingle()
    if (txError) {
      console.error("[createListingWithSellerContact] seller transaction insert failed (non-fatal):", txError.message)
    } else {
      transaction = txRow
    }
  }

  // The provider container at intake is PROVIDER-SPECIFIC. Do NOT assume
  // dotloop: only open a loop when the brokerage's resolved provider is dotloop.
  // Other providers create their container later, at send-for-signature time.
  let dotloop: unknown = null
  try {
    const { resolveTransactionProvider } = await import("@/lib/integrations/transaction-providers/resolve-transaction-provider")
    const resolvedProvider = await resolveTransactionProvider({
      agentUserId: ctx.userId,
      brokerageId: ctx.brokerageId,
    })
    if (resolvedProvider?.provider === "dotloop") {
      const { createOrPullDotloop } = await import("@/app/actions/ai-listing-intake")
      const loop = await createOrPullDotloop({
        agentId:         ctx.agentId,
        listingId:       newListingId,
        propertyAddress: params.address,
        sellerId:        sellerResult.contactId ?? "",
        transactionType: "listing",
      })
      dotloop = loop
      if (loop.success && loop.loopId) {
        const { error: loopWriteError } = await supabase
          .from("listings")
          .update({ dotloop_loop_id: loop.loopId })
          .eq("id", newListingId)
        if (loopWriteError) {
          console.error("[createListingWithSellerContact] dotloop_loop_id write-back refused:", loopWriteError.message)
        }
      }
    }
  } catch (err) {
    console.error("[createListingWithSellerContact] provider container step failed (non-fatal):", err)
  }

  // THE PROPERTY PAGE, BY CONSTRUCTION (wave 81D): app/listing/[slug] serves
  // the listing only through listings.slug, and nothing wrote that column on a
  // real listing. ensureListingSlug is idempotent + tenant-predicated + counted;
  // a refusal is logged with the listing, never a reason to fail the intake.
  try {
    const { ensureListingSlug } = await import("@/lib/listings/listing-slug")
    const { createServiceClient } = await import("@/lib/supabase/service")
    const slugOut = await ensureListingSlug(createServiceClient(), { listingId: newListingId, brokerageId: ctx.brokerageId })
    if (!slugOut.ok) console.error("[createListingWithSellerContact] listing page slug NOT provisioned:", slugOut.reason, { listingId: newListingId })
  } catch (err) {
    console.error("[createListingWithSellerContact] listing page slug step threw:", (err as Error)?.message, { listingId: newListingId })
  }

  revalidatePath("/dashboard/listings")
  revalidatePath("/dashboard/transactions")

  return {
    success:  true,
    listing:  listingResult.listing,
    listingId: newListingId,
    /** Non-null when the listing exists but its planned MLS live date was refused (wave 143, lane 143A). */
    plannedDateWarning: listingResult.warning ?? null,
    sellerCreated: sellerResult.created,
    transaction,
    // Non-null when the seller-side deal row was deliberately NOT created because
    // the transaction-creation gate refused. The caller must be able to tell that
    // apart from "the insert failed" and from "a deal exists".
    transactionGateRefusal,
    dotloop,
  }
}

// ─── Action: saveListingDraftAction ──────────────────────────────────────────

/**
 * The trust boundary for editable listing fields.
 *
 * `updates` arrives from a browser. The kernel's saveListingDraft DENY-lists five
 * columns (status, lifecycle_stage, agent_id, brokerage_id, seller_contact_id) —
 * which means every other column on `listings` is writable by anything that can
 * call this action, including mls_number, sold_price, slug and listing_date. A
 * deny-list on a 60-column table is a list of the things someone remembered.
 *
 * This is the allow-list. It is the property/marketing surface an agent edits by
 * hand; lifecycle, tenancy, MLS identity and money-of-record stay with the actions
 * that own them (launchListingAction owns mls_number; updateListingStatus owns
 * status; the stage engine owns lifecycle_stage).
 */
const EDITABLE_LISTING_FIELDS = [
  "address", "city", "state", "zip",
  "list_price", "bedrooms", "bathrooms", "sqft", "property_type",
  "year_built", "lot_size", "lot_size_unit", "hoa_dues", "has_pool", "has_septic", "has_solar",
  "public_remarks", "showing_instructions",
  "expiration_date", "commission_rate", "seller_walkaway_price",
] as const

/** m954's CHECK list (wave 149, lane 149J) — the unit of `lot_size` as the agent RECORDS it; never inferred. */
const LOT_SIZE_UNITS = ["square_feet", "acres"] as const

/**
 * The editable shape, verified column-by-column against information_schema.columns.
 *
 * The kernel's `ListingUpdate` (lib/kernel/listings.ts:57) is NARROWER than the real
 * editable surface and, separately, WIDER where it should not be: it omits
 * public_remarks — the marketing copy the Fair Housing gate reads and nine surfaces
 * render — while admitting mls_number, mls_link, listing_date and marketing_tier_id,
 * which belong to launchListingAction and the tier assigner, not to a hand edit.
 * This type is the honest set; the allow-list above enforces it at runtime.
 */
type ListingDraftUpdate = {
  address?: string
  city?: string
  state?: string
  zip?: string
  list_price?: number | null
  bedrooms?: number | null
  bathrooms?: number | null
  sqft?: number | null
  property_type?: string | null
  year_built?: number | null
  lot_size?: number | null
  /** m954 — 'square_feet' | 'acres' (null = not recorded). Accepted only with the value it describes. */
  lot_size_unit?: (typeof LOT_SIZE_UNITS)[number] | null
  hoa_dues?: number | null
  has_pool?: boolean | null
  has_septic?: boolean | null
  has_solar?: boolean | null
  public_remarks?: string | null
  showing_instructions?: string | null
  expiration_date?: string | null
  commission_rate?: number | null
  seller_walkaway_price?: number | null
}

export async function saveListingDraftAction(params: {
  listingId: string
  updates: ListingDraftUpdate
}) {
  const ctx = await resolveCallerContext()
  if ("error" in ctx) return { success: false, error: ctx.error }

  const incoming = (params.updates ?? {}) as Record<string, unknown>
  const allowed: Record<string, unknown> = {}
  const rejected: string[] = []
  for (const key of Object.keys(incoming)) {
    if ((EDITABLE_LISTING_FIELDS as readonly string[]).includes(key)) {
      allowed[key] = incoming[key]
    } else {
      rejected.push(key)
    }
  }

  // THE LOT-SIZE UNIT (wave 149, lane 149J — wave-148 §2 lane E; m954). A unit is a fact ABOUT a value, so it is
  // accepted only beside the lot_size it describes (or a cleared value with a cleared unit), and only in m954's list —
  // refused in words otherwise (fail closed: never written as a value no reader understands, never silently dropped).
  if (allowed.lot_size_unit !== undefined) {
    const unit = allowed.lot_size_unit
    if (unit !== null && !(LOT_SIZE_UNITS as readonly unknown[]).includes(unit)) {
      return { success: false, error: `"${String(unit)}" is not a lot-size unit (square feet or acres).` }
    }
    if (allowed.lot_size === undefined) {
      return { success: false, error: "A lot-size unit is recorded together with the lot size it describes." }
    }
    if (unit !== null && (allowed.lot_size === null || allowed.lot_size === "")) {
      return { success: false, error: "A lot-size unit needs a lot size." }
    }
  }

  if (Object.keys(allowed).length === 0) {
    return {
      success: false,
      error: rejected.length
        ? `None of these fields can be edited here: ${rejected.join(", ")}`
        : "No updates provided",
    }
  }

  // TENANT ANCHOR. The kernel's update is `.eq("id", listingId)` with no brokerage
  // filter — it relies entirely on RLS. Confirm the row is ours FIRST, with the
  // error destructured, so a cross-tenant id gets a clear refusal instead of an
  // RLS no-op that reports success with zero rows touched.
  const supabase = await createClient()
  const { data: owned, error: ownedError } = await supabase
    .from("listings")
    .select("id, status")
    .eq("id", params.listingId)
    .eq("brokerage_id", ctx.brokerageId)
    .maybeSingle()

  if (ownedError) return { success: false, error: `Could not verify the listing: ${ownedError.message}` }
  if (!owned)     return { success: false, error: "Listing not found in your brokerage" }
  // WAVE 153 (lane 153B, owner ruling 4): past draft, a listing's commission rate is a governed term — it changes only through
  // lib/commission/commission-term-change.ts (attachment check, evidence, approval, close freeze), never by a silent field edit.
  if (allowed.commission_rate !== undefined && (owned as { status?: string | null }).status !== "draft") {
    return { success: false, error: "A listing's commission changes through its commission terms once the listing is past draft — open Commission terms on the listing (with the reason, the executed amendment where the listing agreement sets it, and the broker's decision where your brokerage requires one)." }
  }

  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const recorded = await ledgerSessionAction({ brokerageId: ctx.brokerageId, action: "listing.draft.save", actor: { type: "user", userId: ctx.userId }, subject: { type: "listing", id: params.listingId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { fields: Object.keys(allowed) } }, () => saveListingDraft({
    listingId:    params.listingId,
    updates:      allowed as Partial<ListingUpdate>,
    actorUserId:  ctx.userId,
  }))
  const result = "listing" in recorded ? recorded : { success: false as const, error: recorded.error ?? "The listing was not saved" }

  if (result.success) {
    revalidatePath(`/dashboard/listings/${params.listingId}`)
    revalidatePath(`/dashboard/listings/${params.listingId}/lifecycle`)
  }

  return rejected.length ? { ...result, ignoredFields: rejected } : result
}

// ─── Action: validateLaunchReadinessAction ────────────────────────────────────

export async function validateLaunchReadinessAction(listingId: string) {
  const ctx = await resolveCallerContext()
  if ("error" in ctx) return { success: false, error: ctx.error }
  return validateListingLaunchReadiness({ listingId })
}

// ─── Action: verifyMlsSyndicationAction ──────────────────────────────────────

/**
 * OWNER RULING: "the admin needs to add the actual listing that is in house
 * manually to the mls or state mls but verification that it is actually live on
 * the mls can be checked in rentcast or the tenants(subscriber) idxbroker."
 *
 * So this does NOT fetch a number for the agent to paste. The agent already has
 * the number — they typed it into the MLS themselves. This asks the opposite
 * question, which nothing in the OS ever asked before:
 *
 *   The OS says this listing is live on the MLS. Is it?
 *
 * The feeds the brokerage already pays for are the only outside parties that can
 * answer. See lib/listings/mls-verification.ts for the four honest verdicts and
 * why "no feed connected" must never render as "not on the MLS".
 */
export async function verifyMlsSyndicationAction(listingId: string): Promise<{
  success: boolean
  verification?: MlsVerification
  /** Set when the verdict was `confirmed` and the ACTUAL MLS live date was recorded on the listing (wave 143, lane 143A). */
  recorded?: { actual: string; basis: string; source: string; noop: boolean } | null
  error?: string
}> {
  const ctx = await resolveCallerContext()
  if ("error" in ctx) return { success: false, error: ctx.error }
  if (!isValidUUID(listingId)) return { success: false, error: "Invalid listing ID" }

  // TOMBSTONE (wave 143, lane 143A): the feed consult (RentCast + IDX), the street matcher (normalizeStreet) and the last-check
  // stamp that lived inline here moved onto ONE survivor so the cron sweep and this action cannot disagree —
  // lib/listings/mls-live-verification.ts: consultMlsFeeds :75, normalizeStreet :43, verifyAndRecordMlsLive :133.
  // GATE FIRST (the session decided the tenant above), THEN the service client: the verified-date write and its
  // evidence row are system writes the agent's RLS role does not hold. Every statement inside is pinned to
  // ctx.brokerageId; the listing is re-read inside the tenant before anything is consulted or written.
  const { createServiceClient } = await import("@/lib/supabase/service")
  const { verifyAndRecordMlsLive } = await import("@/lib/listings/mls-live-verification")
  const out = await verifyAndRecordMlsLive(
    createServiceClient() as any,
    { brokerageId: ctx.brokerageId, userId: ctx.userId, teamId: ctx.teamId, actorUserId: ctx.userId },
    listingId,
  )
  if (!out.ok) return { success: false, error: out.error }

  if (out.recorded?.ok && !out.recorded.noop) {
    revalidatePath(`/dashboard/listings/${listingId}`)
    revalidatePath(`/dashboard/listings/${listingId}/lifecycle`)
  }
  return {
    success: true,
    verification: out.verification,
    recorded: out.recorded?.ok ? { actual: out.recorded.actual, basis: out.recorded.basis, source: out.recorded.source, noop: out.recorded.noop } : null,
  }
}

// ─── Action: launchListingAction ─────────────────────────────────────────────

export async function launchListingAction(params: {
  listingId: string
  mlsNumber: string
  mlsLink?: string
}) {
  const ctx = await resolveCallerContext()
  if ("error" in ctx) return { success: false, error: ctx.error }

  const result = await launchListing({
    listingId:   params.listingId,
    mlsNumber:   params.mlsNumber,
    mlsLink:     params.mlsLink,
    actorUserId: ctx.userId,
    // THE SESSION'S brokerage (CLAUDE.md §4 — never a request body's). The
    // listing-activation compliance gate inside launchListing anchors on it and
    // refuses when the listing belongs to another tenant.
    brokerageId: ctx.brokerageId,
  })

  if (result.success) {
    revalidatePath(`/dashboard/listings/${params.listingId}`)
    revalidatePath(`/dashboard/listings/${params.listingId}/lifecycle`)
    revalidatePath("/dashboard/listings")

    // Auto-generate QR code for listing inquiry — non-fatal
    try {
      const { createServiceClient } = await import("@/lib/supabase/service")
      const svc = createServiceClient()
      // SERVICE ROLE BYPASSES RLS — every read below carries an explicit
      // brokerage filter, and every one destructures `error`. Without the filter
      // this block would happily read (and, for qr_codes, write against) a
      // listing belonging to another brokerage if it were ever handed a foreign id.
      const { data: listing, error: listingReadError } = await svc
        .from("listings")
        .select("id, address, brokerage_id, agent_id")
        .eq("id", params.listingId)
        .eq("brokerage_id", ctx.brokerageId)
        .maybeSingle()

      if (listingReadError) {
        console.error("[launchListing] post-launch enrichment skipped — listing read failed:", listingReadError.message)
      }

      if (listing) {
        // THE PROPERTY PAGE (wave 81D): a launched listing must have its public
        // /listing/[slug] page — idempotent (an existing slug is kept so every
        // printed QR still resolves), tenant-predicated, counted.
        try {
          const { ensureListingSlug } = await import("@/lib/listings/listing-slug")
          const slugOut = await ensureListingSlug(svc, { listingId: params.listingId, brokerageId: ctx.brokerageId })
          if (!slugOut.ok) console.error("[launchListing] listing page slug NOT provisioned:", slugOut.reason, { listingId: params.listingId })
        } catch (err) {
          console.error("[launchListing] listing page slug step threw:", (err as Error)?.message, { listingId: params.listingId })
        }

        // THE PACKET THE WHOLE MODULE IS NAMED FOR. app/actions/ai-listing-packet.ts
        // opens with "GENERATES COMPREHENSIVE PROPERTY PACKETS FOR DISPLAY AFTER
        // LISTING GOES LIVE ON MLS" and ends with autoGeneratePacketOnLive — which
        // nothing called, so the packet only ever existed if an agent found the
        // panel on the lifecycle page and asked for it by hand. This is the "goes
        // live" moment: launchListing has just stamped the MLS number and taken the
        // listing to ACTIVE, which is also what generateListingPacket's own
        // MLS-live gate requires.
        //
        // Guarded by an existing-job check so a re-launch does not re-spend six
        // GPT-4o generations, and DISPATCHED rather than awaited (same pattern as
        // the promo-video / lifecycle-mail reactors below) because the agent must
        // not wait on document generation to learn their listing went live.
        try {
          const { data: existingPacket, error: packetReadError } = await svc
            .from("listing_packet_jobs")
            .select("id")
            .eq("listing_id", params.listingId)
            .eq("brokerage_id", ctx.brokerageId)
            .eq("job_type", "full_packet")
            .limit(1)
            .maybeSingle()
          // A FAILED existence check is not "no packet exists". Treating it as
          // absent would re-spend six GPT-4o generations on every re-launch.
          if (packetReadError) {
            console.error("[launchListing] packet existence check failed — not generating:", packetReadError.message)
          } else if (!existingPacket) {
            const { autoGeneratePacketOnLive } = await import("@/app/actions/ai-listing-packet")
            void autoGeneratePacketOnLive(params.listingId, ctx.userId).then((r) => {
              if (!r?.success) {
                console.error("[launchListing] listing packet NOT generated:", r?.error)
              }
            })
          }
        } catch (err) {
          console.error("[launchListing] listing packet dispatch failed:", err)
        }

        // CONSENSUS MEMORY — launching a listing is a STRATEGIC play: raise a pre-launch huddle to the
        // Shopping Agent for a read on live buyer appetite at this price (listing_launch → shopping_agent).
        // The outcome resolves it later — a deal closing on this listing proves the read right, the listing
        // expiring proves it wrong (consult-outcome-resolver) — so the pre-launch pricing read builds a
        // track record over time. Best-effort; never blocks the launch.
        try {
          const { requestSecondOpinion } = await import("@/lib/kernel/second-opinion-runner")
          await requestSecondOpinion({
            brokerageId: (listing as any).brokerage_id, fromManager: "listing_concierge",
            playType: "listing_launch", entityType: "listing", entityId: params.listingId,
            context: "pre-launch read on buyer appetite at this price",
          }, svc)
        } catch {
          // Non-fatal — the huddle is an enhancement, the launch proceeds.
        }

        // MERGED-THEN-DELETED: this used to be its own `qr_codes` insert deduping on
        // (listing_id, brokerage_id, purpose). lib/orchestrator/internal.ts:handleListingLive
        // minted for the SAME listing deduping on (brokerage_id, target_url) — two different
        // keys, so neither path could ever see the other's row and a listing that both launched
        // and fired listing.live ended up with TWO tracked codes splitting its scans. Both now
        // call the one minter with the SAME key: `listing:<listingId>`.
        //
        // What this path contributed and kept: the "a failed lookup must not read as no-code-yet"
        // rule (now enforced inside mintTrackedQr for every caller) and the purpose 'listing' fact
        // (the CHECK has no 'listing_inquiry' for a launch). What it gave up: the address-bearing
        // label text — `qr_codes` has one text column and it now holds the key. The address is not
        // lost, it is READ from listing_id, which every row minted here carries.
        const baseUrl = process.env.NEXT_PUBLIC_APP_URL
        if (!baseUrl) {
          // Base URL not configured — skip QR generation but continue action
        } else {
          const { mintTrackedQr, listingQrLabel } = await import("@/lib/marketing/tracked-qr")
          const minted = await mintTrackedQr({
            brokerageId:     listing.brokerage_id,
            agentId:         listing.agent_id,
            label:           listingQrLabel(params.listingId),
            destinationType: "listing_detail",
            targetUrl:       `${baseUrl}/listings/${listing.id}`,
            listingId:       params.listingId,
            purpose:         "listing",
            origin:          baseUrl,
          }, svc)
          if (!minted) {
            console.error("[launchListing] QR code was NOT created — the mint was refused.")
          }
        } // end else (baseUrl exists)
      }
    } catch (err) {
      // Non-fatal — QR generation is a best-effort enhancement. It is still
      // LOGGED: a silent catch here is how a launch reports success while every
      // post-launch enrichment quietly failed.
      console.error("[launchListing] post-launch enrichment threw:", err)
    }
  }

  return result
}

// updateListingStageAction was REMOVED as the orphaned half of a TWO-WRITER
// hazard (merge-then-delete, orphan doctrine §1). Nothing in app/, components/
// or hooks/ ever called it — only scripts/listings-kernel-wiring-simulator.ts
// named the symbol. It wrote listings.lifecycle_stage down an independent path
// (lib/kernel/listings.ts:updateListingStage, also removed — see its tombstone)
// that kept no listing_stage_history and skipped the kernel-event fanout /
// seller-to-lifetime handoff on the UI's own write.
//
// SURVIVOR: app/actions/listing-lifecycle.ts:advanceListingStage → lib/
// application/listing-lifecycle.ts:advanceListingStageService — the ONLY path
// stage-pipeline.tsx (and the AI-chat tool) ever reach. This pass MERGED onto
// it everything the orphaned path had and it lacked: the LISTING_STAGE_CHANGED
// kernel-event emit (with from_stage/to_stage/notes metadata and the
// stage-specific COMING_SOON_SENT / LISTING_PUBLISHED / LISTING_UNDER_CONTRACT /
// LISTING_CANCELLED / LISTING_EXPIRED mapping), the seller-to-lifetime
// transition on CLOSED, and the back-on-market manager-signal handoff. Nothing
// the orphaned path did is missing on the survivor now. Do not reintroduce a
// second listings.lifecycle_stage writer.

// attachMediaAction was REMOVED as a duplicate (merge-then-delete, owner-sanctioned).
// SURVIVOR: app/actions/listing-media.ts:uploadListingMedia — wired from
// app/dashboard/listings/[id]/media/components/media-grid.tsx — which does the same
// job strictly more completely: usage_intent + the MLS branding rule (a legal
// requirement), the attribution flags, thumbnail/alt_text/tags/approval_required,
// checkBrandCompliance(), and the image.generated hero-photo fan-out. This wrapper
// (and lib/kernel/listings.ts:attachMediaToListing beneath it) wrote a bare
// listing_media row expressing only four of the eight admitted media types.
// Nothing it did is missing on the survivor. Do not reintroduce a second writer.

// ─── Action: generateListingDescriptionAction ────────────────────────────────
//
// THE AGENT'S AI LISTING-DESCRIPTION TOOL (lane 87B; owner wave 87: "listing
// description can be an ai tool for agents and can assist with a new listing
// marketing"). Session-gated door onto the ONE server-only writer
// (lib/listings/listing-description-tool.ts → lib/listings/listing-description-core.ts):
// the agent PICKS the style (lib/listings/listing-description-styles.ts), the copy
// is written compliance-first (Fair Housing IN the prompt, postcheckScript +
// guardContent on the MLS copy), warnings come back to the agent, and a hard
// Fair-Housing flag withholds the copy for a human. It returns the MLS description
// AND the marketing/social/email variants, and never writes public_remarks — the
// agent saves the edited text through saveListingDraftAction.
//
// TOMBSTONE (§1.1 + §6): this door used to call lib/kernel/listings.ts
// generateListingDescription — a SECOND description writer (a bare generateText on
// a hard-coded model, off the routing table and the AI cost ledger, no compliance
// block in the prompt, and a "family" style that is a familial-status framing).
// Everything it had that the core lacked — the tenant-pinned listing read — is in
// draftListingDescriptionForListing; the kernel writer is deleted (tombstone at
// lib/kernel/listings.ts section 9).

export async function generateListingDescriptionAction(params: {
  listingId: string
  style?: string
  highlights?: string[]
}) {
  const ctx = await resolveCallerContext()
  if ("error" in ctx) return { success: false as const, error: ctx.error }
  if (!isValidUUID(params.listingId)) return { success: false as const, error: "Invalid listing ID" }

  // TENANT = the SESSION's (ctx.brokerageId); the listing must be in it (the tool
  // re-reads it pinned to that tenant). IDENTITY CLASS: ctx.agentId is an agents.id
  // (null for a broker/admin with no agent profile — the tool then writes in the
  // listing agent's voice); ctx.userId is the users.id the cost ledger books.
  //
  // TENANT ANCHOR at the door (kept from the pre-87B action): a foreign id is
  // refused by name before any model spend, on the caller's own client.
  const supabase = await createClient()
  const { data: owned, error: ownedError } = await supabase
    .from("listings")
    .select("id")
    .eq("id", params.listingId)
    .eq("brokerage_id", ctx.brokerageId)
    .maybeSingle()
  if (ownedError) return { success: false as const, error: `Could not verify the listing: ${ownedError.message}` }
  if (!owned) return { success: false as const, error: "Listing not found in your brokerage" }

  const { createServiceClient } = await import("@/lib/supabase/service")
  const { draftListingDescriptionForListing } = await import("@/lib/listings/listing-description-tool")
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const drafted = await ledgerSessionAction({ brokerageId: ctx.brokerageId, action: "listing.description.draft", actor: { type: "user", userId: ctx.userId, agentId: ctx.agentId }, subject: { type: "listing", id: params.listingId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, () => draftListingDescriptionForListing(createServiceClient(), {
    brokerageId: ctx.brokerageId,
    listingId: params.listingId,
    style: params.style,
    actorUserId: ctx.userId,
    actorAgentId: ctx.agentId,
    highlights: Array.isArray(params.highlights) ? params.highlights.filter((h) => typeof h === "string").slice(0, 12) : undefined,
    source: "agent_tool",
  }))
  if (!("ok" in drafted)) return { success: false as const, error: drafted.error ?? "The description was not drafted" }
  const draft = drafted
  if (!draft.ok) return { success: false as const, error: draft.error }
  if (draft.heldForReview) {
    return { success: false as const, error: draft.heldReason ?? "Held for review.", heldForReview: true, warnings: draft.warnings }
  }
  return {
    success: true as const,
    // `description` stays the MLS copy — the field the composer already reads.
    description: draft.mlsDescription ?? "",
    marketingDescription: draft.marketingDescription,
    socialCaption: draft.socialCaption,
    emailTeaser: draft.emailTeaser,
    style: draft.style,
    warnings: draft.warnings,
    contentId: draft.contentId,
  }
}

/**
 * The newest AI description draft already on file for a listing — the one the
 * new-listing marketing kit (lib/kernel/launch-war-room.ts) drafted for the agent
 * to approve. The composer offers it to load into the editor; nothing is saved
 * to the listing until the agent saves.
 */
export async function getListingDescriptionDraftAction(listingId: string) {
  const ctx = await resolveCallerContext()
  if ("error" in ctx) return { success: false as const, error: ctx.error }
  if (!isValidUUID(listingId)) return { success: false as const, error: "Invalid listing ID" }
  const { createServiceClient } = await import("@/lib/supabase/service")
  const { latestListingDescriptionDraft } = await import("@/lib/listings/listing-description-tool")
  const r = await latestListingDescriptionDraft(createServiceClient(), { brokerageId: ctx.brokerageId, listingId })
  if (!r.ok) return { success: false as const, error: r.error }
  return { success: true as const, draft: r.draft }
}

// createTransactionFromOfferAction was REMOVED as a duplicate (merge-then-delete,
// owner-sanctioned). SURVIVOR: lib/transactions/offer-bridge.ts:createTransactionFromOffer
// — the documented "single source of truth for transaction creation", reached from
// three live paths: app/actions/seller-offers.ts (acceptOffer), buyer-offer/
// convert-to-transaction.ts and buyer-offer/submit-to-compliance.ts. The deleted
// shell (and lib/kernel/listings.ts:createTransactionShellFromAcceptedOffer beneath
// it) omitted the assertOfferReadyForTransaction gate, contract_date /
// compliance_passed_at, earnest_money, milestone seeding, the offers.transaction_id
// back-link and the cost breakdown — and stamped buyer_contact_id unconditionally,
// a defect the bridge already fixed. Nothing it did is missing on the survivor.
// Do not reintroduce a second transactions writer on the offer-accepted trigger.

// closeListingAction was REMOVED (merge-then-delete, orphan doctrine §1). It
// inherited updateListingStageAction's two-writer hazard (closeListingLifecycle
// was updateListingStage(CLOSED) — both removed, see the tombstone above) and,
// once investigated, carried no capability the UI actually lacked: CLOSED has
// always been an ordinary target on the stage pipeline (MILESTONE_STAGES in
// app/components/dashboard/listings/lifecycle/stage-pipeline.tsx), so a listing
// is closed today by advancing it to CLOSED through the same picker as every
// other stage — there was no missing "close this listing" control to build.
//
// SURVIVOR: advance a listing to CLOSED via
// lib/application/listing-lifecycle.ts:advanceListingStageService (named on the
// updateListingStageAction tombstone above), which now runs
// handleSellerToLifetimeTransition on that stage — the one thing this action
// existed for.


// ─── Action: prefillListingFormAction ────────────────────────────────────────

/**
 * WIRED: app/components/dashboard/listings/lifecycle/listing-forms-panel.tsx
 *
 * Note the DIVISION with forms-kernel's prefillFormAction, which is the writer-side
 * prefill and stays that way: prefillFormWithContext(context_type="listing") fills
 * the form FIELD MAP that saveFormDraft persists, and it resolves listing + seller
 * only. This one additionally resolves the agent's license number/state and the
 * brokerage's name/address/phone/license — the block a listing agreement needs and
 * which prefillFormWithContext does not carry. It is used READ-ONLY, to warn before
 * a defective form is sent. Two readers, one writer.
 */
export async function prefillListingFormAction(listingId: string) {
  const ctx = await resolveCallerContext()
  if ("error" in ctx) return { success: false, error: ctx.error }

  // TENANT ANCHOR. prefillListingFormFromRecord reads by id alone, so the brokerage
  // check belongs here — this payload contains a seller's name, email and phone.
  const supabase = await createClient()
  const { data: owned, error: ownedError } = await supabase
    .from("listings")
    .select("id")
    .eq("id", listingId)
    .eq("brokerage_id", ctx.brokerageId)
    .maybeSingle()

  if (ownedError) return { success: false, error: `Could not verify the listing: ${ownedError.message}` }
  if (!owned)     return { success: false, error: "Listing not found in your brokerage" }

  return prefillListingFormFromRecord({ listingId })
}

// loadListingWorkspaceAction was REMOVED — functionality already lives
// elsewhere (orphan doctrine §1). It was a READ (listing + media + tasks +
// timeline + currentStage), so it carried no second-writer hazard, only
// duplication: the one screen that needs that bundle —
// app/dashboard/listings/[id]/lifecycle/page.tsx — already loads every part of
// it server-side and more completely (listing: page.tsx:67-88 with the
// agent/team/broker auth scope this lacked; media: page.tsx:206
// app/actions/listing-media.ts:getListingMedia; tasks: page.tsx:110-115,
// filtered to auto_generated; timeline: page.tsx:102-107). No other surface —
// mobile workspace, embedded panel — exists yet to wire it to; searched app/
// and components/ for one and found none, so wiring it now would be a control
// with no caller, the same defect this pass is removing elsewhere.
//
// SURVIVOR (for the bundle): app/dashboard/listings/[id]/lifecycle/page.tsx.
//
// The underlying lib/kernel/listings.ts:loadListingWorkspace function is KEPT,
// not removed — scripts/lifecycle-lib-defects-simulator.ts (defect d2) asserts
// its fix by reading its source directly, so deleting it would break a
// registered proof. It simply has no "use server" wrapper calling it anymore;
// re-add a thin action here if a non-lifecycle-page surface is ever built.

// ─── Action: updateListingStatus (migrated from listings.ts) ─────────────────

export async function updateListingStatus(
  listingId: string,
  status: string,
  /** C23 (wave 148, lane 148I — owner ruling 13): the person's REASON, and PROOF where the value demands it (Sold). */
  change?: { reason?: string | null; evidence?: StatusEvidence | null },
) {
  const supabase = await createClient()
  try {
    // VOCABULARY GATE. `status` arrives as free text from a client picker, and
    // listings.status is CHECK-constrained — so an unadmitted value reached the
    // database and came back as a raw constraint error that names no valid
    // phases. The picker offered "under_contract" (a TRANSACTION status) for
    // exactly this reason: nothing here disagreed with it. Validated against the
    // one canonical list the picker now renders from, so the two cannot drift.
    if (!isListingStatus(status)) {
      return {
        success: false,
        error: `'${status}' is not a listing phase. Valid: ${LISTING_STATUSES.join(", ")}`,
      }
    }
    // C12 — THE GATED STATUSES ARE NOT A PICKER'S (wave 147, lane 147F; owner ruling 10 + the 2026-09-05 two-senses ruling).
    // This door could set `active` (live on the MLS) with nothing checked — no compliance gate, no MLS evidence — and
    // `coming_soon` / `listing_signed` without the agreement or its gate. Those three are reached ONLY through their gated
    // doors (lib/listings/listing-status-sync.ts GATED_LISTING_STATUSES): the agreement execution, the compliance-gate
    // pass, and the MLS-live event (the launch / activateMLS doors behind the activation gate, or the feed verification).
    if (!isManuallySettableListingStatus(status)) {
      return {
        success: false,
        error: status === "active"
          ? "A listing becomes Active only when it is live on the MLS — launch it from the listing (the compliance gate runs), or it moves on its own once the MLS feed verifies it live."
          : `'${status}' is set by the listing agreement and its compliance gate, not by hand.`,
      }
    }

    // Auth + ownership check — was previously open IDOR.
    // Every read destructures `error`: an authorisation gate that reads "clean"
    // because the query FAILED is the worst possible way to lose a gate. Here a
    // failed read must produce a refusal, not a fall-through.
    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) return { success: false, error: "Unauthorized" }

    const { data: callerRow, error: callerError } = await supabase
      .from("users")
      .select("brokerage_id")
      .eq("id", user.id)
      .maybeSingle()
    if (callerError) return { success: false, error: `Could not verify your account: ${callerError.message}` }
    if (!callerRow?.brokerage_id) return { success: false, error: "Unauthorized" }

    const { data: listingRow, error: listingRowError } = await supabase
      .from("listings")
      .select("brokerage_id, status, updated_at")
      .eq("id", listingId)
      .maybeSingle()
    if (listingRowError) return { success: false, error: `Could not verify the listing: ${listingRowError.message}` }
    if (!listingRow) return { success: false, error: "Listing not found" }
    if (listingRow.brokerage_id !== callerRow.brokerage_id) {
      return { success: false, error: "Forbidden" }
    }

    // C23 — A MANUAL STATUS PICK IS ALWAYS A CHOICE, WITH ITS REASON (and proof where the value needs it). The ONE decision
    // (lib/kernel/status-override.ts decideStatusOverride): no reason → refused; Sold without the settlement statement /
    // recorded deed / MLS sold record → refused; a gated value was already refused above and is refused again there.
    const decision = decideStatusOverride({
      entity: "listing", from: (listingRow.status as string | null) ?? null, to: status,
      reason: change?.reason ?? null, evidence: change?.evidence ?? null, actor: { userId: user.id },
    })
    if (!decision.ok) return { success: false, error: decision.message }

    // current_stage was renamed to lifecycle_stage (migration 1014) and the
    // CHECK requires the uppercase enum (CLOSED / LISTING_CANCELLED), so the
    // old { current_stage: "closed" | "cancelled" } update threw on both the
    // column and the value.
    // LAW 5 (wave 147, lane 147F — test:action-evidence-census): a status change is a consequential act on the record, so it
    // runs under the action ledger. The cycle is the ROW VERSION it read (updated_at): the same click twice replays; a later
    // change of the same listing is a new action. A refused claim changes nothing.
    const { withActionLedger } = await import("@/lib/kernel/action-ledger")
    type StatusWrite = { data: any; error: { message: string } | null; notRun?: string }
    const written = await withActionLedger<StatusWrite>(
      {
        brokerageId: callerRow.brokerage_id,
        action: "listing.status.set",
        actor: { type: "user", userId: user.id },
        subject: { type: "listing", id: listingId },
        reasonCode: "HUMAN_REQUESTED",
        reasonDetail: `status ${String(listingRow.status ?? "none")} → ${status} from the listings board: ${decision.reason}`.slice(0, 500),
        idempotencyKey: `listing_status:${listingId}:${String(listingRow.updated_at ?? "")}:${status}`,
        riskClass: "LOW_RISK_WRITE",
        systemSource: "listings-kernel",
        detail: { from: listingRow.status ?? null, to: status, ...statusOverrideDetail(decision, { userId: user.id }) },
      },
      async () => {
        const { data, error } = await supabase
          .from("listings")
          .update({
            status,
            lifecycle_stage:
              status === "sold" ? "CLOSED" : status === "withdrawn" ? "LISTING_CANCELLED" : undefined,
            updated_at: new Date().toISOString(),
          })
          .eq("id", listingId)
          // tenant anchor (scope burn-down)
          .eq("brokerage_id", callerRow.brokerage_id)
          .select(LISTING_PUBLIC_COLUMNS)
          .single()
        return { data, error: error ? { message: error.message } : null }
      },
      {
        settle: (r) => (r.error ? { status: "failed", outcome: "refused", error: r.error.message } : { status: "executed", outcome: `status:${status}` }),
        replay: (claim) => ({ data: null, error: null, notRun: claim.kind === "replay" ? "This status change was already recorded." : claim.kind === "refused" ? `The status change could not be recorded, so nothing was changed (${claim.error}).` : "This status change is already being recorded — refresh in a moment." }),
      },
    )
    if (written.notRun) return { success: false, error: written.notRun }
    const { data, error } = written

    if (error) throw error

    // A WITHDRAWN LISTING CANCELS ITS PENDING LISTING APPOINTMENT'S SELLER PROGRAMME (wave 157 round 2, lane 157M.1 — F6):
    // through the ONE handler, at the time of the withdrawal, with a logged receipt. Best-effort: the status change stands.
    if (status === "withdrawn") {
      try {
        const { createServiceClient } = await import("@/lib/supabase/service")
        const { handleListingWithdrawnForPresell } = await import("@/lib/workflow-orchestrator/chains/listing-appt-prep")
        const w = await handleListingWithdrawnForPresell(createServiceClient(), { brokerageId: callerRow.brokerage_id, listingId, reason: "the listing was withdrawn", actor: { type: "user", userId: user.id } })
        if (!w.ok) console.error(`[listings-kernel] listing ${listingId} withdrawn but its listing-appointment programme was NOT stopped: ${w.error}`)
      } catch (e) {
        console.error(`[listings-kernel] listing ${listingId} withdrawn — presell stop threw: ${(e as Error)?.message ?? e}`)
      }
    }

    revalidatePath("/dashboard/listings")
    revalidatePath(`/dashboard/listings/${listingId}`)
    revalidatePath(`/dashboard/listings/${listingId}/lifecycle`)
    return { success: true, listing: data }
  } catch (error) {
    console.error("updateListingStatus error:", error)
    return { success: false, error: "Failed to update listing status" }
  }
}

// ─── Action: sendListingAgreementForSignature (lane 88C) ─────────────────────
//
// THE LISTING LANE'S MISSING SEND. The FormWizard's listing mode created the draft
// listing and stopped — "Upload the signed agreement to the listing" — so the agent
// had to leave the platform, get the agreement signed elsewhere, and come back. The
// owner's flow is pull package → fill → send for e-sign → signed back → stored.
//
// This is the send: session tenant (never a body id), the same readiness gate the
// offer send runs, the packet's paths checked against the session's scope, then the
// ONE dispatch core (lib/esign/dispatch-packet.ts — Google eSignature by default,
// DocuSign embedded sender view, or a direct API send). The signed-back half is the
// EXISTING listing lane, not a new one:
//   · API providers — listings.external_provider_source / external_provider_transaction_id
//     (m614) are stamped, so every provider webhook's evaluateEnvelopeExecution
//     (lib/forms/esign-execution-loop.ts) resolves THIS listing from the envelope and the
//     esign-doc-sync sweep pulls the signed documents onto it;
//   · every provider — a `documents` row (listing_agreement, metadata.signature_request_id
//     = envelope) that finalizeVoiceCockpitPacket flips to 'signed';
//   · Google eSignature (no API, no webhook) — the Drive hand-off; the agent files the
//     executed PDF through the listing's existing upload door, which runs the classifier
//     and the listing compliance gate.
export async function sendListingAgreementForSignatureAction(params: {
  listingId: string
  signers: Array<{ name: string; email: string; role: string }>
  documents: Array<{ name: string; storagePath: string }>
  embeddedSend?: boolean
  returnUrl?: string
  /** Signature/initial/date placement (lane 89A) — the wizard's e-sign window assigns each saved
   *  form's fields to a party; provider-shaped by anchorsForProvider, placed by the provider. */
  tags?: import("@/lib/integrations/providers/transaction-provider.interface").SignatureTag[]
  /** THE PROVIDER-WINDOW PATH (lane 89A): the agreement was selected, filled and sent inside the
   *  transaction provider's own window; nothing is attached — the listing records that provider
   *  (and the envelope / file id the window reported). `documents` may be empty then. */
  providerWindow?: { provider: string; envelopeId?: string | null }
}): Promise<{
  success: boolean
  error?: string
  blockerType?: string
  dispatchStatus?: "sent" | "awaiting_agent_send"
  esignProvider?: string
  handoff?: { mode: "iframe" | "popup"; urls: Array<{ label: string; url: string }>; instructions: string } | null
  documentId?: string | null
  recordWarning?: string | null
}> {
  const ctx = await resolveCallerContext()
  if ("error" in ctx) return { success: false, error: ctx.error }
  if (!isValidUUID(params.listingId)) return { success: false, error: "Invalid listing id" }
  const signers = (params.signers ?? []).filter((s) => s?.email?.trim())
  if (!signers.some((s) => s.role === "seller")) {
    return { success: false, error: "Add the seller's email in the Signers step before sending the listing agreement.", blockerType: "missing_signer_email" }
  }

  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc = createServiceClient()

  const { data: listing, error: listingErr } = await svc
    .from("listings")
    .select("id, brokerage_id, agent_id, address, city, state, seller_contact_id, external_provider_source, external_provider_transaction_id")
    .eq("id", params.listingId)
    .maybeSingle()
  if (listingErr) return { success: false, error: `Could not read the listing: ${listingErr.message}` }
  if (!listing || listing.brokerage_id !== ctx.brokerageId) return { success: false, error: "Listing not found" }

  const { checkAgentTransactable } = await import("@/lib/compliance/agent-readiness-gate")
  const readiness = await checkAgentTransactable(svc, ctx.userId)
  if (!readiness.transactable) return { success: false, error: readiness.message ?? "Agent not clear to transact", blockerType: "agent_readiness" }

  // WAVE 159 resume (lane 159A1 — owner ruling OC-13, canary 24): the seller's agreement names the LOCATION brokerage that
  // supervises the listing agent (the agent's office), resolved BEFORE anything is sent; the agreement row records it (m1365
  // location_id + responsible_brokerage). Until the owner applies m1365 the columns are absent: a tenant with fewer than two
  // offices sends exactly as before, a multi-office tenant is refused before the envelope — the record could not say which office.
  let listingAgentId = (listing.agent_id as string | null) ?? null
  if (!listingAgentId) {
    const { data: me, error: meErr } = await svc.from("agents").select("id").eq("user_id", ctx.userId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    if (meErr) return { success: false, error: "Your agent record could not be read — nothing was sent.", blockerType: "responsible_office" }
    listingAgentId = (me as { id?: string } | null)?.id ?? null
  }
  const { resolveResponsibleOfficeBrokerage, responsibleBrokerageRecord, responsibleBrokerageColumnsAbsent } = await import("@/lib/brokerage/compliance-identity")
  const responsible = await resolveResponsibleOfficeBrokerage(svc, ctx.brokerageId, { agentId: listingAgentId })
  if (!responsible.ok) return { success: false, error: responsible.error, blockerType: "responsible_office" }
  const { error: officeProbeErr } = await svc.from("listing_agreements").select("location_id").eq("listing_id", listing.id as string).eq("brokerage_id", ctx.brokerageId).limit(1)
  const officeColumns = !responsibleBrokerageColumnsAbsent(officeProbeErr)
  if (!officeColumns && responsible.office.basis === "agent_office") {
    return { success: false, error: "This brokerage has more than one office, and the listing agreement record cannot yet name the office responsible for it — the owner's database update for agreement offices must be applied first. Nothing was sent.", blockerType: "responsible_office" }
  }
  const officeFields = officeColumns ? { location_id: responsible.office.locationId, responsible_brokerage: responsibleBrokerageRecord(responsible.office) } : {}

  const docs = (params.documents ?? []).filter((d) => d?.storagePath?.trim())
  const providerWindow = docs.length === 0 && params.providerWindow ? params.providerWindow : null
  if (docs.length === 0 && !providerWindow) return { success: false, error: "Select and fill the listing agreement before sending it for signature.", blockerType: "no_documents" }
  if (docs.length > 0) {
    // THE SEAT DOOR (wave 145, lane 145A Outside-lane 2): the forms actor is an ACTIVE STAFF SEAT resolved from the
    // session user (resolvePacketActor) — the agent context alone admits a contact / vendor seat to the scope check.
    const { resolvePacketActor } = await import("@/lib/forms/tenant-form-packets")
    const seat = await resolvePacketActor(svc as never, ctx.userId)
    if (!seat.ok) return { success: false, error: seat.error }
    if (seat.actor.brokerageId !== ctx.brokerageId) return { success: false, error: "Listing not found" }
    const { checkFormPathsInScope } = await import("@/lib/forms/form-path-scope")
    // the caller's SESSION client decides any filled/{offerId} path (the offers row policies — wave 159, lane SQ-FL)
    const authClient = await createClient()
    const scope = await checkFormPathsInScope(svc, docs.map((d) => d.storagePath), { brokerageId: seat.actor.brokerageId, teamId: seat.actor.teamId, userId: ctx.userId }, authClient)
    if (!scope.ok) return { success: false, error: scope.error ?? `These forms are not in your library: ${scope.refused.join(", ")}` }
  }

  const address = [listing.address, listing.city, listing.state].filter(Boolean).join(", ")
  const { dispatchEsignPacket, describeProviderWindowSend } = await import("@/lib/esign/dispatch-packet")
  // The provider-window path (lane 89A) records the send that happened inside the transaction
  // provider's own window; the tenant, readiness and seller gates above still ran.
  const dispatch = providerWindow
    ? describeProviderWindowSend({ provider: providerWindow.provider, envelopeId: providerWindow.envelopeId ?? null, propertyAddress: address || "Listing agreement" })
    : await dispatchEsignPacket(svc as any, {
    brokerageId:        ctx.brokerageId,
    userId:             ctx.userId,
    teamId:             ctx.teamId,
    transactionType:    "listing",
    propertyAddress:    address || "Listing agreement",
    contactId:          (listing.seller_contact_id as string | null) ?? null,
    listingId:          listing.id as string,
    existingEnvelopeId: listing.external_provider_source && !getCatalogEntry(listing.external_provider_source as string)?.portalSend
      ? ((listing.external_provider_transaction_id as string | null) ?? null) : null,
    signers,
    documents:          docs,
    tags:               params.tags,
    embeddedSend:       params.embeddedSend === true,
    returnUrl:          params.returnUrl,
    recordId:           listing.id as string,
  })
  if (!dispatch.ok) {
    return { success: false, error: dispatch.error ?? "The listing agreement could not be sent.", blockerType: dispatch.needsReconnect ? "esign_reconnect_required" : "esign_dispatch_failed" }
  }

  // The envelope is out (or staged in the agent's window). The records below are what
  // lets the signature come BACK to this listing — a failure is reported, never hidden,
  // and never turns the send into a failure (a retry would cut a second envelope).
  const warnings: string[] = []
  // who the listing's sellers are, as sent: a later seller counter has to carry every one of them (wave 160, pilot A)
  const sellerParties = signers.filter((s) => /^(seller|co_seller|spouse)$/.test(s.role)).map((s) => ({ name: s.name, role: s.role }))
  if (sellerParties.length) {
    const { data: kept, error: keptError } = await svc.from("listings").select("metadata").eq("id", listing.id as string).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    const { error: partiesError } = keptError ? { error: keptError } : await svc.from("listings").update({ metadata: { ...((kept as { metadata?: Record<string, unknown> } | null)?.metadata ?? {}), seller_parties: sellerParties } }).eq("id", listing.id as string).eq("brokerage_id", ctx.brokerageId)
    if (partiesError) warnings.push(`the sellers it was sent to were not recorded (${partiesError.message})`)
  }
  if (dispatch.kind === "api" && dispatch.envelopeId) {
    const { data: stamped, error: stampErr } = await svc
      .from("listings")
      .update({ external_provider_source: dispatch.providerName, external_provider_transaction_id: dispatch.envelopeId })
      .eq("id", listing.id as string)
      .eq("brokerage_id", ctx.brokerageId)
      .select("id")
    if (stampErr) warnings.push(`the envelope reference was not saved on the listing (${stampErr.message})`)
    else if ((stamped ?? []).length === 0) warnings.push("the envelope reference matched no listing row")
  }
  const { data: docRow, error: docErr } = await svc
    .from("documents")
    .insert({
      brokerage_id:  ctx.brokerageId,
      listing_id:    listing.id,
      contact_id:    listing.seller_contact_id ?? null,
      document_type: "listing_agreement",
      status:        "pending_signature",
      metadata: {
        signature_request_id: dispatch.envelopeId ?? null,
        esign_provider:       dispatch.providerName,
        esign_status:         dispatch.status,
        // Whose account carried it and whether the forms were filled in the provider's window (89A).
        credential_scope:     dispatch.credentialScope ?? null,
        is_default:           dispatch.isDefault ?? null,
        provider_window:      !!providerWindow,
        source_forms:         docs.map((d) => ({ name: d.name, path: d.storagePath })),
        sent_by_user_id:      ctx.userId,
      },
    })
    .select("id")
    .maybeSingle()
  if (docErr) warnings.push(`the listing-agreement record was not written (${docErr.message})`)

  // THE AGREEMENT ROW THE WEBHOOKS MATCH (wave 142, lane 142B — UNWIRED at HEAD): the provider webhooks'
  // ready-write stamps a listing agreement, moves the listing to LISTING_AGREEMENT_SIGNED and starts the
  // compliance loop ONLY through a `listing_agreements` row (provider_ref = the envelope, or listing_id —
  // lib/forms/esign-execution-loop.ts applyReadyWrites), and this send wrote none: the only insert in the
  // tree was the HUMAN markAgreementSigned. A wizard-sent agreement that came back signed therefore never
  // moved its listing. One open row per listing: a re-send re-points it to the new envelope. The packet
  // state is the owner's ladder (lib/esign/packet-states.ts): `sent` when the provider emailed the
  // signers, `pending` while it waits on the agent's window. Written AFTER the dispatch — a refusal is a
  // warning on the record, never a failed send (a retry would cut a second envelope).
  const agreementStatus: EsignPacketState = dispatch.status === "sent" ? "sent" : "pending"
  const { data: openAgreement, error: openAgreementErr } = await svc
    .from("listing_agreements")
    .select("id")
    .eq("brokerage_id", ctx.brokerageId)
    .eq("listing_id", listing.id as string)
    .is("fully_executed_at", null)
    // OPEN = not yet past the provider's all-signed on the ladder (wave 143, lane 143A). `fully_executed_at` alone no
    // longer says "closed": it lands after COMPLIANCE, so a packet the provider completed and compliance is reviewing
    // has no stamp yet and must not be re-pointed at a new envelope (the ladder would refuse the regression anyway).
    .or("esign_status.is.null,esign_status.not.in.(fully_signed,compliance_pending,correction_required,compliance_approved,fully_executed)")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle()
  if (openAgreementErr) {
    warnings.push(`the listing agreement row could not be read (${openAgreementErr.message}) — the signed copy will not move the listing automatically`)
  } else if (openAgreement?.id) {
    const { data: repointed, error: repointErr } = await svc
      .from("listing_agreements")
      .update({ provider_name: dispatch.providerName ?? null, provider_ref: dispatch.envelopeId ?? null, esign_status: agreementStatus, upload_mode: "provider_pull", updated_at: new Date().toISOString(), ...officeFields })
      .eq("id", openAgreement.id as string)
      .eq("brokerage_id", ctx.brokerageId)
      .select("id")
    if (repointErr) warnings.push(`the listing agreement row was not updated with the envelope (${repointErr.message})`)
    else if ((repointed ?? []).length === 0) warnings.push("the listing agreement row matched no row (wrong tenant?)")
  } else {
    const { error: agreementInsertErr } = await svc
      .from("listing_agreements")
      .insert({
        listing_id:                listing.id,
        brokerage_id:              ctx.brokerageId,
        seller_contact_id:         listing.seller_contact_id ?? null,
        agent_user_id:             ctx.userId,
        agreement_type:            "listing",
        upload_mode:               "provider_pull",
        provider_name:             dispatch.providerName ?? null,
        provider_ref:              dispatch.envelopeId ?? null,
        document_name:             docs[0]?.name ?? null,
        esign_status:              agreementStatus,
        commission_is_flat_fee:    false,
        has_commission_adjustment: false,
        compliance_passed:         false,
        ...officeFields,
      })
    if (agreementInsertErr) warnings.push(`the listing agreement row was not created (${agreementInsertErr.message}) — the signed copy will not move the listing automatically`)
  }
  // THE SENT / STAGED HOP (owner: "notifications at every hop (sent, …)"): evidence + the agent's deduped
  // bell for the agreement state just written; a refusal (no row landed above) is logged, never a failed send.
  {
    const hop = await recordEsignPacketHop(svc as any, {
      brokerageId: ctx.brokerageId, record: { table: "listing_agreements", listingId: listing.id as string },
      state: agreementStatus, source: "ui", actorUserId: ctx.userId, provider: dispatch.providerName ?? null, envelopeId: dispatch.envelopeId ?? null,
    })
    if (!hop.ok) console.error(`[listings-kernel] listing ${listing.id} agreement ${agreementStatus} hop not recorded: ${hop.reason}`)
  }

  // ASKED AT LISTING, never a hold here: a sale contract that cannot close is the harm (wave 160, pilot A)
  const { marriedSellerHold } = await import("@/lib/esign/dispatch-packet")
  const spouseAsk = await marriedSellerHold(svc as any, { brokerageId: ctx.brokerageId, transactionType: "listing", listingId: listing.id as string, signers } as never)
  revalidatePath(`/dashboard/listings/${listing.id}`)
  return {
    success: true,
    spouseAsk,
    dispatchStatus: dispatch.status,
    esignProvider:  dispatch.providerName,
    handoff:        dispatch.handoff ?? null,
    documentId:     (docRow?.id as string | undefined) ?? null,
    recordWarning:  warnings.length ? `Sent, but ${warnings.join("; ")} — the signed copy may need to be uploaded to the listing by hand.` : null,
  }
}

/**
 * THE SELLER'S ANSWER ON BACKUP OFFERS, recorded by the listing agent (or an admin whose reach covers them) on
 * `listings.metadata.backup_offers` — who and when. Default no. Invited publicly only per
 * lib/transactions/contingency-deadlines.ts invitesBackupOffers.
 */
export async function setListingBackupOffersAction(input: { listingId: string; accepting: boolean; showings?: boolean }): Promise<{ success: boolean; error?: string; accepting?: boolean }> {
  const ctx = await resolveCallerContext()
  if ("error" in ctx) return { success: false, error: ctx.error }
  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc = createServiceClient()
  const { data: listing, error } = await svc.from("listings").select("id, brokerage_id, agent_id, metadata").eq("id", input.listingId).maybeSingle()
  if (error) return { success: false, error: `Could not read the listing: ${error.message}` }
  if (!listing || listing.brokerage_id !== ctx.brokerageId) return { success: false, error: "Listing not found" }
  const { resolvePacketActor } = await import("@/lib/forms/tenant-form-packets")
  const seat = await resolvePacketActor(svc as never, ctx.userId)
  if (!seat.ok || seat.actor.brokerageId !== ctx.brokerageId) return { success: false, error: seat.ok ? "Listing not found" : seat.error }
  const { assertOverseesAgentWork } = await import("@/lib/auth/agent-work-oversight")
  const reach = await assertOverseesAgentWork(svc, { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: seat.actor.userType }, { agentId: (listing.agent_id as string | null) ?? null }, "listing", { act: "deal" })
  if (!reach.ok) return { success: false, error: reach.error }
  const accepting = input.accepting === true
  // Showings for backups (owner, 2026-12-29): a second, explicit choice. Never without the seller's yes; a new answer closes it.
  const showings = accepting && input.showings === true
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction<{ success: boolean; error?: string; accepting?: boolean }>(
    { brokerageId: ctx.brokerageId, action: "listing.backup_offers.set", actor: { type: "user", userId: ctx.userId }, reasonCode: "HUMAN_REQUESTED", subject: { type: "listing", id: input.listingId }, riskClass: "LEGAL", detail: { accepting, showings } },
    async () => {
      const { data: saved, error: saveError } = await svc.from("listings").update({ metadata: { ...((listing.metadata as Record<string, unknown> | null) ?? {}), backup_offers: { accepting, showings, set_by: ctx.userId, set_at: new Date().toISOString() } } }).eq("id", input.listingId).eq("brokerage_id", ctx.brokerageId).select("id")
      if (saveError || (saved ?? []).length === 0) return { success: false, error: `Not saved: ${saveError?.message ?? "the listing was not updated"}` }
      return { success: true, accepting }
    },
  )
}

/**
 * A FACT ABOUT THE SELLER'S MARRIAGE OR TITLE (wave 160, pilot A), recorded by the agent on `listings.metadata.spouse_joinder` with
 * who stated it and when: never the spouse's signature. It is the ONLY marital status the spouse rule reads, and it needs no
 * seller contact record. "Married" names the spouse, who then has to sign. Dower states accept no fact that removes dower.
 */
export async function attestSpouseJoinderAction(input: { listingId: string; fact: string; statedBy?: string; spouseName?: string; spouseEmail?: string }): Promise<{ success: boolean; error?: string }> {
  const ctx = await resolveCallerContext()
  if ("error" in ctx) return { success: false, error: ctx.error }
  const { SPOUSE_JOINDER_FACTS, SPOUSAL_JOINDER_STATES, spouseExempt } = await import("@/lib/compliance/signature-completeness")
  const fact = SPOUSE_JOINDER_FACTS[input.fact]
  if (!fact) return { success: false, error: "Choose the fact you are recording." }
  const spouseName = (input.spouseName ?? "").trim().slice(0, 120)
  const spouseEmail = (input.spouseEmail ?? "").trim().slice(0, 200)
  if (input.fact === "married" && (!spouseName || !/^\S+@\S+\.\S+$/.test(spouseEmail))) return { success: false, error: "Enter the spouse's name and email, so they can be sent the papers to sign." }
  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc = createServiceClient()
  const { data: listing, error } = await svc.from("listings").select("id, brokerage_id, agent_id, metadata, state, seller_contact_id").eq("id", input.listingId).maybeSingle()
  if (error) return { success: false, error: `Could not read the listing: ${error.message}` }
  if (!listing || listing.brokerage_id !== ctx.brokerageId) return { success: false, error: "Listing not found" }
  const { resolvePacketActor } = await import("@/lib/forms/tenant-form-packets")
  const seat = await resolvePacketActor(svc as never, ctx.userId)
  if (!seat.ok || seat.actor.brokerageId !== ctx.brokerageId) return { success: false, error: seat.ok ? "Listing not found" : seat.error }
  const { assertOverseesAgentWork } = await import("@/lib/auth/agent-work-oversight")
  const reach = await assertOverseesAgentWork(svc, { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: seat.actor.userType }, { agentId: (listing.agent_id as string | null) ?? null }, "listing", { act: "deal" })
  if (!reach.ok) return { success: false, error: reach.error }
  const { data: contact, error: contactError } = listing.seller_contact_id ? await svc.from("contacts").select("first_name, last_name").eq("id", listing.seller_contact_id as string).eq("brokerage_id", ctx.brokerageId).maybeSingle() : { data: null, error: null }
  if (contactError) return { success: false, error: `Could not read the seller: ${contactError.message}` }
  const rule = SPOUSAL_JOINDER_STATES[String(listing.state ?? "").trim().toUpperCase()]
  const onRecord = (listing.metadata as { spouse_joinder?: { fact?: string } } | null)?.spouse_joinder?.fact
  const dower = rule?.trigger === "dower"
  if (rule && input.fact !== "married" && (!spouseExempt(listing.state as string, { fact: input.fact }) || (dower && onRecord === "married"))) return { success: false, error: dower ? "In this state only the spouse's own signature releases dower; a statement is not accepted." : "That fact does not remove the spouse requirement in this state." }
  const statedBy = (input.statedBy ?? "").trim().slice(0, 120) || `${(contact as { first_name?: string } | null)?.first_name ?? ""} ${(contact as { last_name?: string } | null)?.last_name ?? ""}`.trim()
  if (!statedBy) return { success: false, error: "Name who stated this fact." }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction<{ success: boolean; error?: string }>(
    { brokerageId: ctx.brokerageId, action: "listing.spouse_joinder.attest", actor: { type: "user", userId: ctx.userId }, reasonCode: "HUMAN_REQUESTED", subject: { type: "listing", id: input.listingId }, riskClass: "LEGAL", detail: { fact: input.fact, kind: "agent_attestation" } },
    async () => {
      const { data: saved, error: saveError } = await svc.from("listings").update({ metadata: { ...((listing.metadata as Record<string, unknown> | null) ?? {}), spouse_joinder: { fact: input.fact, ...(input.fact === "married" ? { spouse_name: spouseName, spouse_email: spouseEmail } : {}), stated_by: statedBy, attested_by: ctx.userId, at: new Date().toISOString(), kind: "agent_attestation" } } }).eq("id", input.listingId).eq("brokerage_id", ctx.brokerageId).select("id")
      if (saveError || (saved ?? []).length === 0) return { success: false, error: `Not saved: ${saveError?.message ?? "the listing was not updated"}` }
      return { success: true }
    },
  )
}

