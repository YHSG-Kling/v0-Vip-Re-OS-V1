/**
 * lib/listing-presentation/box-kit-order.ts — WAVE 158 (lane 158H follow-up, T23): THE RECORDED SHIP PATH for the optional
 * pre-listing box kit.
 *
 * `planPrelistingBoxKit` (presell-policy.ts) decides whether to ship and calls the provider. This file wraps that call so it
 * leaves a stored record and is idempotent, and it is the door the booking chain uses (listing-appt-prep.ts
 * planBoxKitForChain).
 *
 *   1. The ORDER runs once per tenant and appointment, inside withActionLedger
 *      (action `listing.prelisting_box_kit.ship`, idempotency key = BOX_KIT_IDEMPOTENCY_KEY). A second run replays the
 *      stored row and never orders again.
 *   2. The STORED RECORD is that ledger row:
 *        - provider_ref = the provider's order id
 *        - cost_usd     = the charged price
 *        - detail.box_kit.carrier_receipt = the carrier receipt the provider RETURNED
 *   3. THE CLAIM shown to the agent and to the seller is derived from the stored row, read back after the write, through
 *      boxKitDeliveryClaim. It is never derived from the order alone:
 *        - no stored receipt          → "ordered, not shipped"
 *        - a stored receipt           → "shipped"
 *        - only a carrier scan        → "delivered"
 *      A row that cannot be read back claims nothing beyond "ordered".
 *   4. ONE EXPENSE LINE per order on business_expenses (category `prelisting_box_kit`). It is booked under its own ledger key
 *      (`finance.prelisting_box_kit_expense.book`), so it is written exactly once, even when the path runs twice or when
 *      the first expense write failed and a later run books it.
 *
 * Tenant: `brokerageId` is the chain's verified tenant. Every read and write is scoped to it, and the idempotency key
 * carries it, so another tenant's order is never replayed. No provider is contracted in this wave, so the chain passes no
 * provider and the dormant contract makes zero calls. A test double is handed in only through the `provider` seam.
 */
import {
  boxKitDeliveryClaim,
  decideBoxKit,
  planPrelistingBoxKit,
  DORMANT_BOX_KIT_PROVIDER,
  type BoxKitPlan,
  type BoxKitProvider,
  type PresellPolicy,
} from "@/lib/listing-presentation/presell-policy"

type Svc = { from: (table: string) => any }

/** The business_expenses category of the box kit's one expense line. */
const BOX_KIT_EXPENSE_CATEGORY = "prelisting_box_kit"
const BOX_KIT_SHIP_ACTION = "listing.prelisting_box_kit.ship"
const BOX_KIT_EXPENSE_ACTION = "finance.prelisting_box_kit_expense.book"
/** One box per tenant + appointment (the contact when no appointment id is known) — the same key the provider is handed. */
const BOX_KIT_IDEMPOTENCY_KEY = (brokerageId: string, appointmentId: string | null, contactId: string) => `prelisting_box_kit:${brokerageId}:${appointmentId ?? contactId}`

type BoxKitClaimState = ReturnType<typeof boxKitDeliveryClaim>["state"]

/** PURE — what the SELLER may be told, from the same claim state the agent sees. Never "arrived" without a carrier scan. */
function boxKitSellerClaim(state: BoxKitClaimState, carrierReceipt: string | null): string | null {
  if (state === "delivered") return "The carrier confirmed your pre-listing box was delivered."
  if (state === "shipped") return `Your pre-listing box has shipped (carrier receipt ${carrierReceipt}). We will tell you when the carrier confirms delivery.`
  if (state === "ordered_not_shipped") return "Your pre-listing box is ordered and being prepared — it has not shipped yet."
  return null
}

interface BoxKitOrderRecord {
  /** The agent_action_ledger row that IS the stored order record (null when the ledger could not record it). */
  ledgerId: string | null
  orderId: string | null
  carrierReceipt: string | null
  tracking: string | null
  costUsd: number | null
  /** True when this run ordered nothing and replayed the stored order. */
  replayed: boolean
  /** True only when the claim was read back from the stored row. */
  fromStoredRecord: boolean
  expense: { booked: boolean; error: string | null }
}

type RecordedBoxKitPlan = BoxKitPlan & { record: BoxKitOrderRecord | null; sellerClaim: string | null }

const toNum = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() && Number.isFinite(Number(v)) ? Number(v) : null)
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null)

/**
 * Decide, order at most once, store what the provider returned, derive the claim from the stored row, and book one expense
 * line. When the decision is "digital", or no provider can ship, this is exactly planPrelistingBoxKit: nothing is recorded and
 * no provider is called.
 */
export async function shipPrelistingBoxKit(svc: Svc, a: {
  brokerageId: string; contactId: string; appointmentId: string | null; policy: PresellPolicy; verifiedAddress: boolean
  appointmentAt: string; now: Date; costUsd?: number | null; provider?: BoxKitProvider
  /** WAVE 159 (159D, acceptance 42): the printed QR's destination — the seller's digital packet (presell-policy sellerDigitalPacketUrl).
   *  Named with null = the packet page is not known, so no box is ordered (a QR that points nowhere is not printed). */
  qrDestination?: string | null
  /** WAVE 159 (159D, OC-30 / G159-10): the PRINT GRANT — every printed piece approved by a person (box-kit-pieces.ts
   *  sellerBoxKitPrintGrant). Named and not approved = no paid print, no order, the reason said. */
  printGrant?: { approved: boolean; pending: string[] } | null
  /** WAVE 159 (159D, OC-30): the rendered pieces the provider prints (generated_documents ids), recorded on the ledger row. */
  documents?: ReadonlyArray<{ piece: string; documentId: string }> | null
}): Promise<RecordedBoxKitPlan> {
  const provider = a.provider ?? DORMANT_BOX_KIT_PROVIDER
  const quote = a.costUsd ?? provider.quoteUsd ?? null
  const d = decideBoxKit({ policy: a.policy, verifiedAddress: a.verifiedAddress, appointmentAt: a.appointmentAt, now: a.now, costUsd: quote, provider, ...("qrDestination" in a ? { qrDestination: a.qrDestination ?? null } : {}), ...("printGrant" in a ? { printGrant: a.printGrant ?? null } : {}) })
  if (d.mode !== "ship" || !provider.ship) {
    const p = await planPrelistingBoxKit(a) // pure on this branch: no provider.ship is reached
    return { ...p, record: null, sellerClaim: null }
  }

  const key = BOX_KIT_IDEMPOTENCY_KEY(a.brokerageId, a.appointmentId, a.contactId)
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  // `charged` is what the provider says it charged; the decision already held the quote to the tenant's per-kit cap.
  let charged: number | null = quote
  const tracked: BoxKitProvider = {
    ...provider,
    ship: async (order) => {
      const r = await provider.ship!(order)
      if (r.ok) charged = toNum((r as { chargedUsd?: unknown }).chargedUsd) ?? quote
      return r
    },
  }
  type Run = { kind: "ran"; plan: BoxKitPlan } | { kind: "replay"; claim: string; ledgerId: string | null }
  const ran = await withActionLedger<Run>(
    {
      brokerageId: a.brokerageId, action: BOX_KIT_SHIP_ACTION,
      actor: { type: "system", managerKey: "campaign_orchestrator" },
      subject: { type: "contact", id: a.contactId }, reasonCode: "CAMPAIGN_STEP", idempotencyKey: key, riskClass: "FINANCIAL",
      systemSource: "listing_appt_prep", detail: { appointment_id: a.appointmentId, max_usd_per_kit: a.policy.boxKit?.maxUsdPerKit ?? null, quote_usd: quote, qr_destination: a.qrDestination ?? null, ...(a.documents ? { documents: a.documents } : {}) },
    },
    async () => ({ kind: "ran", plan: await planPrelistingBoxKit({ ...a, provider: tracked }) }),
    {
      settle: (x) => {
        if (x.kind !== "ran") return { status: "failed", outcome: "not_run" }
        const s = x.plan.shipment
        if (s.orderId) return { status: "executed", outcome: x.plan.claim.state, provider: provider.key, providerRef: s.orderId, costUsd: charged }
        if (s.outcomeUnknown) return { status: "unknown", outcome: "provider_timeout", provider: provider.key, error: s.error }
        return { status: "failed", outcome: "provider_refused", provider: provider.key, error: s.error }
      },
      replay: (claim) => ({ kind: "replay", claim: claim.kind, ledgerId: "entry" in claim && claim.entry ? claim.entry.id : null }),
    },
    { client: svc as never, now: a.now },
  )

  if (ran.kind === "ran" && !ran.plan.shipment.orderId) return { ...ran.plan, record: null, sellerClaim: null }
  if (ran.kind === "replay" && ran.claim !== "replay") {
    // An earlier attempt is in flight, has an unknown outcome, or the ledger refused: nothing is ordered again and nothing is claimed.
    const why = ran.claim === "unknown" ? "provider_outcome_unknown_reconcile_before_retry" : ran.claim === "in_flight" ? "box_kit_order_in_flight" : "box_kit_ledger_refused"
    return { ...d, mode: "digital", reasons: [why], agentNotice: `The box kit was not ordered again: an earlier order attempt for this appointment is ${ran.claim === "unknown" ? "unconfirmed — check the provider's record first" : ran.claim === "in_flight" ? "still in progress" : "refused by the action ledger"}. The seller gets the digital kit until that is settled.`, shipment: { orderId: null, carrierReceipt: null, tracking: null, outcomeUnknown: ran.claim === "unknown", error: why }, claim: boxKitDeliveryClaim({ orderId: null, carrierReceipt: null, deliveryScanAt: null }), record: null, sellerClaim: null }
  }

  // THE STORED RECORD — on a fresh order the receipt the provider returned is merged onto the row; then the row is read back and the
  // claim is derived from what is STORED. A replay only reads.
  const fresh = ran.kind === "ran" ? ran.plan.shipment : null
  const { data: row, error: readErr } = await svc.from("agent_action_ledger").select("id, status, provider_ref, cost_usd, detail").eq("brokerage_id", a.brokerageId).eq("idempotency_key", key).maybeSingle()
  let stored: { id: string; orderId: string | null; receipt: string | null; tracking: string | null; scanAt: string | null; cost: number | null } | null = null
  if (!readErr && row) {
    let detail = (row.detail && typeof row.detail === "object" ? row.detail : {}) as Record<string, unknown>
    if (fresh) {
      // The ledger is the ONE writer of its table (lib/kernel/action-ledger.ts attachActionEvidence — tenant-pinned and counted).
      const { attachActionEvidence } = await import("@/lib/kernel/action-ledger")
      const att = await attachActionEvidence(
        { id: String(row.id), brokerageId: a.brokerageId, evidence: { box_kit: { order_id: fresh.orderId, carrier_receipt: fresh.carrierReceipt, tracking: fresh.tracking, delivery_scan_at: null, cost_usd: charged, provider: provider.key } } },
        { client: svc as never, now: a.now },
      )
      if (!att.ok) console.error(`[box-kit] the carrier receipt was NOT stored on ${row.id}: ${att.error} — nothing is claimed beyond "ordered"`)
      else detail = att.detail
    }
    const bk = (detail.box_kit && typeof detail.box_kit === "object" ? detail.box_kit : {}) as Record<string, unknown>
    stored = { id: String(row.id), orderId: str(row.provider_ref) ?? str(bk.order_id), receipt: str(bk.carrier_receipt), tracking: str(bk.tracking), scanAt: str(bk.delivery_scan_at), cost: toNum(row.cost_usd) ?? toNum(bk.cost_usd) }
  } else if (readErr) console.error(`[box-kit] the stored order could not be read back: ${readErr.message}`)

  // The order is real (provider_ref / the fresh order id); the receipt counts only when STORED.
  const orderId = stored?.orderId ?? fresh?.orderId ?? null
  const claim = boxKitDeliveryClaim({ orderId, carrierReceipt: stored?.receipt ?? null, deliveryScanAt: stored?.scanAt ?? null })
  const cost = stored?.cost ?? charged
  const expense = orderId && cost != null && cost > 0 ? await bookBoxKitExpense(svc, { brokerageId: a.brokerageId, key, orderId, amount: cost, day: a.now.toISOString().slice(0, 10), now: a.now }) : { booked: false, error: orderId ? "no charged amount is known — no expense line was booked" : null }
  const record: BoxKitOrderRecord = { ledgerId: stored?.id ?? null, orderId, carrierReceipt: stored?.receipt ?? null, tracking: stored?.tracking ?? null, costUsd: cost, replayed: ran.kind === "replay", fromStoredRecord: !!stored, expense }
  return {
    ...d, mode: "ship", reasons: [], agentNotice: null,
    shipment: { orderId, carrierReceipt: record.carrierReceipt, tracking: record.tracking, outcomeUnknown: false, error: null },
    claim, record, sellerClaim: boxKitSellerClaim(claim.state, record.carrierReceipt),
  }
}

/** ONE expense line per box order (business_expenses, brokerage scope — the box-kit budget is the tenant's), once per key. */
async function bookBoxKitExpense(svc: Svc, a: { brokerageId: string; key: string; orderId: string; amount: number; day: string; now: Date }): Promise<{ booked: boolean; error: string | null }> {
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  return withActionLedger<{ booked: boolean; error: string | null }>(
    { brokerageId: a.brokerageId, action: BOX_KIT_EXPENSE_ACTION, actor: { type: "system", managerKey: "finance_manager" }, reasonCode: "CAMPAIGN_STEP", subject: { type: "prelisting_box_kit", ref: a.key }, idempotencyKey: `${a.key}:expense`, riskClass: "FINANCIAL", systemSource: "listing_appt_prep", detail: { amount: a.amount, order_id: a.orderId } },
    async () => {
      const { error } = await svc.from("business_expenses").insert({
        brokerage_id: a.brokerageId, agent_id: null, team_id: null, location_id: null, amount: a.amount, category: BOX_KIT_EXPENSE_CATEGORY,
        description: `Pre-listing box kit — order ${a.orderId} (${a.key})`, expense_date: a.day,
      })
      if (error) throw new Error(`the box-kit expense was not booked: ${error.message}`)
      return { booked: true, error: null }
    },
    {
      settle: (x) => (x.booked ? { status: "executed", outcome: "expense_booked", costUsd: a.amount } : { status: "failed", outcome: "not_booked" }),
      // A replay is the SAME line already booked. A refused / unknown / in-flight claim booked nothing here and says so.
      replay: (claim) => ({ booked: claim.kind === "replay", error: claim.kind === "replay" ? null : `the expense ledger did not book it (${claim.kind})` }),
    },
    { client: svc as never, now: a.now },
  ).catch((e: Error) => ({ booked: false, error: e.message }))
}
