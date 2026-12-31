// lib/billing/stripe-subscription-ops.ts
//
// STRIPE SUBSCRIPTION WRITE-THROUGH — the money-movement layer the superadmin lifecycle actions were
// missing. cancel / reactivate / tier-change / extend-trial / pause previously wrote LOCAL Postgres only, so
// they never changed what the customer is actually billed. Each op here calls the Stripe SDK when it is
// configured (STRIPE_SECRET_KEY present) and the subscription is Stripe-linked; otherwise it is a clean
// no-op so the god layer still works before Stripe creds are added (the caller always mirrors intent to the
// local DB regardless). Best-effort: a Stripe error is returned, never thrown — the local write is the
// source of intent and the billing webhook reconciles the rest.

// NOTE: @/lib/stripe is `server-only` and requires STRIPE_SECRET_KEY at first use — it is imported LAZILY,
// only AFTER the isStripeConfigured() guard, so the unconfigured path (and unit tests) never load it.

import { normalizeStripeStatus, stripeSubscriptionRef } from "./stripe-status"
import { VIDEO_OVERAGE_METRIC } from "./plan-catalog"
import { PAST_DUE_GRACE_DAYS } from "./past-due-clock"

export interface StripeOpResult {
  /** true ⇒ the change was pushed to Stripe. false ⇒ skipped (unconfigured / not Stripe-linked) or errored. */
  applied: boolean
  /** true ⇒ intentionally skipped (no creds or no stripe_subscription_id), not an error. */
  skipped: boolean
  error?: string
}

/** Whether a live Stripe key is present in the runtime. */
export function isStripeConfigured(): boolean {
  return !!process.env.STRIPE_SECRET_KEY
}

function skip(): StripeOpResult { return { applied: false, skipped: true } }

/**
 * WHICH STRIPE MODE THE KEY IS (wave 159 round QZ, lane QC1 — gate QZ07: "sandbox/test purchases only, with a receipt; no paid
 * activation without a cap"). Read from the SAME key the seat write uses (STRIPE_SECRET_KEY — @/lib/stripe's synchronous client):
 * a `sk_test_` / `rk_test_` key is Stripe's SANDBOX (no money moves), a `sk_live_` / `rk_live_` key is LIVE, anything else — no key,
 * or a value whose mode cannot be told — is `unknown`, and the purchase door REFUSES on it (fail closed: a key nobody can classify
 * is never treated as the safe one). Never returns or logs any part of the key.
 */
export type StripeKeyMode = "sandbox" | "live" | "unknown"
export function stripeKeyMode(): StripeKeyMode {
  const k = String(process.env.STRIPE_SECRET_KEY ?? "")
  if (/^(sk|rk)_test_/.test(k)) return "sandbox"
  if (/^(sk|rk)_live_/.test(k)) return "live"
  return "unknown"
}

async function guard(subscriptionId: string | null | undefined, fn: (stripe: any) => Promise<void>): Promise<StripeOpResult> {
  if (!isStripeConfigured() || !subscriptionId) return skip()
  try {
    const { stripe } = await import("@/lib/stripe")
    await fn(stripe)
    return { applied: true, skipped: false }
  } catch (err: any) { return { applied: false, skipped: false, error: err?.message ?? String(err) } }
}

/** Cancel at period end (keeps service through the paid period; stops the next charge). `endsAt` is the end Stripe itself
 *  reports on the updated subscription (stripeCancellationEndsAt) — the one date the cancellation notice may state; null when the
 *  response names none (the notice then holds, never guessing a date). */
export async function stripeCancelAtPeriodEnd(subscriptionId: string | null | undefined): Promise<StripeOpResult & { endsAt?: string | null }> {
  let endsAt: string | null = null
  const r = await guard(subscriptionId, async (stripe) => { endsAt = stripeCancellationEndsAt(await stripe.subscriptions.update(subscriptionId!, { cancel_at_period_end: true })) })
  return r.applied ? { ...r, endsAt } : r
}

/** PURE — WHEN A CANCELED STRIPE SUBSCRIPTION ENDS, as Stripe states it: the scheduled cancel time, else the period end when it
 *  cancels at period end, else when it ended or was canceled. null when Stripe names none. THE ONE RULE (legal r4, P2.2) — the
 *  staff cancel door reads it off Stripe's answer to its own cancel, and the billing webhook off the subscription it retrieves, so
 *  both date the ONE cancellation notice alike and share its ledger cycle (sendCancellationConfirmation): whichever runs second
 *  sends nothing. Moved from app/api/billing/webhook/route.ts confirmCancellationByEmail (tombstone there). */
export function stripeCancellationEndsAt(sub: unknown): string | null {
  const s = (sub ?? {}) as { cancel_at?: unknown; cancel_at_period_end?: unknown; current_period_end?: unknown; ended_at?: unknown; canceled_at?: unknown; items?: { data?: Array<{ current_period_end?: unknown }> } }
  const unix = (v: unknown) => (typeof v === "number" && v > 0 ? new Date(v * 1000).toISOString() : null)
  const periodEnd = unix(s.current_period_end) ?? unix(s.items?.data?.[0]?.current_period_end)
  return unix(s.cancel_at) ?? (s.cancel_at_period_end ? periodEnd : null) ?? unix(s.ended_at) ?? unix(s.canceled_at)
}

/** Undo a pending cancel — resume billing at the next period. */
export function stripeResume(subscriptionId: string | null | undefined): Promise<StripeOpResult> {
  return guard(subscriptionId, async (stripe) => { await stripe.subscriptions.update(subscriptionId!, { cancel_at_period_end: false, pause_collection: "" }) })
}

/** Swap the subscription's price to a new tier's Stripe price (repricing on tier change), KEEPING THE BILLING INTERVAL
 *  (wave 160 F2): an annual subscriber moves to the tier's annual price or nothing moves. */
export async function stripeSwapPrice(subscriptionId: string | null | undefined, newPriceId: string | null | undefined): Promise<StripeOpResult & { priceId?: string }> {
  if (!isStripeConfigured() || !subscriptionId || !newPriceId) return skip()
  try {
    const { stripe } = await import("@/lib/stripe")
    const sub = await stripe.subscriptions.retrieve(subscriptionId)
    // The PLAN line is the first LICENSED item — never a metered overage item
    // (wave 87C, lib/billing/stripe-overage-meter.ts), which a tier change must
    // not reprice onto the plan price.
    const items = ((sub as any).items?.data ?? []) as Array<{ id: string; price?: { recurring?: { usage_type?: string; interval?: string; interval_count?: number } | null } | string }>
    const item = items.find((it) => typeof it.price !== "object" || (it.price?.recurring?.usage_type ?? "licensed") === "licensed")
    if (!item) return { applied: false, skipped: false, error: "subscription has no line item to reprice" }
    const target = await samePlanInterval(stripe, newPriceId, typeof item.price === "object" ? item.price?.recurring : null)
    if ("error" in target) return { applied: false, skipped: false, error: target.error }
    const { priceId, metadata } = target
    await stripe.subscriptions.update(subscriptionId, {
      items: [{ id: item.id, price: priceId }], proration_behavior: "create_prorations",
      ...(metadata ? { metadata } : {}),
    })
    return { applied: true, skipped: false, priceId }
  } catch (err: any) { return { applied: false, skipped: false, error: err?.message ?? String(err) } }
}

/** Which price to move onto, at the CURRENT interval, plus the tier metadata that travels with it: an annual price is not
 *  the catalogue's linked price, so without it the webhook falls back to the OLD metadata.tier_id and reverts the plan. */
async function samePlanInterval(stripe: any, linkedPriceId: string, now: { interval?: string; interval_count?: number } | null | undefined): Promise<{ error: string } | { priceId: string; metadata: { tier_id: string; tier_name: string } | null }> {
  if (!now?.interval) return { error: "the current billing interval could not be read" }
  const priceId = await priceForInterval(stripe, linkedPriceId, now.interval, now.interval_count ?? 1)
  const word = now.interval === "year" ? "annual" : now.interval === "month" ? "monthly" : now.interval
  if (!priceId) return { error: `the new plan publishes no ${word} price, and your billing interval is never switched for you — contact us to change plan` }
  const { createServiceClient } = await import("@/lib/supabase/service")
  const { data, error } = await createServiceClient().from("subscription_tiers").select("id, tier_name").eq("stripe_price_id", linkedPriceId).maybeSingle()
  if (error) return { error: `the plan catalog could not be read (${error.message})` }
  const t = data as { id?: string; tier_name?: string } | null
  return { priceId, metadata: t?.id ? { tier_id: t.id, tier_name: String(t.tier_name ?? "") } : null }
}

/** The target plan's price for one billing interval: the catalogue-linked price when it matches, else the ONE active Stripe
 *  plan price of the same product or `metadata.tier_name` (the catalog sync's placement rule). None, or several → null. */
async function priceForInterval(stripe: any, linkedPriceId: string, interval: string, count: number): Promise<string | null> {
  const same = (p: any) => p?.recurring?.interval === interval && (p.recurring.interval_count ?? 1) === count
  const linked = await stripe.prices.retrieve(linkedPriceId, { expand: ["product"] })
  if (same(linked)) return linkedPriceId
  const productId = (p: any) => (typeof p.product === "string" ? p.product : p.product?.id)
  const tierName = linked.metadata?.tier_name ?? linked.product?.metadata?.tier_name ?? null
  const listed = await stripe.prices.list({ active: true, type: "recurring", recurring: { interval }, limit: 100, expand: ["data.product"] })
  const found = ((listed?.data ?? []) as any[]).filter((p) => same(p)
    && (p.metadata?.kind ?? p.product?.metadata?.kind) !== "seat_package"
    && (productId(p) === productId(linked) || (tierName && (p.metadata?.tier_name ?? p.product?.metadata?.tier_name) === tierName)))
  return found.length === 1 && !listed.has_more ? (found[0].id as string) : null
}

// ── SEAT PACKAGES + CATALOG READS (wave 79A) ───────────────────────────────
// The only Stripe calls the seat door, the daily reconcile and the superadmin
// catalog sync make. They live HERE — beside stripeSwapPrice — because this
// file is already on the platform-client roster (scripts/stripe-account-scope-
// simulator.ts PLATFORM_CLIENT_IMPORTERS: platform_payee), so no new importer
// of the platform key is minted for them.

export interface SeatItemOpResult extends StripeOpResult {
  /** The seat-package subscription item id after the write (null when skipped / errored). */
  itemId?: string | null
  quantity?: number
  /** Stripe's own `livemode` on the subscription it changed (false = sandbox) — the receipt records it. */
  livemode?: boolean | null
}

/**
 * Set the tenant's seat-package QUANTITY on its Stripe subscription: updates
 * the existing item on `seatPriceId` or adds one (Stripe: one item per price;
 * a quantity change prorates the remainder of the period —
 * proration_behavior create_prorations, docs.stripe.com/billing/subscriptions/
 * prorations). Quantity 0 removes the item. Fails closed on a missing price
 * or subscription: nothing is charged and nothing is recorded as bought.
 */
export async function stripeSetSeatPackages(
  subscriptionId: string | null | undefined,
  seatPriceId: string | null | undefined,
  quantity: number,
  /** WAVE 159 QZ (QC1): `prorationDate` (unix seconds) pins Stripe's proration to the instant the tenant was SHOWN
   *  (lib/kernel/seat-usage.ts previewSeatPackageChange), so the charge equals the preview; `expectLivemode` refuses BEFORE any
   *  write when the subscription Stripe returns is in the other mode (a sandbox purchase never lands on a live subscription). */
  opts?: { prorationDate?: number | null; expectLivemode?: boolean | null },
): Promise<SeatItemOpResult> {
  if (!isStripeConfigured() || !subscriptionId) return skip()
  if (!seatPriceId) return { applied: false, skipped: false, error: "this plan has no Stripe seat-package price linked — seats cannot be sold until the catalog is synced" }
  const qty = Math.max(0, Math.floor(quantity))
  const proration = { proration_behavior: "create_prorations" as const, ...(opts?.prorationDate ? { proration_date: Math.floor(opts.prorationDate) } : {}) }
  try {
    const { stripe } = await import("@/lib/stripe")
    const sub = await stripe.subscriptions.retrieve(subscriptionId)
    const livemode = typeof (sub as any).livemode === "boolean" ? ((sub as any).livemode as boolean) : null
    if (typeof opts?.expectLivemode === "boolean" && livemode !== opts.expectLivemode) {
      return { applied: false, skipped: false, livemode, error: `the subscription is in Stripe's ${livemode ? "live" : livemode === false ? "test" : "unknown"} mode, not the ${opts.expectLivemode ? "live" : "test"} mode this purchase was previewed in — nothing was changed` }
    }
    const items = ((sub as any).items?.data ?? []) as Array<{ id: string; price?: { id?: string } | string }>
    const existing = items.find((it) => (typeof it.price === "string" ? it.price : it.price?.id) === seatPriceId)
    if (existing) {
      if (qty === 0) {
        await stripe.subscriptions.update(subscriptionId, { items: [{ id: existing.id, deleted: true }], ...proration })
        return { applied: true, skipped: false, itemId: null, quantity: 0, livemode }
      }
      await stripe.subscriptions.update(subscriptionId, { items: [{ id: existing.id, quantity: qty }], ...proration })
      return { applied: true, skipped: false, itemId: existing.id, quantity: qty, livemode }
    }
    if (qty === 0) return { applied: true, skipped: false, itemId: null, quantity: 0, livemode }
    const updated = await stripe.subscriptions.update(subscriptionId, { items: [{ price: seatPriceId, quantity: qty }], ...proration })
    const added = (((updated as any).items?.data ?? []) as Array<{ id: string; price?: { id?: string } | string }>)
      .find((it) => (typeof it.price === "string" ? it.price : it.price?.id) === seatPriceId)
    return { applied: true, skipped: false, itemId: added?.id ?? null, quantity: qty, livemode }
  } catch (err: any) { return { applied: false, skipped: false, error: err?.message ?? String(err) } }
}

/** Retrieve a subscription with its items (for the webhook-free reconcile).
 *  Returns the raw SDK object; lib/billing/seat-packages.ts narrows it. */
export async function stripeRetrieveSubscription(subscriptionId: string): Promise<{ ok: true; sub: any } | { ok: false; skipped: boolean; error?: string }> {
  if (!isStripeConfigured() || !subscriptionId) return { ok: false, skipped: true }
  try {
    const { stripe } = await import("@/lib/stripe")
    const sub = await stripe.subscriptions.retrieve(subscriptionId, { expand: ["items.data.price"] })
    return { ok: true, sub }
  } catch (err: any) { return { ok: false, skipped: false, error: err?.message ?? String(err) } }
}

/** List every ACTIVE recurring price with its product expanded, newest first
 *  (Stripe's default order) — the catalog source for the superadmin sync. */
export async function stripeListActivePrices(): Promise<{ ok: true; prices: any[] } | { ok: false; skipped: boolean; error?: string }> {
  if (!isStripeConfigured()) return { ok: false, skipped: true }
  try {
    const { stripe } = await import("@/lib/stripe")
    const prices: any[] = []
    let startingAfter: string | undefined
    for (let page = 0; page < 20; page++) {
      const res = await stripe.prices.list({ active: true, type: "recurring", limit: 100, expand: ["data.product"], ...(startingAfter ? { starting_after: startingAfter } : {}) })
      prices.push(...(res.data ?? []))
      if (!res.has_more || res.data.length === 0) break
      startingAfter = res.data[res.data.length - 1]!.id
    }
    return { ok: true, prices }
  } catch (err: any) { return { ok: false, skipped: false, error: err?.message ?? String(err) } }
}

/** Extend the trial to a new end (unix seconds). Comping free time = extending the trial. */
export function stripeExtendTrial(subscriptionId: string | null | undefined, trialEndUnix: number): Promise<StripeOpResult> {
  return guard(subscriptionId, async (stripe) => { await stripe.subscriptions.update(subscriptionId!, { trial_end: trialEndUnix, proration_behavior: "none" }) })
}

/** Pause / resume collection (comp a break without cancelling). */
export function stripePauseCollection(subscriptionId: string | null | undefined, pause: boolean, behavior: "void" | "keep_as_draft" = "void"): Promise<StripeOpResult> {
  return guard(subscriptionId, async (stripe) => {
    await stripe.subscriptions.update(subscriptionId!, pause ? { pause_collection: { behavior } } : { pause_collection: "" })
  })
}

/**
 * PURE: compute the new trial-end ISO from the current end + added days. Extends from the LATER of "now" and
 * the current trial end, so extending an already-lapsed trial still lands in the future. Unit-testable.
 */
export function computeTrialExtension(currentTrialEnd: string | null, addDays: number, now: Date): { iso: string; unix: number } {
  const base = Math.max(now.getTime(), currentTrialEnd && !Number.isNaN(Date.parse(currentTrialEnd)) ? Date.parse(currentTrialEnd) : 0)
  const end = base + Math.max(0, Math.floor(addDays)) * 86_400_000
  return { iso: new Date(end).toISOString(), unix: Math.floor(end / 1000) }
}

/** Apply a published Stripe coupon to a live subscription (retention save-offer,
 *  manual redemption). Skips honestly when Stripe is unconfigured, the
 *  subscription isn't Stripe-linked, or the coupon was only mock-published
 *  (mock_… ids never reach Stripe) — the local redemption ledger is the source
 *  of intent either way. */
export function stripeApplyCoupon(
  subscriptionId: string | null | undefined,
  stripeCouponId: string | null | undefined,
  /** wave 141H: a Stripe PROMOTION CODE id (promo_…) names the coupon instead —
   *  Stripe then counts the promotion code's own redemption. */
  opts: { promotionCodeId?: string | null } = {},
): Promise<StripeOpResult> {
  if (!opts.promotionCodeId && (!stripeCouponId || stripeCouponId.startsWith("mock_"))) return Promise.resolve(skip())
  return guard(subscriptionId, async (stripe) => {
    await stripe.subscriptions.update(subscriptionId!, {
      discounts: opts.promotionCodeId ? [{ promotion_code: opts.promotionCodeId }] : [{ coupon: stripeCouponId! }],
    })
  })
}

// ─── DISCOUNT CODES (wave 141H) ───────────────────────────────────────────────
//
// Owner (wave 141, COUPONS): "code → Stripe validation → eligibility → application
// → invoice/checkout → internal reconciliation. No independent discount math."
// The READ half lives here so no new importer of the platform Stripe client is
// minted (scripts/stripe-account-scope-simulator.ts PLATFORM_CLIENT_IMPORTERS).
// lib/billing/discount-codes.ts is the orchestrator (platform_coupons row → this
// lookup → lib/platform/coupons.ts evaluateStripeDiscount → `discounts` params).

export type StripeDiscountLookup =
  | { ok: true; coupon: any; promotionCode: any | null }
  /** Stripe has no such coupon / no ACTIVE promotion code spelled that way. */
  | { ok: false; notFound: true; skipped: false }
  /** Stripe is not configured — nothing could be checked (the caller says so). */
  | { ok: false; notFound: false; skipped: true }
  | { ok: false; notFound: false; skipped: false; error: string }

/**
 * Look a discount up ON STRIPE: by the platform coupon's live Stripe id, or by a
 * promotion code's customer-facing spelling (stripe.promotionCodes.list code=…,
 * the code Stripe matches case-insensitively). applies_to is expanded so the
 * product restriction is visible to the pure evaluator. Read-only.
 */
export async function stripeLookupDiscount(q: { stripeCouponId?: string | null; promotionCode?: string | null }): Promise<StripeDiscountLookup> {
  if (!isStripeConfigured()) return { ok: false, notFound: false, skipped: true }
  try {
    const { stripe } = await import("@/lib/stripe")
    if (q.stripeCouponId && !q.stripeCouponId.startsWith("mock_")) {
      const coupon = await stripe.coupons.retrieve(q.stripeCouponId, { expand: ["applies_to"] })
      if (!coupon || (coupon as any).deleted) return { ok: false, notFound: true, skipped: false }
      return { ok: true, coupon, promotionCode: null }
    }
    if (q.promotionCode) {
      const list = await stripe.promotionCodes.list({ code: q.promotionCode, active: true, limit: 1, expand: ["data.coupon.applies_to"] })
      const promo = (list as any)?.data?.[0] ?? null
      if (!promo) return { ok: false, notFound: true, skipped: false }
      const coupon = typeof promo.coupon === "string" ? await stripe.coupons.retrieve(promo.coupon, { expand: ["applies_to"] }) : promo.coupon
      return { ok: true, coupon, promotionCode: promo }
    }
    return { ok: false, notFound: true, skipped: false }
  } catch (err: any) {
    // Stripe answers "No such coupon" with a 404 resource_missing — that is not found, not an outage.
    if (err?.code === "resource_missing" || err?.statusCode === 404) return { ok: false, notFound: true, skipped: false }
    return { ok: false, notFound: false, skipped: false, error: err?.message ?? String(err) }
  }
}

// ─── SUBSCRIBER → BROKERAGE BILLING HANDOFF (wave 141H) ──────────────────────
//
// Owner (wave 141, BROKERAGE IDENTITY): "stop individual billing at the right
// effective time → Stripe proration → no double billing … invoices immutable, no
// lost paid period, no fabricated refund". The Stripe side of
// lib/billing/subscriber-handoff.ts: Stripe computes every proration — a future
// effective date is `cancel_at` with create_prorations (the unused remainder
// credits the customer at the cancel), an effective date already reached is
// `cancel(prorate: true, invoice_now: true)` (Stripe issues the final invoice
// with the proration credit on it). No refund is created here: a credit only
// exists if Stripe's own proration computed one (customer balance / credit
// note), and invoices already issued are never touched.

export interface HandoffStripeResult extends StripeOpResult {
  mode?: "scheduled_cancel" | "cancelled_now"
  /** The final invoice Stripe issued on an immediate cancel (null when scheduled). */
  finalInvoiceId?: string | null
  /** Stripe's own cancel_at (unix) after the write, for the evidence row. */
  cancelAtUnix?: number | null
}

export async function stripeEndSubscriptionForHandoff(
  subscriptionId: string | null | undefined,
  effectiveAtUnix: number,
  nowUnix: number,
  idempotencyKey: string,
  comment?: string,
): Promise<HandoffStripeResult> {
  if (!isStripeConfigured() || !subscriptionId) return skip()
  try {
    const { stripe } = await import("@/lib/stripe")
    if (effectiveAtUnix <= nowUnix) {
      const cancelled = await stripe.subscriptions.cancel(
        subscriptionId,
        { prorate: true, invoice_now: true, cancellation_details: { comment: comment ?? "billing handed off to brokerage" } },
        { idempotencyKey },
      )
      const inv = (cancelled as any)?.latest_invoice
      return { applied: true, skipped: false, mode: "cancelled_now", finalInvoiceId: typeof inv === "string" ? inv : (inv?.id ?? null), cancelAtUnix: (cancelled as any)?.canceled_at ?? nowUnix }
    }
    const updated = await stripe.subscriptions.update(
      subscriptionId,
      { cancel_at: effectiveAtUnix, proration_behavior: "create_prorations", cancellation_details: { comment: comment ?? "billing handed off to brokerage" } },
      { idempotencyKey },
    )
    return { applied: true, skipped: false, mode: "scheduled_cancel", finalInvoiceId: null, cancelAtUnix: (updated as any)?.cancel_at ?? effectiveAtUnix }
  } catch (err: any) { return { applied: false, skipped: false, error: err?.message ?? String(err) } }
}

// ─── REFUNDS (legal r3e, owner 2026-12-31: "yes add a refund button inside the OS as we have coupon creation trials, etc.") ──
//
// TOMBSTONE — stripeRefundLatestInvoice is MERGED onto stripeRefundInvoiceByCreditNote below. It refunded the latest paid invoice
// through stripe.refunds.create, finding the payment from invoice.payment_intent / invoice.charge. The SDK's types for the pinned
// API version (lib/stripe.ts STRIPE_API_VERSION, 2026-02-25.clover) carry neither field on an invoice, so it could not find a
// payment to refund. Its one caller (app/actions/superadmin/brokerage-management.ts issueRefundAction) now refunds a CHOSEN paid
// invoice with a credit note (refund_amount). That is Stripe's documented path for a paid invoice, and the invoice and the
// customer's portal show the credit. The platform's subscription billing does not make a charge without an invoice, so no
// fallback is kept.
//
// Every refund is booked ONCE in billing_refunds (m1613). The row is keyed on the Stripe refund id, or on the credit-note id for
// a balance credit, so the button's write and the webhook's later arrival meet on one row (recordStripeRefund). The invoice row
// invoice.paid writes (billing_invoices) carries the net: refunded_cents. No email is sent from here; Stripe's own refund
// receipt is the customer's notice (owner item).

type StripeLike = any
const idOf = (v: unknown): string | null => (typeof v === "string" && v ? v : v && typeof v === "object" && typeof (v as { id?: unknown }).id === "string" ? (v as { id: string }).id : null)
const REFUND_STATUSES = new Set(["pending", "requires_action", "succeeded", "failed", "canceled"])

async function platformStripe(client?: StripeLike): Promise<StripeLike | null> {
  if (client) return client
  if (!isStripeConfigured()) return null
  return (await import("@/lib/stripe")).stripe
}

/** What is still refundable on a paid invoice, from Stripe's own figures. The total credited is the post-payment credit notes
 *  plus any refund made on the invoice's charges outside a credit note (a Dashboard refund on the charge). Stripe refuses a
 *  credit note above it too; this lets the door refuse first and name the figure. */
async function invoiceRefundable(stripe: StripeLike, invoice: any): Promise<{ paid: number; credited: number; remaining: number }> {
  const paid = Number(invoice?.amount_paid ?? 0)
  const notes = await stripe.creditNotes.list({ invoice: invoice.id, limit: 100 })
  const cnRefunded = (notes?.data ?? []).filter((n: any) => n?.status !== "void")
    .reduce((t: number, n: any) => t + (n?.refunds ?? []).reduce((u: number, r: any) => u + Number(r?.amount_refunded ?? 0), 0), 0)
  const payments = await stripe.invoicePayments.list({ invoice: invoice.id, status: "paid", limit: 100 })
  let chargeRefunded = 0
  for (const p of payments?.data ?? []) {
    const pi = idOf(p?.payment?.payment_intent)
    if (!pi) continue
    const intent = await stripe.paymentIntents.retrieve(pi, { expand: ["latest_charge"] })
    chargeRefunded += Number((intent?.latest_charge as any)?.amount_refunded ?? 0)
  }
  const credited = Number(invoice?.post_payment_credit_notes_amount ?? 0) + Math.max(0, chargeRefunded - cnRefunded)
  return { paid, credited, remaining: Math.max(0, paid - credited) }
}

/** The customer's paid invoices, newest first, each with what is still refundable — the staff refund picker's list. */
export async function listRefundableInvoices(
  customerId: string | null | undefined,
  opts: { client?: StripeLike; limit?: number } = {},
): Promise<StripeOpResult & { invoices?: Array<{ id: string; number: string | null; created: number; currency: string; paidCents: number; creditedCents: number; refundableCents: number }> }> {
  const stripe = await platformStripe(opts.client)
  if (!stripe || !customerId) return skip()
  try {
    const list = await stripe.invoices.list({ customer: customerId, status: "paid", limit: Math.min(Math.max(opts.limit ?? 12, 1), 24) })
    const invoices = []
    for (const inv of list?.data ?? []) {
      if (idOf(inv?.customer) !== customerId) continue // only the tenant's own customer's invoices, whatever the list returned
      const r = await invoiceRefundable(stripe, inv)
      invoices.push({ id: inv.id, number: inv.number ?? null, created: Number(inv.created ?? 0), currency: String(inv.currency ?? "usd"), paidCents: r.paid, creditedCents: r.credited, refundableCents: r.remaining })
    }
    return { applied: true, skipped: false, invoices }
  } catch (err: any) { return { applied: false, skipped: false, error: err?.message ?? String(err) } }
}

/**
 * Refund ONE paid invoice of the tenant's customer, in full or in part, as a Stripe credit note with refund_amount (the refund
 * goes to the original payment method). Refused, with nothing sent to Stripe, when the invoice is not that customer's, is not
 * paid, has nothing left to refund, or the amount is above what is left. The idempotency key is the invoice, the amount and the
 * staff request id (one per opened refund form), so a double click makes one credit note. Without a request id it is the
 * invoice's credited total, so a repeat of the same state makes one credit note too.
 */
export async function stripeRefundInvoiceByCreditNote(
  args: { brokerageId: string; customerId: string; invoiceId?: string | null; amountCents?: number | null; requestId?: string | null },
  opts: { client?: StripeLike } = {},
): Promise<StripeOpResult & { creditNote?: any; invoiceId?: string; refundedCents?: number; remainingCents?: number; idempotencyKey?: string }> {
  const stripe = await platformStripe(opts.client)
  if (!stripe || !args.customerId) return skip()
  try {
    const invoice = args.invoiceId
      ? await stripe.invoices.retrieve(args.invoiceId)
      : (await stripe.invoices.list({ customer: args.customerId, status: "paid", limit: 1 }))?.data?.[0]
    if (!invoice) return { applied: false, skipped: false, error: "No paid invoice was found for this tenant. Nothing was refunded." }
    if (idOf(invoice.customer) !== args.customerId) return { applied: false, skipped: false, error: "That invoice is not this tenant's. Nothing was refunded." }
    if (invoice.status !== "paid") return { applied: false, skipped: false, error: `Invoice ${invoice.number ?? invoice.id} is ${invoice.status ?? "not paid"}, not paid. Nothing was refunded.` }
    const { remaining, credited } = await invoiceRefundable(stripe, invoice)
    const wanted = args.amountCents != null ? Math.floor(Number(args.amountCents)) : remaining
    if (!(remaining > 0)) return { applied: false, skipped: false, error: `Nothing is left to refund on invoice ${invoice.number ?? invoice.id}. Nothing was refunded.` }
    if (!Number.isFinite(wanted) || wanted <= 0) return { applied: false, skipped: false, error: "The amount must be a positive figure. Nothing was refunded." }
    if (wanted > remaining) return { applied: false, skipped: false, error: `That is more than the $${(remaining / 100).toFixed(2)} still refundable on invoice ${invoice.number ?? invoice.id}. Nothing was refunded.` }
    const req = typeof args.requestId === "string" && /^[A-Za-z0-9-]{8,64}$/.test(args.requestId) ? args.requestId : `credited-${credited}`
    const idempotencyKey = `vipos-refund:${invoice.id}:${wanted}:${req}`
    const creditNote = await stripe.creditNotes.create(
      { invoice: invoice.id, amount: wanted, refund_amount: wanted, metadata: { brokerage_id: args.brokerageId, source: "vipos_staff_refund" } },
      { idempotencyKey },
    )
    const refundedCents = (creditNote?.refunds ?? []).reduce((t: number, r: any) => t + Number(r?.amount_refunded ?? 0), 0) || wanted
    return { applied: true, skipped: false, creditNote, invoiceId: invoice.id, refundedCents, remainingCents: remaining - wanted, idempotencyKey }
  } catch (err: any) { return { applied: false, skipped: false, error: err?.message ?? String(err) } }
}

/**
 * The tenant of a refund-family event (refund.*, charge.refunded, credit_note.*): the Stripe customer → brokerage mapping
 * (subscriptions.stripe_customer_id). A refund names no customer, so its charge is read for one. Refused as cross-tenant when the
 * customer maps to more than one brokerage, or the object's own brokerage_id metadata names another. A customer no brokerage
 * holds is not ours. A failed read THROWS, so the route answers 5xx and Stripe redelivers.
 */
export async function resolveStripeRefundTenant(
  stripe: StripeLike,
  svc: { from: (table: string) => any },
  event: { type: string; data: { object: unknown } },
): Promise<{ kind: "tenant"; brokerageId: string } | { kind: "unknown_customer"; customer: string | null } | { kind: "cross_tenant"; reason: string }> {
  const obj = (event.data?.object ?? {}) as Record<string, any>
  let customer = idOf(obj.customer)
  if (!customer && obj.object === "refund" && idOf(obj.charge)) customer = idOf((await stripe.charges.retrieve(idOf(obj.charge)))?.customer)
  if (!customer) return { kind: "unknown_customer", customer: null }
  const { data, error } = await svc.from("subscriptions").select("brokerage_id").eq("stripe_customer_id", customer)
  if (error) throw new Error(`subscriptions read refused: ${error.message}`)
  const tenants = [...new Set(((data ?? []) as Array<{ brokerage_id?: string | null }>).map((r) => r.brokerage_id).filter((b): b is string => typeof b === "string" && !!b))]
  if (tenants.length === 0) return { kind: "unknown_customer", customer }
  if (tenants.length > 1) return { kind: "cross_tenant", reason: `Stripe customer ${customer} maps to ${tenants.length} brokerages; refusing rather than booking the refund to one of them.` }
  const claimed = obj.metadata?.brokerage_id
  if (typeof claimed === "string" && claimed && claimed !== tenants[0]) return { kind: "cross_tenant", reason: `Stripe customer ${customer} is another brokerage's than the one this ${obj.object ?? "object"} names; refusing.` }
  return { kind: "tenant", brokerageId: tenants[0] }
}

/** The invoice a refund's payment paid (Stripe's documented lookup for this API version), or null. */
async function invoiceForPaymentIntent(stripe: StripeLike, paymentIntent: string | null): Promise<string | null> {
  if (!paymentIntent) return null
  const list = await stripe.invoicePayments.list({ payment: { type: "payment_intent", payment_intent: paymentIntent }, status: "paid", limit: 10 })
  return idOf(list?.data?.[0]?.invoice)
}

/**
 * BOOK a refund, once. Two callers, one writer:
 *   · the staff button (issueRefundAction) with the credit note it just made;
 *   · the billing webhook with refund.created / .updated / .failed, charge.refunded, credit_note.created / .voided.
 * A refund row is keyed on the refund id and its status is read fresh from Stripe, so an event that arrives late or out of
 * order cannot leave an old status. A credit note's balance credit (or credit outside Stripe) is keyed on the credit note.
 * After the write the invoice's net (billing_invoices.refunded_cents) is recomputed from the rows, so the order of arrival never
 * matters. A failed refund raises ONE staff exception (raiseOnce). No email is sent. Refused writes are returned, so the webhook
 * answers 5xx and Stripe redelivers.
 */
export async function recordStripeRefund(
  svc: { from: (table: string) => any },
  input: { brokerageId: string; event?: { type: string; data: { object: any } }; creditNote?: any; source?: "staff_button" },
  opts: { client?: StripeLike; notify?: (svc: any, n: any) => Promise<number> } = {},
): Promise<{ booked: string[]; refused: string[]; raised: string[] }> {
  const out = { booked: [] as string[], refused: [] as string[], raised: [] as string[] }
  const stripe = await platformStripe(opts.client)
  if (!stripe) { out.refused.push("Stripe is not configured, so the refund could not be read"); return out }
  const touched = new Set<string>()
  const put = async (row: Record<string, unknown>) => {
    const { error } = await svc.from("billing_refunds").upsert({ ...row, brokerage_id: input.brokerageId, updated_at: new Date().toISOString() }, { onConflict: "stripe_key" })
    if (error) { out.refused.push(`billing_refunds ${row.stripe_key}: ${error.message}`); return false }
    out.booked.push(String(row.stripe_key))
    if (typeof row.stripe_invoice_id === "string") touched.add(row.stripe_invoice_id)
    return true
  }
  const bookRefund = async (refundId: string, extra: { creditNoteId?: string | null; invoiceId?: string | null }) => {
    const r = await stripe.refunds.retrieve(refundId)
    const status = REFUND_STATUSES.has(String(r?.status)) ? String(r.status) : "pending"
    const invoiceId = extra.invoiceId ?? await invoiceForPaymentIntent(stripe, idOf(r?.payment_intent))
    const ok = await put({
      stripe_key: r.id, kind: "refund", stripe_refund_id: r.id, stripe_charge_id: idOf(r.charge), amount_cents: Number(r.amount ?? 0), currency: String(r.currency ?? "usd"),
      status, failure_reason: r.failure_reason ?? null,
      ...(extra.creditNoteId ? { stripe_credit_note_id: extra.creditNoteId } : {}), ...(invoiceId ? { stripe_invoice_id: invoiceId } : {}),
      ...(input.source ? { source: input.source } : {}),
    })
    if (ok && status === "failed") {
      const told = await raiseOnce(svc, {
        brokerageId: input.brokerageId, subjectType: "brokerage", subjectId: input.brokerageId, subject: `billing:refund_failed:${r.id}`,
        detail: { refund_id: r.id, amount_cents: r.amount ?? null, currency: r.currency ?? null, failure_reason: r.failure_reason ?? null, invoice_id: invoiceId, credit_note_id: extra.creditNoteId ?? null },
        title: "A refund failed at the payment processor",
        body: `A refund of $${(Number(r.amount ?? 0) / 100).toFixed(2)} to this tenant failed (${r.failure_reason ?? "no reason given"}). The money was not returned. Issue it again from the brokerage's billing tools or the Stripe Dashboard.`,
      }, opts.notify)
      out.raised.push(`${r.id}:${told}`)
      if (told === "could_not_escalate") out.refused.push(`refund ${r.id} failed and no staff exception could be recorded`)
    }
  }
  const bookCreditNote = async (cn: any, voided: boolean) => {
    const invoiceId = idOf(cn?.invoice)
    const refunds = Array.isArray(cn?.refunds) ? cn.refunds : cn?.refund ? [{ refund: cn.refund, amount_refunded: null }] : []
    let refunded = 0
    for (const x of refunds) {
      const rid = idOf(x?.refund)
      if (!rid) continue
      refunded += Number(x?.amount_refunded ?? 0)
      await bookRefund(rid, { creditNoteId: cn.id, invoiceId })
    }
    const outOfBand = Number(cn?.out_of_band_amount ?? 0)
    const balance = Math.max(0, Number(cn?.post_payment_amount ?? 0) - refunded - outOfBand)
    for (const [kind, amount] of [["balance_credit", balance], ["out_of_band", outOfBand]] as const) {
      if (!(amount > 0)) continue
      await put({ stripe_key: kind === "balance_credit" ? cn.id : `${cn.id}:out_of_band`, kind, stripe_credit_note_id: cn.id, amount_cents: amount, currency: String(cn.currency ?? "usd"),
        status: voided || cn?.status === "void" ? "voided" : "succeeded", ...(invoiceId ? { stripe_invoice_id: invoiceId } : {}), ...(input.source ? { source: input.source } : {}) })
    }
  }
  try {
    if (input.creditNote) await bookCreditNote(input.creditNote, false)
    else if (input.event) {
      const o = input.event.data?.object ?? {}
      switch (input.event.type) {
        case "credit_note.created": await bookCreditNote(o, false); break
        case "credit_note.voided": await bookCreditNote(o, true); break
        case "refund.created": case "refund.updated": case "refund.failed": if (idOf(o)) await bookRefund(idOf(o)!, {}); break
        case "charge.refunded": {
          const invoiceId = await invoiceForPaymentIntent(stripe, idOf(o.payment_intent))
          const list = await stripe.refunds.list({ charge: o.id, limit: 100 })
          for (const r of list?.data ?? []) if (idOf(r)) await bookRefund(idOf(r)!, { invoiceId })
          break
        }
        default: break
      }
    }
  } catch (err) {
    out.refused.push(`Stripe read: ${(err as Error)?.message ?? String(err)}`)
  }
  // THE NET on the invoice row invoice.paid writes: every succeeded refund and live credit, from the rows (order-independent).
  for (const invoiceId of touched) {
    const { data, error } = await svc.from("billing_refunds").select("amount_cents, status").eq("brokerage_id", input.brokerageId).eq("stripe_invoice_id", invoiceId)
    if (error) { out.refused.push(`billing_refunds read: ${error.message}`); continue }
    const net = ((data ?? []) as Array<{ amount_cents?: number | null; status?: string | null }>).filter((r) => r.status === "succeeded").reduce((t, r) => t + Number(r.amount_cents ?? 0), 0)
    const { data: stamped, error: uErr } = await svc.from("billing_invoices").update({ refunded_cents: net }).eq("stripe_invoice_id", invoiceId).eq("brokerage_id", input.brokerageId).select("id")
    if (uErr) out.refused.push(`billing_invoices.refunded_cents: ${uErr.message}`)
    else if ((stamped ?? []).length !== 1) console.error(`[billing] refunded_cents matched ${(stamped ?? []).length} invoice rows for ${invoiceId} (not mirrored yet?)`)
  }
  return out
}

// ─── TRIAL / RENEWAL LIFECYCLE (wave 99A) ─────────────────────────────────────
//
// What was missing (gap map row 7 (d)): nothing ever ENDED a trial. The paywall
// refused an expired trial at login, but the row stayed 'trialing' forever, no
// one converted a trial that had a card on file, and nobody was told before the
// trial ended or before a renewal charged. This block finishes the loop on the
// survivors: Stripe stays the source of truth for Stripe-linked rows (the
// webhook + the daily reconcile in lib/billing/seat-sync.ts mirror its status);
// this sweep owns only what Stripe cannot see — LOCAL trials (self-serve signup
// creates no Stripe subscription) — plus the reminders, sent through the ONE
// egress (dispatchEmail) with an action-ledger cycle so each goes out once.
// Deterministic code only: no model is in this path (LAW 4), and every state
// change leaves a kernel event + an action-ledger row (LAW 5).

const DAY_MS = 86_400_000

/** Stripe's own customer.subscription.trial_will_end lead time — the sweep matches it. */
const TRIAL_REMINDER_DAYS = 3
/** Renewal notice lead time (auto-renewal notice before the charge): monthly, and annual or longer. The subscriber gets the whole
 *  of it from FIRST DELIVERY (integrator practice ruling 2026-12-30): a notice delivered later than this moves the charge. */
const RENEWAL_REMINDER_DAYS = 7
const ANNUAL_REMINDER_DAYS = 30
/** The send window opens this much before the lead time, so a daily tick delivers with the whole lead still ahead. */
const SEND_MARGIN_DAYS = 2
/** A notice not delivered this close to the charge: platform billing is told. */
const ANNUAL_ESCALATE_DAYS = 3
/** …and this close the charge is HELD. Two days, so the daily sweep has a tick before the charge. */
const ANNUAL_HOLD_DAYS = 2
/** A held renewal whose notice is still undelivered after this long is raised again, once. */
const HOLD_FOLLOW_UP_DAYS = 7
/** B-03 (clearance memo; 02 §4): a renewal that changes the price is announced this long ahead — monthly plans included. A
 *  monthly notice goes out 7 days ahead, so a monthly renewal that changes the price is held until this long after the notice
 *  first reached the subscriber (the release reads the lead from the hold). */
export const PRICE_CHANGE_NOTICE_DAYS = 30
/** The reason renewalChangesTerms gives for a compared, real change (a trial ending or an unreadable comparison is not one). */
const PRICE_OR_TERMS_CHANGE = "the price or terms change"
/** B-02 (clearance memo; 02 §3): the second annual notice is delivered inside this window before the renewal (New York's 15-to-30-
 *  day window, General Obligations Law § 5-903 — whether it reaches a software subscription is unverified; the conservative
 *  reading is followed). It opens a week before the window closes, so a daily tick has seven tries. */
const SECOND_ANNUAL_OPEN_DAYS = 22
const SECOND_ANNUAL_CLOSE_DAYS = 15

export type LifecycleReminderKind = "trial_end" | "renewal"

export interface LifecycleSubRow {
  id: string
  brokerage_id: string
  status: string | null
  trial_end: string | null
  current_period_end: string | null
  cancel_at: string | null
  stripe_subscription_id: string | null
  stripe_customer_id: string | null
  tier_id: string | null
  created_at?: string | null
  current_period_start?: string | null
}

/** PURE: annual or longer, from the row's own period. Null = the row does not say (Stripe is asked). */
function longTermRow(sub: { current_period_start?: string | null; current_period_end: string | null }): boolean | null {
  const a = Date.parse(sub.current_period_start ?? ""), b = Date.parse(sub.current_period_end ?? "")
  return Number.isFinite(a) && Number.isFinite(b) && b > a ? b - a >= 360 * DAY_MS : null
}

/** PURE: the ledger cycle of a reminder — one per (kind, the date it is about). An extended
 *  trial or a new period is a NEW date and therefore a new reminder; the same date never twice. */
export function reminderCycle(kind: LifecycleReminderKind, aboutIso: string): string {
  return `${kind}:${new Date(Date.parse(aboutIso)).toISOString().slice(0, 10)}`
}

/** @proofSeam the lifecycle sweep below is its runtime caller; scripts/billing-access-simulator.ts Layer 1d asserts the windows directly.
 *  PURE: the reminder due for this row right now — or null. `tenantTrialEnd` is the
 *  brokerages.trial_ends_at fallback loadBillingAccess also honors. */
export function planLifecycleReminder(
  sub: Pick<LifecycleSubRow, "status" | "trial_end" | "current_period_end" | "current_period_start" | "cancel_at" | "stripe_subscription_id">,
  now: Date,
  tenantTrialEnd: string | null = null,
  notice: "first" | "second" = "first",
): { kind: LifecycleReminderKind; cycle: string; aboutIso: string } | null {
  const status = normalizeStripeStatus(sub.status)
  // B-02 (02 §3): the SECOND notice of an annual renewal — due while the renewal is SECOND_ANNUAL_OPEN_DAYS to
  // SECOND_ANNUAL_CLOSE_DAYS away, on its own ledger cycle, so it never counts as the first notice's delivery. Null for a plan
  // shorter than a year: its notice already goes before every charge with the plan, the amount and how to cancel. Merged here
  // from planSecondAnnualNotice, its duplicate (legal r3; tombstone below).
  if (notice === "second") {
    if (!longTermRow(sub) || status !== "active" || !sub.stripe_subscription_id || sub.cancel_at || !sub.current_period_end) return null
    const left = Date.parse(sub.current_period_end) - now.getTime()
    if (!Number.isFinite(left) || left <= SECOND_ANNUAL_CLOSE_DAYS * DAY_MS || left > SECOND_ANNUAL_OPEN_DAYS * DAY_MS) return null
    return { kind: "renewal", cycle: secondNoticeCycle(sub.current_period_end), aboutIso: sub.current_period_end }
  }
  if (status === "trialing") {
    const iso = sub.trial_end ?? tenantTrialEnd
    const end = iso ? Date.parse(iso) : NaN
    if (!Number.isFinite(end)) return null
    const left = end - now.getTime()
    return left > 0 && left <= TRIAL_REMINDER_DAYS * DAY_MS ? { kind: "trial_end", cycle: reminderCycle("trial_end", iso!), aboutIso: iso! } : null
  }
  // A renewal only charges on a Stripe-linked subscription that is not set to cancel.
  if (status === "active" && sub.stripe_subscription_id && !sub.cancel_at && sub.current_period_end) {
    const end = Date.parse(sub.current_period_end)
    if (!Number.isFinite(end)) return null
    const left = end - now.getTime()
    return left > 0 && left <= ((longTermRow(sub) ? ANNUAL_REMINDER_DAYS : RENEWAL_REMINDER_DAYS) + SEND_MARGIN_DAYS) * DAY_MS ? { kind: "renewal", cycle: reminderCycle("renewal", sub.current_period_end), aboutIso: sub.current_period_end } : null
  }
  return null
}

// TOMBSTONE (legal r3, repository working rules §1): planSecondAnnualNotice planned the second annual notice beside the reminder
// planner with its own copy of the status, cancel and period rules. Merged onto the SURVIVOR: planLifecycleReminder(…, "second")
// at lib/billing/stripe-subscription-ops.ts:666, which now takes the term from the row like the first notice does.
/** The ledger cycle of an annual renewal's second notice — one per renewal date, whether or not a hold moved the charge. */
const secondNoticeCycle = (renewalIso: string) => `renewal_second:${new Date(Date.parse(renewalIso)).toISOString().slice(0, 10)}`

export type TrialEndAction = "none" | "defer_to_stripe" | "convert" | "expire"

// PURE: what happens to a trial. Stripe-linked → Stripe decides (it charges the card or
// pauses/cancels per its trial settings) and the reconcile mirrors it. A LOCAL trial that
// has ended converts when a payment method is on file, otherwise it is moved to 'paused' —
// Stripe's own state for "trial ended, no payment method" (trial_settings.end_behavior.
// missing_payment_method = pause), refused by the paywall, and NOT 'past_due', which would
// start the dunning ladder's "your payment failed" copy for a payment nobody attempted.
/** @proofSeam the lifecycle sweep below is its runtime caller; scripts/billing-access-simulator.ts Layer 1d asserts the decision matrix directly. */
export function planTrialEnd(i: { trialEnded: boolean; stripeLinked: boolean; hasPaymentMethod: boolean }): TrialEndAction {
  if (!i.trialEnded) return "none"
  if (i.stripeLinked) return "defer_to_stripe"
  return i.hasPaymentMethod ? "convert" : "expire"
}

/** Emit the kernel event for a subscription status transition (webhook, reconcile, sweep). */
export async function emitSubscriptionTransition(t: {
  brokerageId: string
  subscriptionId: string
  from: string | null
  to: string
  source: "webhook" | "reconcile" | "sweep"
  detail?: Record<string, unknown>
}): Promise<{ ok: boolean; error: string | null }> {
  const { emitKernelEvent } = await import("@/lib/kernel/emit")
  const { KernelEvent } = await import("@/lib/kernel/events")
  const converted = normalizeStripeStatus(t.from) === "trialing" && t.to === "active"
  const r = converted
    ? await emitKernelEvent({
        event: KernelEvent.SUBSCRIPTION_TRIAL_CONVERTED, brokerageId: t.brokerageId,
        entityType: "subscription", entityId: t.subscriptionId,
        source: t.source === "webhook" ? "webhook" : "cron",
        metadata: { from: t.from, to: t.to, via: t.source, ...(t.detail ?? {}) },
        dedupeKey: `${t.from}->${t.to}`,
      })
    : await emitKernelEvent({
        event: KernelEvent.SUBSCRIPTION_STATUS_CHANGED, brokerageId: t.brokerageId,
        entityType: "subscription", entityId: t.subscriptionId,
        source: t.source === "webhook" ? "webhook" : "cron",
        metadata: { from: t.from, to: t.to, via: t.source, ...(t.detail ?? {}) },
        dedupeKey: `${t.from}->${t.to}`,
      })
  return { ok: !r.error, error: r.error }
}

/** Does this Stripe customer have a payment method on file? Unconfigured / unlinked → false. */
async function stripeCustomerHasPaymentMethod(customerId: string | null | undefined): Promise<{ ok: boolean; has: boolean; error?: string }> {
  if (!isStripeConfigured() || !customerId) return { ok: true, has: false }
  try {
    const { stripe } = await import("@/lib/stripe")
    const pms = await stripe.paymentMethods.list({ customer: customerId, limit: 1 })
    return { ok: true, has: ((pms as any)?.data ?? []).length > 0 }
  } catch (err: any) { return { ok: false, has: false, error: err?.message ?? String(err) } }
}

/**
 * Convert a LOCAL trial into a Stripe subscription on the tier's price, charging the card on
 * file. Stripe idempotency key = (row, trial end): two sweeps can never create two
 * subscriptions. The webhook (customer.subscription.created) links the new subscription to
 * the existing row through upsertBrokerageSubscription — this op writes nothing locally.
 */
async function stripeConvertTrial(args: {
  customerId: string; priceId: string; brokerageId: string; idempotencyKey: string
  /** wave 141H: the signup coupon (brokerages.billing_metadata.coupon), resolved + Stripe-validated by
   *  lib/billing/discount-codes.ts resolveDiscountForCheckout — applied as Stripe `discounts`, never as
   *  a price this code computed. */
  discounts?: Array<{ promotion_code: string } | { coupon: string }> | null
}): Promise<StripeOpResult & { stripeSubscriptionId?: string }> {
  if (!isStripeConfigured()) return skip()
  try {
    const { stripe } = await import("@/lib/stripe")
    const created = await stripe.subscriptions.create(
      {
        customer: args.customerId, items: [{ price: args.priceId }], metadata: { brokerage_id: args.brokerageId },
        ...(args.discounts && args.discounts.length > 0 ? { discounts: args.discounts } : {}),
      },
      { idempotencyKey: args.idempotencyKey },
    )
    return { applied: true, skipped: false, stripeSubscriptionId: (created as any)?.id }
  } catch (err: any) { return { applied: false, skipped: false, error: err?.message ?? String(err) } }
}

// ─── WHAT STRIPE WILL CHARGE (wave 160 LP2) ──────────────────────────────────
//
// MONEY MUST-PASS: a billing notice never states an amount that is not exactly the one Stripe will charge. The number is
// Stripe's own preview of the next invoice (invoices.createPreview — tax, discounts and credit applied by Stripe), never a
// catalogue price and never arithmetic of ours. Anything that could make the eventual charge differ HOLDS the whole notice
// (no email, an operator alert, the daily sweep retries): a proration or one-off line on the next invoice, tax not finished,
// a non-USD currency, items on different cycles, an unreadable Stripe.
// RULE MOVED BY THE OWNER (2026-12-29: "metered subscriptions should still get an email with the amount"): a metered price no
// longer holds anything. Stripe's preview carries the fixed charges plus the usage recorded so far; the notice states that
// total, the date the usage is counted to, the fixed and usage parts when the lines allow it, and that later usage can change it.

export interface ChargeStripe {
  subscriptions: { retrieve: (id: string, params?: any) => Promise<any> }
  /** list/update: only the release of a held renewal (the draft invoice kept while collection was paused). */
  invoices: { createPreview: (params: any) => Promise<any>; list?: (params: any) => Promise<any>; update?: (id: string, params: any) => Promise<any> }
  customers?: { retrieve: (id: string) => Promise<any> }
}

export type RenewalCharge =
  | { ok: true; planName: string; amountCents: number; currency: "usd"; interval: string; intervalCount: number; nextChargeIso: string; trialing: boolean; discounted: boolean
      /** Set when a price is metered: the amount is as of `asOfIso`. fixed/usage = Stripe's line amounts, null when the lines do not say which is which. */
      metered: null | { asOfIso: string; fixedCents: number | null; usageCents: number | null }
      /** The product's own usage-overage invoice items on this invoice, at Stripe's line amounts. */
      overage: Array<{ label: string; cents: number }> }
  /** noCharge = there is nothing to announce (cancelling, not started, or older than the window) — not an alert. */
  | { ok: false; noCharge: boolean; reason: string }

const holdCharge = (reason: string): RenewalCharge => ({ ok: false, noCharge: false, reason })
const nothingDue = (reason: string): RenewalCharge => ({ ok: false, noCharge: true, reason })

/** PURE: judge the subscription and Stripe's preview of its next invoice. Internal (legal r4b, ALREADY WIRED): called only here,
 *  by fetchRenewalCharge and the open-invoice read the renewal notices and the confirmation use; nothing outside asks for it. */
function judgeRenewalCharge(sub: any, preview: any, asOf: Date = new Date(), overageItems: ReadonlyMap<string, string> = new Map()): RenewalCharge {
  if (sub?.status !== "active" && sub?.status !== "trialing") return nothingDue(`subscription is ${sub?.status ?? "unknown"}`)
  if (sub.cancel_at_period_end || sub.cancel_at) return nothingDue("subscription is set to cancel")
  if (sub.pause_collection) return nothingDue("collection is paused")
  const items: any[] = sub.items?.data ?? []
  if (items.length === 0 || sub.items?.has_more) return holdCharge("subscription items could not all be read")
  const isMetered = (i: any) => (i.price?.recurring?.usage_type ?? "licensed") === "metered"
  const hasMetered = items.some(isMetered)
  const first = items[0]
  const interval = first.price?.recurring?.interval
  const intervalCount = first.price?.recurring?.interval_count ?? 1
  const end = first.current_period_end
  if (!interval || !end || items.some((i) => i.price?.recurring?.interval !== interval || (i.price?.recurring?.interval_count ?? 1) !== intervalCount || i.current_period_end !== end)) {
    return holdCharge("the subscription items do not share one billing cycle")
  }
  const names = items.map((i) => (typeof i.price?.product === "object" ? i.price.product?.name : null))
  if (names.some((n) => typeof n !== "string" || !n)) return holdCharge("Stripe did not return the plan's name")
  if (preview?.currency !== "usd") return holdCharge(`unsupported currency ${preview?.currency ?? "none"}`)
  if (!Number.isInteger(preview.amount_due) || preview.amount_due < 0) return holdCharge("the invoice preview has no amount")
  if (preview.automatic_tax?.enabled && preview.automatic_tax?.status !== "complete") return holdCharge("Stripe has not finished calculating tax")
  const lines: any[] = preview.lines?.data ?? []
  // A metered subscription with nothing used yet may preview no line at all, and $0.
  if ((lines.length === 0 && !(hasMetered && preview.amount_due === 0)) || preview.lines?.has_more) return holdCharge("the invoice preview's lines could not all be read")
  // The product's own overage (lib/billing/ai-overage.ts invoiceItems.create) is a usage charge, stated by name, never a hold
  // (owner ruling on usage charges). Any other one-off line, and any proration, still holds.
  // Recognised by the invoice item's id on ai_overage_invoices; the description is the fallback for an item whose row was not marked.
  const overageName = (l: any): string | null => {
    const d = l.parent?.type === "invoice_item_details" ? l.parent.invoice_item_details : null
    if (!d || d.proration !== false) return null
    const metric = typeof d.invoice_item === "string" ? overageItems.get(d.invoice_item) : undefined
    if (metric !== undefined) return metric === VIDEO_OVERAGE_METRIC ? "video overage" : "AI usage overage"
    return /^AI usage overage — /.test(l.description ?? "") ? "AI usage overage" : /^Video overage — /.test(l.description ?? "") ? "video overage" : null
  }
  const overage = lines.filter((l) => overageName(l) && Number.isInteger(l.amount)).map((l) => ({ label: overageName(l)!, cents: l.amount as number }))
  const planLines = lines.filter((l) => !(overageName(l) && Number.isInteger(l.amount)))
  if (planLines.some((l) => l.parent?.type !== "subscription_item_details" || l.parent.subscription_item_details?.proration !== false)) {
    return holdCharge("the next invoice carries charges beyond the recurring subscription (proration or one-off item)")
  }
  let metered: Extract<RenewalCharge, { ok: true }>["metered"] = null
  if (hasMetered) {
    const kindOf = new Map<string, boolean>(items.filter((i) => typeof i.id === "string").map((i) => [i.id, isMetered(i)]))
    const separable = planLines.every((l) => Number.isInteger(l.amount) && kindOf.has(l.parent.subscription_item_details.subscription_item))
    const sum = (usage: boolean) => planLines.filter((l) => kindOf.get(l.parent.subscription_item_details.subscription_item) === usage).reduce((t: number, l) => t + l.amount, 0)
    metered = { asOfIso: asOf.toISOString(), fixedCents: separable ? sum(false) : null, usageCents: separable ? sum(true) : null }
  }
  return {
    ok: true, metered, overage, planName: [...new Set(names as string[])].join(" + "), amountCents: preview.amount_due, currency: "usd", interval, intervalCount,
    nextChargeIso: new Date(end * 1000).toISOString(), trialing: sub.status === "trialing",
    discounted: (preview.total_discount_amounts ?? []).some((d: any) => (d?.amount ?? 0) > 0),
  }
}

/** This tenant's billed overage invoice items (ai_overage_invoices.stripe_invoice_item_id → metric). Unreadable → empty, and the
 *  description fallback applies. */
async function overageInvoiceItems(svc: any, brokerageId: string): Promise<Map<string, string>> {
  const { data, error } = await svc.from("ai_overage_invoices").select("stripe_invoice_item_id, metric").eq("brokerage_id", brokerageId)
    .not("stripe_invoice_item_id", "is", null).order("created_at", { ascending: false }).limit(100)
  if (error) console.error("[billing] overage items not read:", error.message)
  return new Map(((data ?? []) as Array<{ stripe_invoice_item_id: string; metric: string }>).map((r) => [r.stripe_invoice_item_id, r.metric]))
}

/** Read the charge from the PLATFORM's Stripe account (the tenant paying us). Every failure holds. */
async function readRenewalCharge(stripeSubscriptionId: string, client?: ChargeStripe, createdAfterUnix?: number, asOf?: Date, overageItems?: ReadonlyMap<string, string>): Promise<RenewalCharge> {
  try {
    const stripe: ChargeStripe = client ?? ((await (await import("@/lib/stripe")).getPlatformStripe()) as unknown as ChargeStripe)
    const sub = await stripe.subscriptions.retrieve(stripeSubscriptionId, { expand: ["items.data.price.product"] })
    if (createdAfterUnix !== undefined && !(Number(sub?.created) >= createdAfterUnix)) return nothingDue("subscription started before the confirmation window")
    if (sub?.status !== "active" && sub?.status !== "trialing") return judgeRenewalCharge(sub, null)
    if (sub.cancel_at_period_end || sub.cancel_at) return judgeRenewalCharge(sub, null)
    return judgeRenewalCharge(sub, await stripe.invoices.createPreview({ subscription: stripeSubscriptionId }), asOf, overageItems)
  } catch (err: any) { return holdCharge(`Stripe read failed: ${err?.message ?? String(err)}`) }
}

/** The draft invoice Stripe kept for the renewal dated `renewalIso` (created at the renewal), and any other drafts beside it. */
async function renewalDrafts(stripe: ChargeStripe, stripeSubscriptionId: string, renewalIso: string): Promise<{ held: any[]; others: any[] }> {
  if (!stripe.invoices.list) throw new Error("Stripe invoices cannot be listed")
  const res = await stripe.invoices.list({ subscription: stripeSubscriptionId, status: "draft", limit: 20 })
  if (res?.has_more) throw new Error("more draft invoices than could be read")
  const drafts: any[] = res?.data ?? []
  const forRenewal = (d: any) => Math.abs(Number(d?.created) * 1000 - Date.parse(renewalIso)) <= 3 * DAY_MS
  return { held: drafts.filter(forRenewal), others: drafts.filter((d) => !forRenewal(d)) }
}

/**
 * THE CHARGE OF A HELD RENEWAL, for a notice sent while collection is paused. Before the renewal date it is Stripe's preview;
 * after it, the draft invoice Stripe kept. The date stated is when it can first be collected: the full lead time from now.
 */
async function readHeldCharge(stripeSubscriptionId: string, renewalIso: string, now: Date, client?: ChargeStripe, overageItems?: ReadonlyMap<string, string>, chargeAtIso?: string): Promise<RenewalCharge> {
  try {
    const stripe: ChargeStripe = client ?? ((await (await import("@/lib/stripe")).getPlatformStripe()) as unknown as ChargeStripe)
    const sub = await stripe.subscriptions.retrieve(stripeSubscriptionId, { expand: ["items.data.price.product"] })
    const open = { ...sub, pause_collection: null }
    if ((sub?.status !== "active" && sub?.status !== "trialing") || sub.cancel_at_period_end || sub.cancel_at) return judgeRenewalCharge(open, null)
    let invoice: any
    if (now.getTime() < Date.parse(renewalIso)) invoice = await stripe.invoices.createPreview({ subscription: stripeSubscriptionId })
    else {
      const { held } = await renewalDrafts(stripe, stripeSubscriptionId, renewalIso)
      if (held.length !== 1) return holdCharge(`${held.length} draft invoices for the held renewal; exactly one was expected`)
      invoice = held[0]
    }
    const charge = judgeRenewalCharge(open, invoice, now, overageItems)
    if (!charge.ok) return charge
    const lead = charge.interval === "year" || (charge.interval === "month" && charge.intervalCount >= 12) ? ANNUAL_REMINDER_DAYS : RENEWAL_REMINDER_DAYS
    // A notice sent after the hold's first delivery states the date the release resumes on (first delivery + lead), never a
    // later one counted from today: the charge would come before the date the email gave.
    const chargeAt = chargeAtIso && Number.isFinite(Date.parse(chargeAtIso)) ? Date.parse(chargeAtIso) : now.getTime() + lead * DAY_MS
    return { ...charge, nextChargeIso: new Date(Math.max(Date.parse(renewalIso), chargeAt)).toISOString() }
  } catch (err: any) { return holdCharge(`Stripe read failed: ${err?.message ?? String(err)}`) }
}

export type NoticeKind = "confirmation" | "renewal" | "trial_end"

/**
 * PURE: an instant in the tenant's recorded time zone; with none recorded, the exact time with UTC named. A bare date in the
 * wrong zone can tell a person to cancel after the charge. Internal (legal r4b, ALREADY WIRED): the one date line of every billing
 * notice in this module (charge, cancellation, held renewal, failed payment); no other file formats a notice date.
 */
function noticeWhen(iso: string, zone: string | null): { date: string; deadline: string } {
  const at = new Date(Date.parse(iso))
  const z = zone ?? "UTC"
  const day = at.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: z })
  const time = at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: z, timeZoneName: "short" })
  return { date: zone ? day : `${day} at ${time}`, deadline: `${day} at ${time}` }
}

/** The brokerage's RECORDED zone (global_settings.timezone, NULL = not chosen, m841). `locations` records no zone, and a state
 *  is not a zone, so neither is guessed from. Unreadable or unusable → null → the email names UTC. */
async function recordedTimeZone(svc: any, brokerageId: string): Promise<string | null> {
  const { data, error } = await svc.from("global_settings").select("timezone").eq("brokerage_id", brokerageId).maybeSingle()
  const zone = error ? null : ((data as { timezone?: string | null } | null)?.timezone ?? null)
  if (!zone) return null
  try { new Intl.DateTimeFormat("en-US", { timeZone: zone }); return zone } catch { return null }
}

function frequencyWords(interval: string, count: number): string {
  if (count === 1) return interval === "month" ? "monthly" : interval === "year" ? "annually" : `every ${interval}`
  return `every ${count} ${interval}s`
}

/** PURE: the billing notices that state a charge. `billingUrl` is the page that holds "Cancel subscription"
 *  (app/settings/billing → app/actions/billing.ts cancelSubscription, cancel at period end). `opts.askThese` is set for a
 *  recipient who cannot open it: the email then names the people who can. Internal (legal r4b, ALREADY WIRED): composed only by
 *  sendSubscriptionConfirmation (the webhook and the daily sweep) and sendSubscriptionReminder (the renewal planner's send). */
function chargeNoticeEmail(
  kind: NoticeKind,
  brokerageName: string,
  c: Extract<RenewalCharge, { ok: true }>,
  billingUrl: string,
  /** movedFrom: the renewal date of a HELD charge; c.nextChargeIso is then the earliest date it can be collected. */
  opts: { zone?: string | null; askThese?: string[]; askSupport?: boolean; movedFrom?: string } = {},
): { subject: string; lines: string[] } {
  const { date, deadline } = noticeWhen(c.nextChargeIso, opts.zone ?? null)
  const usd = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${c.currency.toUpperCase()}`
  const amount = usd(c.amountCents)
  const movedFrom = opts.movedFrom ? noticeWhen(opts.movedFrom, opts.zone ?? null).date : null
  const charged = movedFrom ? "renewal charge" : c.trialing ? "first charge" : "next renewal charge"
  const m = c.metered
  const overageCents = c.overage.reduce((t, o) => t + o.cents, 0)
  const overageLines = c.overage.map((o) => `Includes ${o.label} from the last period: ${usd(o.cents)}`)
  const amountLines = !m ? [`Amount of the ${charged}: ${amount}`, ...overageLines] : [
    `Amount based on usage through ${noticeWhen(m.asOfIso, opts.zone ?? null).deadline}: ${amount}`,
    ...(m.fixedCents !== null && m.usageCents !== null ? [
      `Fixed recurring portion: ${usd(m.fixedCents)}`,
      `Usage recorded so far: ${usd(m.usageCents)}`,
      ...(m.fixedCents + m.usageCents + overageCents !== c.amountCents ? ["The fixed and usage figures are before tax, discounts and credits; the amount above includes them."] : []),
    ] : []),
    ...overageLines,
    `Usage until the billing period ends can change the final total of the ${charged}.`,
  ]
  const subject = movedFrom ? `Your ${brokerageName} renewal charge is moved to ${date}`
    : kind === "confirmation" ? `Your ${brokerageName} subscription confirmation`
    : kind === "trial_end" ? `Your ${brokerageName} trial ends on ${date}`
    : `Your ${brokerageName} subscription renews on ${date}`
  const ends = movedFrom ? "This renewal is then not charged." : "The subscription then ends at the close of the period already paid and does not renew."
  const how = opts.askSupport
    ? `To cancel before ${deadline}: no sign-in on this account can cancel online yet. Contact VIPAgents.ai support before then and we will cancel it. ${ends}`
    : opts.askThese?.length
    ? `To cancel online before ${deadline}: your sign-in cannot cancel this subscription. Ask one of these people, who can, at ${billingUrl}: ${opts.askThese.join(", ")}. ${ends}`
    : `To cancel online before ${deadline}: sign in at ${billingUrl} and choose "Cancel subscription". ${ends}`
  const lines = [
    movedFrom ? `The subscription for ${brokerageName} renews automatically on ${movedFrom}. This notice reaches you late, so the charge is moved: it will not be taken before ${date}. Your service continues in the meantime.`
      : kind === "confirmation" ? `This confirms the subscription for ${brokerageName}.`
      : kind === "trial_end" ? `The free trial for ${brokerageName} ends on ${date}. If no payment method is on file, nothing is charged and access pauses when the trial ends; nothing is deleted.`
      : `The subscription for ${brokerageName} renews automatically on ${date}.`,
    `Plan: ${c.planName}`,
    ...amountLines,
    `Billing frequency: ${frequencyWords(c.interval, c.intervalCount)}`,
    movedFrom ? `Charge date: on or after ${date}` : `${c.trialing ? "First charge date" : "Next renewal date"}: ${date}`,
    ...(c.discounted ? ["This amount includes a discount. Later charges may be higher when the discount ends."] : []),
    m ? "If the plan or seats change, the amount changes." : "Usage charges above your plan's included amounts, if any, are billed in addition to this amount. If the plan or seats change, the amount changes.",
    "The subscription renews automatically until it is canceled.",
    how,
  ]
  return { subject, lines }
}

/** A billing notice was HELD (no exact charge, or nobody who could act on it): one escalated self_heal_events row per (kind,
 *  subscription, cycle) — the exception centre and the platform continuity board read it — plus one bell to platform staff.
 *  The daily sweep retries the notice. */
/** A held billing email: a lifecycle notice, or the failed-payment notice (legal r4, P2.6), which states no planned charge. */
type HeldNoticeKind = NoticeKind | "payment_failed"
const heldSubject = (kind: HeldNoticeKind, subscriptionId: string, cycle: string) => `billing:notice_held:${kind}:${subscriptionId}:${cycle}`

/**
 * ONE ITEM, ONE BELL, however many ticks ask (wave 160 LP2 r8). The dedupe key is the action ledger's unique idempotency key on
 * the subject (subscription, stage, period), so two concurrent ticks give one row and one bell. When the ledger itself refuses,
 * the exception-centre row is the only record. When BOTH refuse, nothing is recorded: platform staff are rung directly and the
 * answer is "could_not_escalate", never "known".
 */
async function raiseOnce(
  svc: any,
  args: { brokerageId: string; subjectType: "subscription" | "brokerage"; subjectId: string; subject: string; detail: Record<string, unknown>; title: string; body: string },
  notify?: (svc: any, n: any) => Promise<number>,
): Promise<"told" | "nobody" | "known" | "could_not_escalate"> {
  const prior = async () => svc.from("self_heal_events").select("id").eq("brokerage_id", args.brokerageId).eq("subject", args.subject).eq("outcome", "escalated").limit(1)
  const file = async (): Promise<boolean> => {
    const { error } = await svc.from("self_heal_events").insert({ brokerage_id: args.brokerageId, domain: "data_flow", subject: args.subject, action: "none", outcome: "escalated", detail: args.detail })
    if (error) console.error("[billing] exception not recorded:", error.message)
    return !error
  }
  const ring = async (): Promise<boolean> => {
    try {
      const send = notify ?? (await import("@/lib/notifications/platform-staff")).notifyPlatformStaff
      return (await send(svc, { type: "billing_alert", title: args.title, priority: "high", entityType: "brokerage", entityId: args.brokerageId, body: args.body })) > 0
    } catch (err) { console.error("[billing] platform staff not told:", (err as Error)?.message); return false }
  }
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  return withActionLedger<"told" | "nobody" | "known" | "could_not_escalate">(
    { brokerageId: args.brokerageId, action: "billing.notice.escalate", actor: { type: "system" }, subject: { type: args.subjectType, id: args.subjectId },
      reasonCode: "COMPLIANCE_NOTICE", reasonDetail: args.title, cycle: args.subject, systemSource: "billing_lifecycle", detail: args.detail },
    async () => {
      const seen = await prior()
      if (seen.error) console.error("[billing] exception read refused:", seen.error.message)
      else if ((seen.data ?? []).length > 0) return "known"
      const filed = await file()
      const rang = await ring()
      return filed || rang ? "told" : "nobody"
    },
    {
      settle: (o) => ({ status: o === "nobody" ? "failed" : "executed", outcome: o, error: o === "nobody" ? "neither the exception centre nor a bell took it" : null }),
      replay: async (claim) => {
        if (claim.kind !== "refused") return "known"
        const seen = await prior()
        if (!seen.error && (seen.data ?? []).length > 0) return "known"
        const filed = await file()
        const rang = await ring()
        return !filed ? "could_not_escalate" : rang ? "told" : "nobody"
      },
    },
    { client: svc },
  )
}

async function alertHeldNotice(
  svc: any,
  args: { brokerageId: string; subscriptionId: string; kind: HeldNoticeKind; cycle: string; reason: string; sentAnyway?: boolean },
  notify?: (svc: any, n: any) => Promise<number>,
): Promise<void> {
  await raiseOnce(svc, {
    brokerageId: args.brokerageId, subjectType: "subscription", subjectId: args.subscriptionId,
    subject: heldSubject(args.kind, args.subscriptionId, args.sentAnyway ? `${args.cycle}:no-canceller` : args.cycle),
    detail: { flow: "billing_notice_held", kind: args.kind, subscription: args.subscriptionId, reason: args.reason },
    title: args.sentAnyway ? "A tenant has no one who can cancel online" : `Subscription ${args.kind.replace("_", " ")} email held`,
    body: `Tenant ${args.brokerageId}: the ${args.kind.replace("_", " ")} email ${args.sentAnyway ? "was sent." : "was not sent."} ${args.reason}`,
  }, notify)
}

/** A record could not be read, so nothing was decided or sent: one "could not check" item a day and a bell. With no tenant
 *  known (the read of every subscription was refused) the row is anchored on a platform staff member's own tenant, the same
 *  delivery key their bell uses. */
async function alertCouldNotCheck(svc: any, what: string, reason: string, now: Date, notify?: (svc: any, n: any) => Promise<number>, tenantId?: string): Promise<void> {
  const title = "Billing could not check: nothing was sent or held"
  const body = `COULD NOT CHECK (${what}): ${reason}. Billing emails and renewal holds that depend on it did not run; check them by hand before the next charge.`
  let anchor = tenantId ?? null
  if (!anchor) {
    const { PLATFORM_STAFF_ROLES } = await import("@/lib/platform/platform-staff-roster")
    const { data, error } = await svc.from("users").select("brokerage_id").in("platform_role", [...PLATFORM_STAFF_ROLES]).not("brokerage_id", "is", null).limit(1)
    if (error) console.error("[billing] platform anchor not read:", error.message)
    anchor = (data as Array<{ brokerage_id: string }> | null)?.[0]?.brokerage_id ?? null
  }
  if (anchor) {
    await raiseOnce(svc, { brokerageId: anchor, subjectType: "brokerage", subjectId: anchor, subject: `billing:could_not_check:${what}:${now.toISOString().slice(0, 10)}`, detail: { flow: "billing_could_not_check", what, reason }, title, body }, notify)
    return
  }
  try {
    const send = notify ?? (await import("@/lib/notifications/platform-staff")).notifyPlatformStaff
    await send(svc, { type: "billing_alert", title, priority: "high", entityType: null, entityId: null, body })
  } catch (err) { console.error("[billing] platform staff not told:", (err as Error)?.message) }
}

export interface ChargeNoticeDeps {
  send?: (p: any) => Promise<{ success: boolean; providerKey?: string; error?: string }>
  /** Stripe seam (default: the platform's account). */
  stripe?: ChargeStripe
  notifyStaff?: (svc: any, n: any) => Promise<number>
  /** The clock (default: now) — tells an end already reached from one still ahead. */
  now?: Date
}

interface Recipient { id: string; email: string; canCancel: boolean; billingContact?: boolean }

/** The billing contact on the tenant's Stripe customer (platform account). Null when there is none or it cannot be read. */
async function stripeBillingContact(svc: any, sub: Pick<LifecycleSubRow, "id" | "brokerage_id">, client?: ChargeStripe): Promise<string | null> {
  const { data, error } = await svc.from("subscriptions").select("stripe_customer_id").eq("id", sub.id).eq("brokerage_id", sub.brokerage_id).maybeSingle()
  const customerId = error ? null : ((data as { stripe_customer_id?: string | null } | null)?.stripe_customer_id ?? null)
  if (!customerId) return null
  try {
    const stripe: ChargeStripe = client ?? ((await (await import("@/lib/stripe")).getPlatformStripe()) as unknown as ChargeStripe)
    const c = await stripe.customers?.retrieve(customerId)
    return c && !c.deleted && typeof c.email === "string" && c.email.includes("@") ? c.email : null
  } catch (err) {
    console.error("[billing] billing contact not read:", (err as Error)?.message)
    return null
  }
}

/**
 * WHO IS TOLD ABOUT THE TENANT'S CHARGE: the owner of record first (always, however large the tenant), then the finance tier
 * oldest first. Each is marked with whether they can cancel online (assertSubscriptionCancelReach). A stand-in "oldest seat"
 * is taken as owner only in a solo tenant — elsewhere it could be any agent. A refused read is an error, never "nobody".
 */
async function billingNoticeAudience(svc: any, sub: Pick<LifecycleSubRow, "id" | "brokerage_id">, stripe?: ChargeStripe): Promise<{ people: Recipient[]; name: string; error: string | null }> {
  const brokerageId = sub.brokerage_id
  const { BROKERAGE_FINANCE_ADMIN_USER_TYPES, TENANT_ADMIN_USER_TYPES } = await import("@/lib/auth/resolve-user-role")
  const { resolveOwnerOfRecordSeat } = await import("@/lib/kernel/resolve-user-office")
  const { assertSubscriptionCancelReach } = await import("@/lib/auth/agent-work-oversight")
  type Seat = { id: string; email: string | null; user_type: string | null; deleted_at?: string | null }
  const [{ data: brk, error: bErr }, { data: finance, error: fErr }] = await Promise.all([
    svc.from("brokerages").select("name, plan_tier, billing_metadata").eq("id", brokerageId).maybeSingle(),
    svc.from("users").select("id, email, user_type, deleted_at").eq("brokerage_id", brokerageId)
      .in("user_type", [...BROKERAGE_FINANCE_ADMIN_USER_TYPES]).not("email", "is", null)
      .order("created_at", { ascending: true }).order("id", { ascending: true }).limit(50),
  ])
  const name = (brk as { name?: string } | null)?.name || "your brokerage"
  if (bErr || fErr) return { people: [], name, error: `recipients could not be read: ${(bErr ?? fErr)!.message}` }
  const b = brk as { plan_tier?: string | null; billing_metadata?: unknown } | null
  const owner = await resolveOwnerOfRecordSeat<Seat>(svc, brokerageId, { roster: ["agent", ...TENANT_ADMIN_USER_TYPES], columns: "id, email, user_type, deleted_at", billingMetadata: b?.billing_metadata ?? null })
  if (!owner.ok) return { people: [], name, error: owner.error }
  const seats: Seat[] = [
    ...(owner.seat && (owner.basis === "owner_of_record" || b?.plan_tier === "solo_agent") ? [owner.seat] : []),
    ...((finance ?? []) as Seat[]),
  ]
  const people: Recipient[] = []
  for (const s of seats) {
    if (!s.email || s.deleted_at || people.some((p) => p.id === s.id)) continue
    const reach = await assertSubscriptionCancelReach(svc, { userId: s.id, brokerageId, userType: s.user_type })
    if (!reach.ok && reach.unreadable) return { people: [], name, error: reach.error }
    people.push({ id: s.id, email: s.email, canCancel: reach.ok })
  }
  // No owner of record → the billing contact on the Stripe customer too, so the email still goes out.
  if (owner.basis !== "owner_of_record") {
    const email = await stripeBillingContact(svc, sub, stripe)
    if (email && !people.some((p) => p.email.toLowerCase() === email.toLowerCase())) people.push({ id: "billing_contact", email, canCancel: false, billingContact: true })
  }
  return { people, name, error: null }
}

/** The ledger keys already EXECUTED for this subscription's notices: who has already been told. */
async function executedNoticeKeys(svc: any, sub: Pick<LifecycleSubRow, "id" | "brokerage_id">): Promise<{ all: string[]; executed: string[]; at: Array<{ key: string; ms: number }>; error: string | null }> {
  const { data, error } = await svc.from("agent_action_ledger").select("idempotency_key, status, settled_at, created_at, action")
    .eq("brokerage_id", sub.brokerage_id).eq("subject_type", "subscription").eq("subject_id", sub.id)
  // Only the sends: this loop's own billing.* rows (hold, resume, escalation) name the same cycle and are not a delivery.
  const rows = ((data ?? []) as Array<{ idempotency_key: string | null; status: string | null; settled_at?: string | null; created_at?: string | null; action?: string | null }>).filter((r) => !r.action?.startsWith("billing."))
  return {
    all: rows.map((r) => r.idempotency_key ?? ""),
    executed: rows.filter((r) => r.status === "executed").map((r) => r.idempotency_key ?? ""),
    at: rows.filter((r) => r.status === "executed").map((r) => ({ key: r.idempotency_key ?? "", ms: Date.parse(r.settled_at ?? r.created_at ?? "") })),
    error: error ? error.message : null,
  }
}
/** When a notice of this cycle FIRST reached anyone (the send ledger). Null = none delivered, or the ledger does not say when. */
const firstDelivery = (at: Array<{ key: string; ms: number }>, cycle: string): number | null => {
  const times = at.filter((r) => r.key.includes(`:${cycle}:`) && Number.isFinite(r.ms)).map((r) => r.ms)
  return times.length ? Math.min(...times) : null
}
const told = (executed: string[], cycle: string, userId: string) => executed.some((k) => k.endsWith(`:${cycle}:${userId}`))

/** One billing notice per person, sent from the PLATFORM's billing sender through dispatchEmail; `cycle:userId` on the
 *  subscription in the action ledger is the once-only guarantee. */
async function sendBillingNotice(
  svc: any,
  sub: Pick<LifecycleSubRow, "id" | "brokerage_id">,
  people: Recipient[],
  compose: (r: Recipient) => { subject: string; lines: string[] },
  msg: { cycle: string; detail: string },
  send?: ChargeNoticeDeps["send"],
): Promise<{ attempted: number; sent: number }> {
  const { resolveOutboundSender } = await import("@/lib/providers/outbound-sender")
  const from = (await resolveOutboundSender(svc, null))?.email
  const deliver = send ?? (async (p: any) => (await import("@/lib/providers/dispatch")).dispatchEmail(p))
  const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  let attempted = 0, sent = 0
  for (const a of people) {
    attempted += 1
    const m = compose(a)
    const r = await deliver({
      brokerageId: sub.brokerage_id, from, to: a.email, subject: m.subject,
      html: m.lines.map((l) => `<p>${esc(l)}</p>`).join(""), text: m.lines.join("\n\n"),
      systemSource: "billing_lifecycle", channelPurpose: "transactional",
      ledger: { subject: { type: "subscription", id: sub.id }, reasonCode: "COMPLIANCE_NOTICE", reasonDetail: msg.detail, cycle: `${msg.cycle}:${a.id}` },
    })
    if (r.success) sent += 1
  }
  return { attempted, sent }
}

async function billingPageUrl(path: string): Promise<string | null> {
  const origin = (await import("@/lib/platform/site-url")).siteUrl()
  return origin ? `${origin}${path}` : null
}

const cancelWords = (p: Recipient, askThese: string[]) => (p.canCancel ? {} : askThese.length ? { askThese } : { askSupport: true })

/** Sent to the billing contact with nobody able to cancel online: staff are told too, to record the owner of record. */
const alertNobodyCanCancel = (svc: any, sub: Pick<LifecycleSubRow, "id" | "brokerage_id">, kind: NoticeKind, cycle: string, people: Recipient[], notify?: (svc: any, n: any) => Promise<number>) =>
  people.some((p) => p.canCancel) ? Promise.resolve() : alertHeldNotice(svc, { brokerageId: sub.brokerage_id, subscriptionId: sub.id, kind, cycle, reason: "Sent to the Stripe billing contact only: no seat can cancel online. Record the owner of record.", sentAnyway: true }, notify)

const NOBODY_CAN_CANCEL = "No recipient can cancel online (no owner of record and no finance seat with the reach)."

/** A subscription started longer ago than this gets no confirmation — the sweep's retry window. */
const CONFIRMATION_WINDOW_DAYS = 35

/** `sent` = handed to the send door now; `replayed` = already on the ledger as delivered, not asked again. */
export interface NoticeResult { attempted: number; sent: number; replayed: number; held: string | null; error: string | null; nothingDue?: boolean; unchecked?: string }
const notice = (over: Partial<NoticeResult> = {}): NoticeResult => ({ attempted: 0, sent: 0, replayed: 0, held: null, error: null, ...over })
/** Refused: a record this notice depends on could not be read. */
const unread = (what: "send ledger" | "held notices" | "recipients", error: string): NoticeResult => notice({ error, unchecked: what })

/**
 * THE SUBSCRIPTION CONFIRMATION (wave 160 LP2): once per Stripe subscription, after Stripe says it is active or trialing.
 * Called by the billing webhook as soon as the row is linked and by the daily sweep, which is the retry. The window and the
 * ledger are read BEFORE Stripe: a row older than the window with nothing held or attempted costs no Stripe call.
 */
export async function sendSubscriptionConfirmation(
  svc: any,
  sub: Pick<LifecycleSubRow, "id" | "brokerage_id" | "stripe_subscription_id" | "created_at">,
  deps: ChargeNoticeDeps & { now?: Date } = {},
): Promise<NoticeResult> {
  const stripeId = sub.stripe_subscription_id
  if (!stripeId) return notice()
  const cycle = `confirmation:${stripeId}`
  const createdAfterMs = (deps.now ?? new Date()).getTime() - CONFIRMATION_WINDOW_DAYS * 86_400_000
  const keys = await executedNoticeKeys(svc, sub)
  if (keys.error) return unread("send ledger", `the send ledger could not be read: ${keys.error}`)
  if (sub.created_at && Date.parse(sub.created_at) < createdAfterMs && !keys.all.some((k) => k.includes(`:${cycle}:`))) {
    const { data: held, error } = await svc.from("self_heal_events").select("id")
      .eq("brokerage_id", sub.brokerage_id).eq("subject", heldSubject("confirmation", sub.id, stripeId)).limit(1)
    if (error) return unread("held notices", `held notices could not be read: ${error.message}`)
    if (!(held ?? []).length) return notice()
  }
  const who = await billingNoticeAudience(svc, sub, deps.stripe)
  if (who.error) return unread("recipients", who.error)
  const pending = who.people.filter((p) => !told(keys.executed, cycle, p.id))
  const replayed = who.people.length - pending.length
  if (who.people.length > 0 && pending.length === 0) return notice({ replayed })
  const charge = await readRenewalCharge(stripeId, deps.stripe, Math.floor(createdAfterMs / 1000), deps.now, await overageInvoiceItems(svc, sub.brokerage_id))
  if (!charge.ok && charge.noCharge) return notice({ replayed })
  const billingUrl = await billingPageUrl("/settings/billing")
  const reason = !charge.ok ? charge.reason
    : !billingUrl ? "no public origin (NEXT_PUBLIC_APP_URL) for the cancel link"
    : !who.people.some((p) => p.canCancel || p.billingContact) ? NOBODY_CAN_CANCEL : null
  if (reason || !charge.ok) {
    // Someone was already confirmed → today's unreadable amount is nobody's problem.
    if (keys.executed.some((k) => k.includes(`:${cycle}:`))) return notice({ replayed })
    await alertHeldNotice(svc, { brokerageId: sub.brokerage_id, subscriptionId: sub.id, kind: "confirmation", cycle: stripeId, reason: reason! }, deps.notifyStaff)
    return notice({ held: reason })
  }
  const zone = await recordedTimeZone(svc, sub.brokerage_id)
  const askThese = who.people.filter((p) => p.canCancel).map((p) => p.email)
  await alertNobodyCanCancel(svc, sub, "confirmation", stripeId, who.people, deps.notifyStaff)
  const r = await sendBillingNotice(svc, sub, pending, (p) => chargeNoticeEmail("confirmation", who.name, charge, billingUrl!, { zone, ...cancelWords(p, askThese) }), { cycle, detail: "subscription confirmation" }, deps.send)
  return notice({ ...r, replayed })
}

/**
 * THE CANCELLATION CONFIRMATION (02 §5 "We confirm every cancellation by email"), on the billing rail: once per subscription and
 * end date, to the people who answer for the charge. It states that nothing more is charged, the date access ends in the
 * brokerage's recorded zone, and that cancelling deletes nothing (OI-W160-6). Not sent → platform billing is told; the
 * cancellation itself stands either way.
 *
 * @proofSeam scripts/wave160-lp2-guard.ts 9t-6g / 9t-6h drive it in memory; app/actions/billing.ts cancelSubscription is its caller.
 */
export async function sendCancellationConfirmation(
  svc: any,
  sub: Pick<LifecycleSubRow, "id" | "brokerage_id">,
  endsAtIso: string | null,
  deps: ChargeNoticeDeps = {},
): Promise<NoticeResult> {
  const ends = Date.parse(String(endsAtIso ?? ""))
  const cycle = `cancellation:${Number.isFinite(ends) ? new Date(ends).toISOString().slice(0, 10) : "undated"}`
  const keys = await executedNoticeKeys(svc, sub)
  if (keys.error) return unread("send ledger", `the send ledger could not be read: ${keys.error}`)
  const who = await billingNoticeAudience(svc, sub, deps.stripe)
  if (who.error) return unread("recipients", who.error)
  const pending = who.people.filter((p) => !told(keys.executed, cycle, p.id))
  const replayed = who.people.length - pending.length
  if (who.people.length > 0 && pending.length === 0) return notice({ replayed })
  const billingUrl = await billingPageUrl("/settings/billing")
  const reason = !Number.isFinite(ends) ? "the date the service ends is not recorded" : who.people.length === 0 ? "No recipient: no owner of record or finance seat with an email." : null
  if (reason) {
    await alertHeldNotice(svc, { brokerageId: sub.brokerage_id, subscriptionId: sub.id, kind: "confirmation", cycle, reason: `cancellation confirmation: ${reason}` }, deps.notifyStaff)
    return notice({ held: reason, error: `cancellation confirmation held: ${reason}` })
  }
  const zone = await recordedTimeZone(svc, sub.brokerage_id)
  const { date } = noticeWhen(new Date(ends).toISOString(), zone)
  // An end already reached (an immediate cancel) is said as past; a later end as the access the person keeps.
  const ended = ends <= (deps.now ?? new Date()).getTime()
  const r = await sendBillingNotice(svc, sub, pending, () => ({
    subject: `Your ${who.name} subscription is canceled`,
    lines: [
      `Your ${who.name} subscription is canceled. It will not renew, and nothing more will be charged for it.`,
      ended ? `Your access ended on ${date}.` : `You keep access until ${date}.`,
      "Canceling deletes nothing: your records are kept, protected as before, and you can ask for an export or for deletion at any time.",
      ...(billingUrl ? [`To subscribe again, or to see your invoices: ${billingUrl}`] : []),
    ],
  }), { cycle, detail: "cancellation confirmation" }, deps.send)
  if (r.sent === 0) await alertHeldNotice(svc, { brokerageId: sub.brokerage_id, subscriptionId: sub.id, kind: "confirmation", cycle, reason: "cancellation confirmation: no send succeeded" }, deps.notifyStaff)
  return notice({ ...r, replayed })
}

/**
 * Send one lifecycle reminder to the people who answer for the tenant's charge (billingNoticeAudience) through dispatchEmail.
 * Each recipient's send carries the ledger cycle `${cycle}:${userId}` on subject = the subscription, so it is at-most-once per
 * cycle no matter how many sweeps or webhook deliveries ask. systemSource 'billing_lifecycle' is a BILLING_NOTICE_SOURCE — it
 * reaches a lapsed tenant (that is its job).
 *
 * A reminder for a Stripe subscription (renewal or trial end) states the charge, so it reads Stripe first and HOLDS when it
 * cannot (MONEY MUST-PASS above). A trial with no Stripe subscription has nothing to charge and states no amount.
 */
export async function sendSubscriptionReminder(
  svc: any,
  sub: Pick<LifecycleSubRow, "id" | "brokerage_id"> & { stripe_subscription_id?: string | null },
  plan: { kind: LifecycleReminderKind; cycle: string; aboutIso: string; held?: { now: Date; chargeAtIso?: string } },
  deps?: ChargeNoticeDeps & {
    /** Kernel-event seam (default: emitKernelEvent). */
    emit?: (e: { event: string; brokerageId: string; entityType: string; entityId: string; source: "cron"; metadata: Record<string, unknown>; dedupeKey: string; dedupeWindowSec: number }) => Promise<unknown>
  },
): Promise<NoticeResult> {
  const kind: NoticeKind = plan.kind === "renewal" ? "renewal" : "trial_end"
  const who = await billingNoticeAudience(svc, sub, deps?.stripe)
  if (who.error) return unread("recipients", who.error)
  const keys = await executedNoticeKeys(svc, sub)
  if (keys.error) return unread("send ledger", `the send ledger could not be read: ${keys.error}`)
  const pending = who.people.filter((p) => !told(keys.executed, plan.cycle, p.id))
  const replayed = who.people.length - pending.length
  if (who.people.length > 0 && pending.length === 0) return notice({ replayed })
  let charge: RenewalCharge | null = null
  if (kind === "renewal" || sub.stripe_subscription_id) {
    const overage = sub.stripe_subscription_id ? await overageInvoiceItems(svc, sub.brokerage_id) : new Map<string, string>()
    charge = !sub.stripe_subscription_id ? holdCharge("no Stripe subscription on the row")
      : plan.held ? await readHeldCharge(sub.stripe_subscription_id, plan.aboutIso, plan.held.now, deps?.stripe, overage, plan.held.chargeAtIso)
      : await readRenewalCharge(sub.stripe_subscription_id, deps?.stripe, undefined, undefined, overage)
    if (!charge.ok && charge.noCharge) return notice({ replayed, nothingDue: true })
  }
  const billingUrl = await billingPageUrl(charge ? "/settings/billing" : "/dashboard/admin/billing")
  const reason = charge && !charge.ok ? charge.reason
    : charge && !billingUrl ? "no public origin (NEXT_PUBLIC_APP_URL) for the cancel link"
    : charge && !who.people.some((p) => p.canCancel || p.billingContact) ? NOBODY_CAN_CANCEL
    : who.people.length === 0 ? "No recipient: no owner of record or finance seat with an email." : null
  if (reason) {
    await alertHeldNotice(svc, { brokerageId: sub.brokerage_id, subscriptionId: sub.id, kind, cycle: plan.cycle, reason }, deps?.notifyStaff)
    return notice({ held: reason, error: `${kind === "renewal" ? "renewal" : "trial"} reminder held: ${reason}` })
  }
  const zone = await recordedTimeZone(svc, sub.brokerage_id)
  const { date } = noticeWhen(plan.aboutIso, zone)
  const askThese = who.people.filter((p) => p.canCancel).map((p) => p.email)
  const compose = (p: Recipient) => charge?.ok
    ? chargeNoticeEmail(kind, who.name, charge, billingUrl!, { zone, ...cancelWords(p, askThese), ...(plan.held ? { movedFrom: plan.aboutIso } : {}) })
    : {
        subject: `Your ${who.name} trial ends on ${date}`,
        lines: [`Your free trial for ${who.name} ends on ${date}. If a payment method is on file, your plan continues automatically. If not, access pauses when the trial ends — nothing is deleted, and adding a payment method restores it. Manage billing: ${billingUrl ?? "/dashboard/admin/billing"}`],
      }
  // The action ledger (idempotency key per recipient + cycle) is the once-only guarantee, and the event below is deduped on the
  // cycle for 7 days — longer than either reminder window.
  if (charge) await alertNobodyCanCancel(svc, sub, kind, plan.cycle, who.people, deps?.notifyStaff)
  const { attempted, sent } = await sendBillingNotice(svc, sub, pending, compose, { cycle: plan.cycle, detail: `${plan.kind} reminder` }, deps?.send)
  if (sent > 0) {
    const { KernelEvent } = await import("@/lib/kernel/events")
    const emit = deps?.emit ?? (async (e: Parameters<NonNullable<NonNullable<typeof deps>["emit"]>>[0]) => (await import("@/lib/kernel/emit")).emitKernelEvent(e))
    await emit({
      event: KernelEvent.SUBSCRIPTION_REMINDER_SENT, brokerageId: sub.brokerage_id,
      entityType: "subscription", entityId: sub.id, source: "cron",
      metadata: { kind: plan.kind, cycle: plan.cycle, about: plan.aboutIso, recipients: sent },
      dedupeKey: plan.cycle, dedupeWindowSec: 7 * 86_400,
    })
  }
  return notice({ attempted, sent, replayed })
}

/**
 * DOES THIS MONTHLY RENEWAL CHANGE ANYTHING (OI-W160-14)? Stripe's next invoice against the last one it was paid for: each
 * subscription line's price, and for licensed lines the amount after line discounts (usage varies and is not a change). A trial,
 * a different price, quantity or discount → the reason. Anything that cannot be compared is a reason too: fail closed.
 */
async function renewalChangesTerms(stripeId: string, client?: ChargeStripe): Promise<string | null> {
  try {
    const stripe: ChargeStripe = client ?? ((await (await import("@/lib/stripe")).getPlatformStripe()) as unknown as ChargeStripe)
    const sub = await stripe.subscriptions.retrieve(stripeId, { expand: ["items.data.price.product"] })
    if (sub?.status === "trialing") return "the renewal ends a trial"
    const metered = new Set((sub?.items?.data ?? []).filter((i: any) => i.price?.recurring?.usage_type === "metered").map((i: any) => i.id))
    const terms = (invoice: any): string | null => {
      if (!invoice?.lines?.data || invoice.lines.has_more) return null
      const out: string[] = []
      for (const l of invoice.lines.data as any[]) {
        const d = l.parent?.subscription_item_details
        if (l.parent?.type !== "subscription_item_details" || d?.proration) continue
        if (!Number.isInteger(l.amount)) return null
        const net = l.amount - (l.discount_amounts ?? []).reduce((t: number, x: any) => t + (x?.amount ?? 0), 0)
        out.push(`${l.pricing?.price_details?.price ?? d.subscription_item}:${metered.has(d.subscription_item) ? "usage" : net}`)
      }
      return out.length ? out.sort().join("|") : null
    }
    if (!stripe.invoices.list) return "the last charge could not be read"
    const paid: any[] = (await stripe.invoices.list({ subscription: stripeId, status: "paid", limit: 5 }))?.data ?? []
    const before = paid.map(terms).find((t) => t !== null)
    const next = terms(await stripe.invoices.createPreview({ subscription: stripeId }))
    if (!before || !next) return "the renewal could not be compared with the last charge"
    return before === next ? null : "the price or terms change"
  } catch (err) { return `the renewal could not be compared with the last charge (${(err as Error)?.message})` }
}

/** THE RECEIPT of a renewal that was charged: Stripe's own paid amount, once per invoice, on the billing rail. */
export async function sendPaymentReceipt(
  svc: any,
  sub: Pick<LifecycleSubRow, "id" | "brokerage_id">,
  invoice: { id: string; amount_paid: number; currency: string },
  deps: ChargeNoticeDeps = {},
): Promise<NoticeResult> {
  if (invoice.currency !== "usd" || !(invoice.amount_paid > 0)) return notice()
  const who = await billingNoticeAudience(svc, sub, deps.stripe)
  if (who.error) return unread("recipients", who.error)
  const amount = `$${(invoice.amount_paid / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD`
  const url = await billingPageUrl("/settings/billing")
  const r = await sendBillingNotice(svc, sub, who.people, () => ({
    subject: `Your ${who.name} payment receipt: ${amount}`,
    lines: [`We charged ${amount} for the subscription for ${who.name}.`, ...(url ? [`Billing and cancellation: ${url}`] : [])],
  }), { cycle: `receipt:${invoice.id}`, detail: "payment receipt" }, deps.send)
  return notice({ ...r, ...(r.sent < r.attempted ? { error: "a receipt was not accepted" } : {}) })
}

/**
 * A PAYMENT STRIPE COULD NOT COLLECT (legal r4, P2.6). Until now a failed renewal charge told nobody by email: the billing webhook
 * rang an in-app bell addressed to no seat, and the daily ladder (lib/billing/dunning.ts) emails only where a SendGrid key is set.
 * Sent by the webhook (invoice.payment_failed) on the billing rail — dispatchEmail, the send ledger's `payment_failed:<invoice>`
 * cycle per person on the subscription — to the people who answer for the charge (billingNoticeAudience: the owner of record and
 * the finance seats, and the Stripe customer's billing contact where no owner of record is known). ONCE PER INVOICE: Stripe's
 * retries of the same invoice and a redelivered event send nothing more; a later invoice that fails is told again. It states the
 * amount, whether Stripe will try again and when, where to pay or change the card, and what the paywall does after
 * PAST_DUE_GRACE_DAYS. Not sendable (nobody to tell, no amount, no link) → platform billing is told (a held item), never silence.
 *
 * @proofSeam scripts/wave160-lp2-guard.ts 9t-6l drives it in memory; app/api/billing/webhook/route.ts is its caller.
 */
export async function sendPaymentFailedNotice(
  svc: any,
  sub: Pick<LifecycleSubRow, "id" | "brokerage_id">,
  invoice: { id: string; amountDueCents: number | null; currency: string | null; nextAttemptAt: string | null; payUrl: string | null },
  deps: ChargeNoticeDeps = {},
): Promise<NoticeResult> {
  const cycle = `payment_failed:${invoice.id}`
  const keys = await executedNoticeKeys(svc, sub)
  if (keys.error) return unread("send ledger", `the send ledger could not be read: ${keys.error}`)
  const who = await billingNoticeAudience(svc, sub, deps.stripe)
  if (who.error) return unread("recipients", who.error)
  const pending = who.people.filter((p) => !told(keys.executed, cycle, p.id))
  const replayed = who.people.length - pending.length
  if (who.people.length > 0 && pending.length === 0) return notice({ replayed })
  const cents = invoice.amountDueCents, cur = (invoice.currency ?? "").toLowerCase()
  const amount = typeof cents === "number" && cents > 0 && /^[a-z]{3}$/.test(cur)
    ? `${cur === "usd" ? "$" : ""}${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur.toUpperCase()}` : null
  const payAt = invoice.payUrl ?? (await billingPageUrl("/settings/billing"))
  const reason = who.people.length === 0 ? "No recipient: no owner of record or finance seat with an email, and no billing contact on the Stripe customer."
    : amount === null ? "the invoice does not state the amount Stripe could not collect"
    : !payAt ? "no link to pay or change the card (no hosted invoice page and no public origin)" : null
  if (reason) {
    await alertHeldNotice(svc, { brokerageId: sub.brokerage_id, subscriptionId: sub.id, kind: "payment_failed", cycle, reason: `payment failed notice: ${reason}` }, deps.notifyStaff)
    return notice({ held: reason, error: `payment failed notice held: ${reason}` })
  }
  const zone = await recordedTimeZone(svc, sub.brokerage_id)
  const nextMs = Date.parse(String(invoice.nextAttemptAt ?? ""))
  const retry = Number.isFinite(nextMs) && nextMs > (deps.now ?? new Date()).getTime() ? noticeWhen(new Date(nextMs).toISOString(), zone).date : null
  const r = await sendBillingNotice(svc, sub, pending, () => ({
    subject: `Payment failed for your ${who.name} subscription`,
    lines: [
      `We could not collect ${amount} for your ${who.name} subscription. This is usually a card that expired or was declined.`,
      retry ? `Stripe will try the same card again on ${retry}.` : "No further automatic attempt to collect this payment is scheduled.",
      `To pay it now or to change the card: ${payAt}`,
      `If the payment is still not made ${PAST_DUE_GRACE_DAYS} days after the invoice date, signing in opens the billing page until it is paid. Nothing is deleted.`,
    ],
  }), { cycle, detail: "payment failed notice" }, deps.send)
  if (r.sent === 0) await alertHeldNotice(svc, { brokerageId: sub.brokerage_id, subscriptionId: sub.id, kind: "payment_failed", cycle, reason: "payment failed notice: no send succeeded" }, deps.notifyStaff)
  return notice({ ...r, replayed, ...(r.sent < r.attempted ? { error: "a payment failed notice was not accepted" } : {}) })
}

/** The send-ledger cycle of the corrected notice a late-landing hold owes. */
const movedCycle = (cycle: string) => `${cycle}:moved`
const HOLD_ACTION = "billing.subscription.hold_renewal"
const RESUME_ACTION = "billing.subscription.resume_renewal"

/**
 * THE RENEWAL HOLD (wave 160 LP2) — MONEY MUST-PASS: a renewal is never charged without its notice, and the subscriber has the
 * whole lead time (30 days annual, 7 monthly) from its FIRST DELIVERY. Run on the same daily tick, after the send. Delivery is
 * PROVEN only by a send that succeeded now or an executed ledger key. Collection is paused, keeping the invoice as a DRAFT
 * (nothing charged, nothing voided; service continues), when the notice can no longer arrive the lead time ahead (a MONTHLY one only when the renewal changes price or terms or
 * ends a trial or promotion, OI-W160-14); where that
 * could not be checked before the send, when it is delivered late or not delivered 2 days out (platform billing is told at 3). releaseRenewalHolds below sends the notice and resumes by itself.
 * Called TWICE around the send: first with r = null, so a notice that can only arrive late is held BEFORE it is written and
 * states the moved date; then with the send's result.
 * A protective act, deterministic, no model and no tenant autonomy setting in it. A refused pause is tried again on each day's
 * tick until the original charge date (one ledger cycle a day, so the failure cap cannot end it). A hold that lands after the
 * subscriber was emailed the original date sends one corrected notice, keyed on the hold, in the held wording.
 */
/**
 * B-02 (02 §3): the SECOND annual notice, on the same rail as the first (sendSubscriptionReminder — no second sender). Sent only
 * after the first notice reached someone ON TIME (the full 30 days ahead), between 22 and 15 days before the renewal. A renewal
 * a hold moved is not this path's: the release sends its reminder against the moved date (heldSecondNotice below). Whatever the
 * row's status was meanwhile (a failing payment keeps the row out of the sweep), a window that closes with no second notice is
 * told to platform billing once, while the renewal is still ahead. Never holds: the first notice, at least 30 days ahead, is the
 * notice the renewal relies on (02 §3).
 */
async function sendSecondAnnualNotice(svc: any, row: LifecycleSubRow, planned: LifecycleSubRow, firstCycle: string, stillHeld: Set<string>, now: Date, deps: LifecycleSweepDeps, out: LifecycleSweepResult): Promise<void> {
  if (stillHeld.has(`${row.id}:${firstCycle}`) || !row.current_period_end || !row.stripe_subscription_id || row.cancel_at) return
  const end = Date.parse(row.current_period_end)
  const left = end - now.getTime()
  if (!Number.isFinite(left) || left <= 0 || left > SECOND_ANNUAL_OPEN_DAYS * DAY_MS) return
  const keys = await executedNoticeKeys(svc, row)
  if (keys.error) { out.errors.push(`${row.id}: second annual notice not checked — ${keys.error}`); return }
  const first = firstDelivery(keys.at, firstCycle)
  if (first === null || end - first < ANNUAL_REMINDER_DAYS * DAY_MS) return
  const cycle = secondNoticeCycle(row.current_period_end)
  const second = planLifecycleReminder(planned, now, null, "second")
  let r: NoticeResult | null = null
  if (second) {
    r = await sendSubscriptionReminder(svc, row, second, { send: deps.send, stripe: deps.stripe, notifyStaff: deps.notifyStaff })
    out.remindersAttempted += r.attempted
    out.remindersSent += r.sent
    out.noticesReplayed += r.replayed
    if (r.error) out.errors.push(`${row.id}: second annual notice — ${r.error}`)
  }
  const delivered = (r && (r.sent > 0 || r.replayed > 0)) || firstDelivery(keys.at, cycle) !== null
  if (!delivered && left <= (SECOND_ANNUAL_CLOSE_DAYS + 1) * DAY_MS) {
    const why = r ? (r.held ?? r.error ?? "no send succeeded") : "it was not sent while its window was open (the subscription was not active then, for example while a payment was failing)"
    await alertHeldNotice(svc, { brokerageId: row.brokerage_id, subscriptionId: row.id, kind: "renewal", cycle: `${cycle}:missed`, reason: `the second notice of the ANNUAL renewal on ${row.current_period_end.slice(0, 10)} is not delivered and its window closes ${SECOND_ANNUAL_CLOSE_DAYS} days before the renewal: ${why}. Send it by hand today.` }, deps.notifyStaff)
  }
}

/**
 * B-02 for a HELD annual renewal (02 §3 "When a notice is late"): the late first notice moved the charge to its first delivery
 * plus the lead, so the reminder is due 22 to 15 days before THAT date, and states it (the release resumes on it, not later).
 * Same cycle as the unheld second notice, so one renewal never gets two. Not delivered by the window's close → platform billing
 * is told once. Called by the release only while the renewal is still held and its notice has been delivered.
 */
async function heldSecondNotice(svc: any, row: LifecycleSubRow, renewalIso: string, chargeAtMs: number, now: Date, deps: LifecycleSweepDeps, out: LifecycleSweepResult): Promise<void> {
  const chargeAtIso = new Date(chargeAtMs).toISOString()
  const left = chargeAtMs - now.getTime()
  if (left <= 0 || left > SECOND_ANNUAL_OPEN_DAYS * DAY_MS) return
  const cycle = secondNoticeCycle(renewalIso)
  // The planner is the one window rule: the row as the release will charge it, a year long, ending on the moved date.
  const due = planLifecycleReminder({ status: "active", stripe_subscription_id: row.stripe_subscription_id, cancel_at: null, trial_end: null,
    current_period_start: new Date(chargeAtMs - 365 * DAY_MS).toISOString(), current_period_end: chargeAtIso }, now, null, "second")
  let r: NoticeResult | null = null
  if (due) {
    r = await sendSubscriptionReminder(svc, row, { kind: "renewal", cycle, aboutIso: renewalIso, held: { now, chargeAtIso } }, { send: deps.send, stripe: deps.stripe, notifyStaff: deps.notifyStaff })
    out.remindersAttempted += r.attempted
    out.remindersSent += r.sent
    out.noticesReplayed += r.replayed
    if (r.error) out.errors.push(`${row.id}: second annual notice (held renewal) — ${r.error}`)
  }
  if (!(r && (r.sent > 0 || r.replayed > 0)) && left <= (SECOND_ANNUAL_CLOSE_DAYS + 1) * DAY_MS) {
    const keys = await executedNoticeKeys(svc, row)
    if (!keys.error && firstDelivery(keys.at, cycle) !== null) return
    await alertHeldNotice(svc, { brokerageId: row.brokerage_id, subscriptionId: row.id, kind: "renewal", cycle: `${cycle}:missed`, reason: `the second notice of the HELD annual renewal (charge moved to ${chargeAtIso.slice(0, 10)}) is not delivered and its window closes ${SECOND_ANNUAL_CLOSE_DAYS} days before that date: ${r ? (r.held ?? r.error ?? "no send succeeded") : "the release could not send it in its window"}. Send it by hand today.` }, deps.notifyStaff)
  }
}

async function guardRenewal(
  svc: any,
  sub: LifecycleSubRow,
  plan: { cycle: string; aboutIso: string },
  r: NoticeResult | null,
  longTerm: boolean,
  now: Date,
  deps: LifecycleSweepDeps,
): Promise<{ held: boolean; error: string | null }> {
  const end = Date.parse(plan.aboutIso)
  const left = end - now.getTime()
  const delivered = !!r && (r.sent > 0 || r.replayed > 0)
  if (r?.nothingDue) return { held: false, error: null }
  // B-03: a MONTHLY renewal that changes the price is announced PRICE_CHANGE_NOTICE_DAYS ahead, not 7. Asked only when the
  // 7-day lead alone would let the charge through and the 30-day one might not (one Stripe comparison, remembered).
  let compared: string | null | undefined
  const changeOf = async () => (compared === undefined ? (compared = await renewalChangesTerms(sub.stripe_subscription_id!, deps.stripe)) : compared)
  const priceLead = async (span: number) => !longTerm && span >= RENEWAL_REMINDER_DAYS * DAY_MS && span < PRICE_CHANGE_NOTICE_DAYS * DAY_MS && (await changeOf()) === PRICE_OR_TERMS_CHANGE
  let leadDays = longTerm ? ANNUAL_REMINDER_DAYS : RENEWAL_REMINDER_DAYS
  const tell = (cycle: string, reason: string) => alertHeldNotice(svc, { brokerageId: sub.brokerage_id, subscriptionId: sub.id, kind: "renewal", cycle, reason }, deps.notifyStaff)
  const term = longTerm ? "ANNUAL" : "MONTHLY"
  let why: string
  if (!r) {
    if (await priceLead(left)) leadDays = PRICE_CHANGE_NOTICE_DAYS
    if (left >= leadDays * DAY_MS) return { held: false, error: null }
    const keys = await executedNoticeKeys(svc, sub)
    // Already told (its dates are what they were told), or unreadable: the call after the send decides.
    if (keys.error || firstDelivery(keys.at, plan.cycle) !== null) return { held: false, error: null }
    try {
      const stripe: ChargeStripe = deps.stripe ?? ((await (await import("@/lib/stripe")).getPlatformStripe()) as unknown as ChargeStripe)
      const s = await stripe.subscriptions.retrieve(sub.stripe_subscription_id!)
      if ((s?.status !== "active" && s?.status !== "trialing") || s.cancel_at_period_end || s.cancel_at || s.pause_collection) return { held: false, error: null }
    } catch (err) {
      console.error("[billing] renewal pre-hold read:", (err as Error)?.message) // the call after the send holds or escalates
      return { held: false, error: null }
    }
    why = `the notice cannot now reach the subscriber ${leadDays} days before the charge${leadDays === PRICE_CHANGE_NOTICE_DAYS && !longTerm ? " (the renewal changes the price)" : ""}`
  } else if (delivered) {
    const keys = await executedNoticeKeys(svc, sub)
    const first = firstDelivery(keys.at, plan.cycle) ?? now.getTime()
    if (await priceLead(end - first)) leadDays = PRICE_CHANGE_NOTICE_DAYS
    const lead = leadDays * DAY_MS
    if (end - first >= lead || first + lead <= now.getTime()) return { held: false, error: null }
    why = `the notice was first delivered ${Math.round(((end - first) / DAY_MS) * 10) / 10} days before the charge, under the ${leadDays}-day lead`
  } else {
    if (left > ANNUAL_ESCALATE_DAYS * DAY_MS) return { held: false, error: null }
    why = r.held ?? r.error ?? "no send succeeded"
    await tell(`${plan.cycle}:t-3`, `${term} renewal on ${plan.aboutIso.slice(0, 10)} and its notice is not delivered: ${why}`)
    if (left > ANNUAL_HOLD_DAYS * DAY_MS) return { held: false, error: null }
  }
  // A routine MONTHLY renewal at the same price is charged as planned (OI-W160-14): the notice keeps retrying, staff are told.
  if (!longTerm) {
    const change = await changeOf()
    if (!change) return { held: false, error: null }
    why = `${why}; ${change}`
  }
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  const outcome = await withActionLedger<"held" | "unconfirmed" | "replayed">(
    { brokerageId: sub.brokerage_id, action: HOLD_ACTION, actor: { type: "system" },
      subject: { type: "subscription", id: sub.id }, reasonCode: "COMPLIANCE_NOTICE",
      reasonDetail: `renewal held: ${why}`.slice(0, 500), cycle: `hold:${plan.cycle}:${now.toISOString().slice(0, 10)}`, riskClass: "FINANCIAL",
      systemSource: "billing_lifecycle", detail: { renewal: plan.aboutIso, behavior: "keep_as_draft", leadDays, correction: delivered } },
    async () => {
      try {
        const pause = deps.pauseRenewal ?? ((id: string) => stripePauseCollection(id, true, "keep_as_draft"))
        await pause(sub.stripe_subscription_id!)
        const stripe: ChargeStripe = deps.stripe ?? ((await (await import("@/lib/stripe")).getPlatformStripe()) as unknown as ChargeStripe)
        const back = await stripe.subscriptions.retrieve(sub.stripe_subscription_id!)
        return back?.pause_collection ? "held" : "unconfirmed"
      } catch (err) {
        console.error("[billing] renewal hold:", (err as Error)?.message)
        return "unconfirmed"
      }
    },
    {
      settle: (o) => ({ status: o === "held" ? "executed" : "failed", outcome: o, provider: "stripe", providerRef: sub.stripe_subscription_id, error: o === "held" ? null : "Stripe did not confirm the pause" }),
      replay: (claim) => (claim.kind === "refused" ? "unconfirmed" : "replayed"),
    },
    deps.ledgerClient ? { client: deps.ledgerClient } : { client: svc },
  )
  if (outcome === "replayed") return { held: false, error: null }
  if (outcome === "held") {
    await tell(`hold:${plan.cycle}`, `The renewal is HELD: collection is paused (invoice kept as draft), confirmed by Stripe; service continues. ${why}. The daily run sends the notice if it has not arrived and resumes collection by itself ${leadDays} days after first delivery.`)
    // Already emailed the original date → the corrected notice now; the release retries it and does not resume without it.
    if (delivered) await sendSubscriptionReminder(svc, sub, { kind: "renewal", cycle: movedCycle(plan.cycle), aboutIso: plan.aboutIso, held: { now } }, { send: deps.send, stripe: deps.stripe, notifyStaff: deps.notifyStaff })
    return { held: true, error: null }
  }
  await tell(`hold-failed:${plan.cycle}`, "COULD NOT CHECK OR HOLD: Stripe did not confirm the pause. Pause collection by hand before the renewal date; do not let it charge.")
  return { held: false, error: "renewal notice undelivered or late and the hold is not confirmed" }
}

/**
 * THE RELEASE (integrator practice ruling 2026-12-30: a held renewal must be releasable). Every hold this loop made (the
 * action ledger) that is not yet resumed, whatever the row's period now says: the notice is sent while paused if it has not
 * arrived; once the lead time from first delivery has passed, collection resumes EXACTLY ONCE (idempotency key on the ledger):
 * unset the pause, turn automatic collection on for the held draft, read both back. A pause a person set (another behaviour)
 * or already lifted is left alone. Cancelled during the hold → nothing is collected and a person voids the draft.
 * Returns the `${subscriptionId}:${cycle}` still held, so the sweep sends no second, ordinary reminder for them.
 */
async function releaseRenewalHolds(svc: any, now: Date, deps: LifecycleSweepDeps, out: LifecycleSweepResult): Promise<Set<string>> {
  const stillHeld = new Set<string>()
  type H = { brokerage_id: string; subject_id: string; action: string; status: string; detail: { renewal?: string; correction?: boolean; leadDays?: number } | null }
  const keyOf = (h: H) => (h.detail?.renewal ? `${h.subject_id}:${reminderCycle("renewal", h.detail.renewal)}` : null)
  // EVERY hold, oldest first, a page at a time, keeping only the unreleased: no cap across tenants can hide an old one.
  const open: H[] = []
  const resumes = new Map<string | null, string>()
  const PAGE = 500
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await svc.from("agent_action_ledger").select("brokerage_id, subject_id, action, status, detail, created_at")
      .eq("action", HOLD_ACTION).order("created_at", { ascending: true }).order("id", { ascending: true }).range(from, from + PAGE - 1)
    if (error) { await unchecked(svc, out, "send ledger", `renewal holds could not be read: ${error.message}`, now, deps); return stillHeld }
    const holds = (data ?? []) as H[]
    if (holds.length) {
      const ids = [...new Set(holds.map((h) => h.subject_id))]
      for (let i = 0; i < ids.length; i += 100) { // a hundred ids a read: the filter travels in the request URL
        const { data: done, error: doneErr } = await svc.from("agent_action_ledger").select("brokerage_id, subject_id, action, status, detail, created_at")
          .eq("action", RESUME_ACTION).in("subject_id", ids.slice(i, i + 100))
        if (doneErr) { await unchecked(svc, out, "send ledger", `renewal resumes could not be read: ${doneErr.message}`, now, deps); return stillHeld }
        for (const r of (done ?? []) as H[]) if (resumes.get(keyOf(r)) !== "executed") resumes.set(keyOf(r), r.status)
      }
      open.push(...holds.filter((h) => resumes.get(keyOf(h)) !== "executed"))
    }
    if (holds.length < PAGE) break
  }
  const owesCorrection = new Set(open.filter((h) => h.detail?.correction).map(keyOf))
  for (const h of open) {
    const key = keyOf(h)
    if (!key || stillHeld.has(key) || resumes.get(key) === "executed") continue
    const renewal = h.detail!.renewal!
    const cycle = reminderCycle("renewal", renewal)
    try {
      const { data: found, error: rowErr } = await svc.from("subscriptions").select("id, brokerage_id, status, trial_end, current_period_end, current_period_start, cancel_at, stripe_subscription_id, stripe_customer_id, tier_id, created_at")
        .eq("id", h.subject_id).eq("brokerage_id", h.brokerage_id).maybeSingle()
      if (rowErr) throw new Error(`subscriptions read refused: ${rowErr.message}`)
      const row = found as LifecycleSubRow | null
      if (!row?.stripe_subscription_id) continue
      const stripeId = row.stripe_subscription_id
      const tell = (c: string, reason: string) => alertHeldNotice(svc, { brokerageId: row.brokerage_id, subscriptionId: row.id, kind: "renewal", cycle: c, reason }, deps.notifyStaff)
      const stripe: ChargeStripe = deps.stripe ?? ((await (await import("@/lib/stripe")).getPlatformStripe()) as unknown as ChargeStripe)
      const sub = await stripe.subscriptions.retrieve(stripeId, { expand: ["items.data.price.product"] })
      if (!resumes.has(key) && sub?.pause_collection?.behavior !== "keep_as_draft") continue
      stillHeld.add(key)
      if (sub.status === "canceled" || sub.cancel_at_period_end || sub.cancel_at) {
        const drafts = now.getTime() >= Date.parse(renewal) ? (await renewalDrafts(stripe, stripeId, renewal)).held : []
        if (drafts.length) await tell(`cancelled:${cycle}`, `Cancelled while the renewal of ${renewal.slice(0, 10)} was held. It is not being collected: cancel now and void the draft invoice ${drafts.map((d) => d.id).join(", ")}.`)
        continue
      }
      const keys = await executedNoticeKeys(svc, row)
      if (keys.error) throw new Error(`the send ledger could not be read: ${keys.error}`)
      const owed = owesCorrection.has(key) ? movedCycle(cycle) : cycle
      const first = firstDelivery(keys.at, owed)
      if (first === null) {
        const r = await sendSubscriptionReminder(svc, row, { kind: "renewal", cycle: owed, aboutIso: renewal, held: { now } }, { send: deps.send, stripe: deps.stripe, notifyStaff: deps.notifyStaff })
        out.remindersAttempted += r.attempted
        out.remindersSent += r.sent
        if (r.error) out.errors.push(`${row.id}: ${r.error}`)
        continue
      }
      const interval = sub.items?.data?.[0]?.price?.recurring
      // The hold's own lead (B-03: a monthly price change waits PRICE_CHANGE_NOTICE_DAYS); an older hold without one, by its term.
      const heldLead = Number(h.detail?.leadDays)
      const lead = (Number.isFinite(heldLead) && heldLead > 0 ? heldLead : interval?.interval === "month" && (interval.interval_count ?? 1) < 12 ? RENEWAL_REMINDER_DAYS : ANNUAL_REMINDER_DAYS) * DAY_MS
      if (now.getTime() < first + lead) {
        // An ANNUAL hold still owes 02 §3's reminder, counted to the moved date (legal r3: a late annual renewal had one notice).
        if (lead === ANNUAL_REMINDER_DAYS * DAY_MS && (interval?.interval === "year" || (interval?.interval === "month" && (interval.interval_count ?? 1) >= 12) || !interval)) await heldSecondNotice(svc, row, renewal, first + lead, now, deps, out)
        continue
      }
      const { withActionLedger } = await import("@/lib/kernel/action-ledger")
      const outcome = await withActionLedger<"resumed" | "unconfirmed" | "replayed">(
        { brokerageId: row.brokerage_id, action: RESUME_ACTION, actor: { type: "system" },
          subject: { type: "subscription", id: row.id }, reasonCode: "COMPLIANCE_NOTICE",
          reasonDetail: `notice first delivered ${new Date(first).toISOString()}; the lead time has passed`, cycle: `resume:${cycle}`, riskClass: "FINANCIAL",
          systemSource: "billing_lifecycle", detail: { renewal, delivered: new Date(first).toISOString() } },
        async () => {
          try {
            if (sub.pause_collection) await (deps.resumeRenewal ?? ((id: string) => stripePauseCollection(id, false)))(stripeId)
            if ((await stripe.subscriptions.retrieve(stripeId))?.pause_collection) return "unconfirmed"
            if (now.getTime() < Date.parse(renewal)) return "resumed" // not yet renewed: Stripe charges at the renewal
            const { held, others } = await renewalDrafts(stripe, stripeId, renewal)
            for (const d of held) {
              if (!stripe.invoices.update) return "unconfirmed"
              const back = await stripe.invoices.update(d.id, { auto_advance: true })
              if (back?.auto_advance !== true) return "unconfirmed"
            }
            if (others.length) await tell(`other-drafts:${cycle}`, `Collection resumed for the renewal of ${renewal.slice(0, 10)}. Other draft invoices kept while paused are NOT being collected and need a person: ${others.map((d) => d.id).join(", ")}.`)
            return "resumed"
          } catch (err) {
            console.error("[billing] renewal resume:", (err as Error)?.message)
            return "unconfirmed"
          }
        },
        {
          settle: (o) => ({ status: o === "resumed" ? "executed" : "failed", outcome: o, provider: "stripe", providerRef: stripeId, error: o === "resumed" ? null : "Stripe did not confirm the resume" }),
          replay: (claim) => (claim.kind === "refused" ? "unconfirmed" : "replayed"),
        },
        deps.ledgerClient ? { client: deps.ledgerClient } : { client: svc },
      )
      if (outcome === "resumed") { out.renewalsResumed += 1; stillHeld.delete(key) }
      else if (outcome === "unconfirmed") {
        await tell(`resume-failed:${cycle}`, "COULD NOT RESUME a held renewal: Stripe did not confirm. The notice lead time has passed; resume collection and the draft invoice by hand. The daily run keeps trying.")
        out.errors.push(`${row.id}: the lead time has passed and the resume is not confirmed`)
      }
    } catch (e) {
      stillHeld.add(key)
      out.errors.push(`${h.subject_id}: held renewal could not be checked — ${(e as Error)?.message}`)
      await alertHeldNotice(svc, { brokerageId: h.brokerage_id, subscriptionId: h.subject_id, kind: "renewal", cycle: `release-unchecked:${cycle}`, reason: `COULD NOT CHECK a held renewal: ${(e as Error)?.message}` }, deps.notifyStaff)
    }
  }
  return stillHeld
}

/** A record the sweep could not read: said in the result (the cron fails on it), one exception-centre item, one bell. */
async function unchecked(svc: any, out: LifecycleSweepResult, what: string, reason: string, now: Date, deps: LifecycleSweepDeps): Promise<void> {
  out.errors.push(reason)
  out.unchecked.push(reason)
  await alertCouldNotCheck(svc, what, reason, now, deps.notifyStaff)
}

/** A held renewal whose notice STILL has not arrived after HOLD_FOLLOW_UP_DAYS is raised once more. Ends when it arrives or
 *  Stripe shows no pause. A delivered one is waiting out its lead time and resumes by itself. */
async function followUpRenewalHolds(svc: any, rows: LifecycleSubRow[], now: Date, deps: LifecycleSweepDeps): Promise<string | null> {
  const { data, error } = await svc.from("self_heal_events").select("brokerage_id, subject, created_at")
    .eq("domain", "data_flow").eq("outcome", "escalated").limit(1000)
  if (error) return `renewal holds could not be read: ${error.message}`
  for (const h of (data ?? []) as Array<{ brokerage_id: string; subject: string; created_at: string | null }>) {
    if (!/^billing:notice_held:renewal:[^:]+:hold:/.test(h.subject) || !h.created_at || now.getTime() - Date.parse(h.created_at) < HOLD_FOLLOW_UP_DAYS * DAY_MS) continue
    const row = rows.find((r) => r.brokerage_id === h.brokerage_id && h.subject.startsWith(`billing:notice_held:renewal:${r.id}:`))
    if (!row?.stripe_subscription_id) continue
    const keys = await executedNoticeKeys(svc, row)
    if (!keys.error && firstDelivery(keys.at, h.subject.slice(h.subject.indexOf(":hold:") + 6)) !== null) continue
    let paused = true // unreadable counts as still held: said again, never silently cleared
    try {
      const stripe: ChargeStripe = deps.stripe ?? ((await (await import("@/lib/stripe")).getPlatformStripe()) as unknown as ChargeStripe)
      paused = !!(await stripe.subscriptions.retrieve(row.stripe_subscription_id))?.pause_collection
    } catch (err) { console.error("[billing] hold follow-up read:", (err as Error)?.message) }
    if (paused) await alertHeldNotice(svc, { brokerageId: h.brokerage_id, subscriptionId: row.id, kind: "renewal", cycle: `follow-up:${h.subject}`, reason: `A renewal held ${HOLD_FOLLOW_UP_DAYS}+ days ago is still paused and its notice has still not been delivered. Get the notice to them, or cancel it.` }, deps.notifyStaff)
  }
  return null
}

export interface LifecycleSweepResult {
  scanned: number
  converted: number
  expired: number
  /** wave 141H: LOCAL (non-Stripe) rows whose cancel_at arrived and were moved to 'cancelled'. */
  cancelAtReached: number
  remindersAttempted: number
  remindersSent: number
  confirmationsSent: number
  /** Notices already delivered earlier (the ledger) — never counted as sends. */
  noticesReplayed: number
  /** Renewals paused because the notice was not delivered with the full lead time. */
  renewalsHeld: number
  /** Held renewals whose collection resumed after the lead time from first delivery. */
  renewalsResumed: number
  errors: string[]
  /** Records that could not be read: nothing was decided for them. The cron reports FAILURE when this is not empty. */
  unchecked: string[]
}

export interface LifecycleSweepDeps {
  hasPaymentMethod?: (customerId: string | null) => Promise<{ ok: boolean; has: boolean; error?: string }>
  convert?: typeof stripeConvertTrial
  send?: (p: any) => Promise<{ success: boolean; providerKey?: string; error?: string }>
  stripe?: ChargeStripe
  notifyStaff?: ChargeNoticeDeps["notifyStaff"]
  /** Pause seam (default: stripePauseCollection, keeping the invoice as a draft). */
  pauseRenewal?: (stripeSubscriptionId: string) => Promise<StripeOpResult>
  /** Resume seam (default: stripePauseCollection(id, false)). */
  resumeRenewal?: (stripeSubscriptionId: string) => Promise<StripeOpResult>
  /** Ledger client seam (default: the service client inside withActionLedger). */
  ledgerClient?: { from: (table: string) => any }
  /** wave 141H: the discount resolver seam (default: lib/billing/discount-codes.ts resolveDiscountForCheckout). */
  resolveDiscount?: (svc: any, args: { brokerageId: string; tier: string | null }) => Promise<{ status: string; params?: { discounts: Array<{ promotion_code: string } | { coupon: string }> } | null; message?: string }>
}

/**
 * THE DAILY SWEEP — rides /api/cron/billing-dunning (step 3, after the Stripe reconcile so
 * Stripe-linked rows already carry Stripe's status). Every state write is COUNTED and runs
 * inside withActionLedger with cycle = the trial end it is about, so it happens once.
 */
export async function runSubscriptionLifecycleSweep(svc: any, now: Date = new Date(), deps: LifecycleSweepDeps = {}): Promise<LifecycleSweepResult> {
  const out: LifecycleSweepResult = { scanned: 0, converted: 0, expired: 0, cancelAtReached: 0, remindersAttempted: 0, remindersSent: 0, confirmationsSent: 0, noticesReplayed: 0, renewalsHeld: 0, renewalsResumed: 0, errors: [], unchecked: [] }
  const { data: rows, error } = await svc
    .from("subscriptions")
    .select("id, brokerage_id, status, trial_end, current_period_end, current_period_start, cancel_at, stripe_subscription_id, stripe_customer_id, tier_id, created_at")
    .in("status", ["trialing", "active"])
    .limit(1000)
  if (error) { await unchecked(svc, out, "subscriptions", `subscriptions read refused: ${error.message}`, now, deps); return out }
  const list = (rows ?? []) as LifecycleSubRow[]
  out.scanned = list.length

  // brokerages.trial_ends_at — the fallback loadBillingAccess honors for a NULL trial_end.
  const trialIds = [...new Set(list.filter((r) => normalizeStripeStatus(r.status) === "trialing" && !r.trial_end).map((r) => r.brokerage_id))]
  const tenantTrialEnd = new Map<string, string | null>()
  if (trialIds.length > 0) {
    const { data: brks, error: bErr } = await svc.from("brokerages").select("id, trial_ends_at").in("id", trialIds)
    if (bErr) await unchecked(svc, out, "brokerages", `brokerages read refused: ${bErr.message}`, now, deps)
    for (const b of (brks ?? []) as Array<{ id: string; trial_ends_at: string | null }>) tenantTrialEnd.set(b.id, b.trial_ends_at)
  }

  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  const hasPm = deps.hasPaymentMethod ?? stripeCustomerHasPaymentMethod
  const convert = deps.convert ?? stripeConvertTrial
  const ledgerOpts = deps.ledgerClient ? { client: deps.ledgerClient } : undefined

  // Holds from earlier ticks first: send their notice, resume the ones whose lead time has passed.
  const stillHeld = await releaseRenewalHolds(svc, now, deps, out)
  const unreadFor = new Map<string, string[]>()

  for (const row of list) {
    try {
      const fallback = tenantTrialEnd.get(row.brokerage_id) ?? null
      const trialIso = row.trial_end ?? fallback
      const isTrial = normalizeStripeStatus(row.status) === "trialing"
      const trialEnded = isTrial && !!trialIso && Number.isFinite(Date.parse(trialIso)) && Date.parse(trialIso) <= now.getTime()

      // wave 141H — a LOCAL row (no Stripe subscription: a trial, or a staff-invoiced tenant) whose
      // cancel_at has arrived. Stripe-linked rows are cancelled BY Stripe at cancel_at and mirrored by
      // the webhook / reconcile; nothing enforced the column on a local row, so a scheduled
      // subscriber→brokerage handoff (lib/billing/subscriber-handoff.ts) of a trial would have stayed
      // 'trialing' past its effective date. COUNTED, ledgered once per (row, cancel_at), evented.
      if (!row.stripe_subscription_id && row.cancel_at && Number.isFinite(Date.parse(row.cancel_at)) && Date.parse(row.cancel_at) <= now.getTime()) {
        const cycle = `cancel_at:${new Date(Date.parse(row.cancel_at)).toISOString()}`
        const res = await withActionLedger<{ moved: number; error: string | null }>(
          { brokerageId: row.brokerage_id, action: "billing.subscription.cancel_at_reached", actor: { type: "system" },
            subject: { type: "subscription", id: row.id }, reasonCode: "SUBSCRIPTION_LIFECYCLE",
            reasonDetail: "scheduled end reached on a local (non-Stripe) subscription", cycle, riskClass: "FINANCIAL",
            systemSource: "billing_lifecycle", detail: { cancel_at: row.cancel_at, from: row.status, to: "cancelled" } },
          async () => {
            const { data: moved, error: mErr } = await svc.from("subscriptions")
              .update({ status: "cancelled", cancelled_at: now.toISOString(), updated_at: now.toISOString() })
              .eq("id", row.id).eq("status", row.status as string)
              .select("id")
            return { moved: ((moved ?? []) as unknown[]).length, error: mErr?.message ?? null }
          },
          {
            settle: (r) => ({ status: r.error ? "failed" : "executed", outcome: r.error ? "refused" : r.moved === 1 ? "cancelled" : "already_moved", error: r.error }),
            replay: () => ({ moved: 0, error: null }),
          },
          ledgerOpts,
        )
        if (res.error) { out.errors.push(`${row.id}: cancel_at refused — ${res.error}`); continue }
        if (res.moved === 1) {
          out.cancelAtReached += 1
          const t = await emitSubscriptionTransition({ brokerageId: row.brokerage_id, subscriptionId: row.id, from: row.status, to: "cancelled", source: "sweep", detail: { cancel_at: row.cancel_at } })
          if (!t.ok) out.errors.push(`${row.id}: cancel_at transition event not recorded — ${t.error}`)
        }
        continue
      }

      if (trialEnded) {
        const stripeLinked = !!row.stripe_subscription_id
        const pm = stripeLinked ? { ok: true, has: false } : await hasPm(row.stripe_customer_id)
        if (!pm.ok) { out.errors.push(`${row.id}: payment-method check failed (${pm.error}) — trial left for the next sweep`); continue }
        const action = planTrialEnd({ trialEnded, stripeLinked, hasPaymentMethod: pm.has })
        const cycle = reminderCycle("trial_end", trialIso!)

        if (action === "convert") {
          const { data: tier, error: tErr } = await svc.from("subscription_tiers").select("stripe_price_id, tier_name").eq("id", row.tier_id).maybeSingle()
          const priceId = (tier as { stripe_price_id?: string | null } | null)?.stripe_price_id ?? null
          if (tErr || !priceId) { out.errors.push(`${row.id}: no Stripe price for tier ${row.tier_id} (${tErr?.message ?? "unpriced"}) — cannot convert`); continue }
          // wave 141H — the coupon the tenant redeemed at signup (billing_metadata.coupon) rides the
          // conversion as Stripe `discounts`, after Stripe re-validated it. A REFUSED code (expired on
          // Stripe since signup, product-restricted) converts WITHOUT the discount and says so in the
          // errors list — the paid period is never lost over a stale promo, and no price is invented.
          const resolveDiscount = deps.resolveDiscount ?? (async (client: any, args: { brokerageId: string; tier: string | null }) =>
            (await import("./discount-codes")).resolveDiscountForCheckout(client, { brokerageId: args.brokerageId, tier: args.tier }))
          const discount = await resolveDiscount(svc, { brokerageId: row.brokerage_id, tier: (tier as { tier_name?: string | null } | null)?.tier_name ?? null })
          if (discount.status === "refused") out.errors.push(`${row.id}: signup discount not applied — ${discount.message ?? "refused"}`)
          const discounts = discount.status === "applied" ? discount.params?.discounts ?? null : null
          const res = await withActionLedger<StripeOpResult & { stripeSubscriptionId?: string }>(
            { brokerageId: row.brokerage_id, action: "billing.subscription.convert_trial", actor: { type: "system" },
              subject: { type: "subscription", id: row.id }, reasonCode: "SUBSCRIPTION_LIFECYCLE",
              reasonDetail: "trial ended with a payment method on file", cycle, riskClass: "FINANCIAL",
              systemSource: "billing_lifecycle", detail: { trial_end: trialIso, price_id: priceId, discount: discount.status, discounts } },
            () => convert({ customerId: row.stripe_customer_id!, priceId, brokerageId: row.brokerage_id, idempotencyKey: `trial-convert:${row.id}:${cycle}`, discounts }),
            {
              settle: (r) => ({ status: r.applied ? "executed" : "failed", outcome: r.applied ? "converted" : (r.skipped ? "stripe_unconfigured" : "stripe_refused"), provider: "stripe", providerRef: r.stripeSubscriptionId ?? null, error: r.error ?? null }),
              replay: () => ({ applied: false, skipped: true }),
            },
            ledgerOpts,
          )
          // The kernel event is NOT emitted here: money has not moved until Stripe says so. The
          // webhook's customer.subscription.created links the new subscription to this row and
          // emits SUBSCRIPTION_TRIAL_CONVERTED on the trialing → active transition it observes.
          if (res.applied) out.converted += 1
          else if (res.error) out.errors.push(`${row.id}: convert failed — ${res.error}`)
          continue
        }

        if (action === "expire") {
          const res = await withActionLedger<{ moved: number; error: string | null }>(
            { brokerageId: row.brokerage_id, action: "billing.subscription.expire_trial", actor: { type: "system" },
              subject: { type: "subscription", id: row.id }, reasonCode: "SUBSCRIPTION_LIFECYCLE",
              reasonDetail: "trial ended with no payment method — access paused until one is added", cycle, riskClass: "FINANCIAL",
              systemSource: "billing_lifecycle", detail: { trial_end: trialIso, from: row.status, to: "paused" } },
            async () => {
              const { data: moved, error: mErr } = await svc.from("subscriptions")
                .update({ status: "paused", updated_at: now.toISOString() })
                .eq("id", row.id).eq("status", row.status as string)
                .select("id")
              return { moved: ((moved ?? []) as unknown[]).length, error: mErr?.message ?? null }
            },
            {
              settle: (r) => ({ status: r.error ? "failed" : "executed", outcome: r.error ? "refused" : r.moved === 1 ? "paused" : "already_moved", error: r.error }),
              replay: () => ({ moved: 0, error: null }),
            },
            ledgerOpts,
          )
          if (res.error) { out.errors.push(`${row.id}: expire refused — ${res.error}`); continue }
          if (res.moved === 1) {
            out.expired += 1
            const { emitKernelEvent } = await import("@/lib/kernel/emit")
            const { KernelEvent } = await import("@/lib/kernel/events")
            await emitKernelEvent({
              event: KernelEvent.SUBSCRIPTION_TRIAL_EXPIRED, brokerageId: row.brokerage_id,
              entityType: "subscription", entityId: row.id, source: "cron",
              metadata: { trial_end: trialIso, from: row.status, to: "paused", reason: "no_payment_method" },
              dedupeKey: cycle, dedupeWindowSec: 7 * 86_400,
            })
          }
          continue
        }
        // defer_to_stripe: the reconcile (seat-sync) already mirrored Stripe's status.
        continue
      }

      // Confirmation retry (wave 160 LP2): the webhook sends it first; this is how a held or failed one goes out later.
      if (row.stripe_subscription_id && (deps.stripe || isStripeConfigured())) {
        const c = await sendSubscriptionConfirmation(svc, row, { send: deps.send, stripe: deps.stripe, notifyStaff: deps.notifyStaff, now })
        out.confirmationsSent += c.sent
        out.noticesReplayed += c.replayed
        if (c.error || c.held) out.errors.push(`${row.id}: confirmation ${c.error ?? `held — ${c.held}`}`)
        if (c.unchecked) unreadFor.set(c.unchecked, [...(unreadFor.get(c.unchecked) ?? []), `${row.id}: ${c.error}`])
      }

      // The row does not say how long its term is → Stripe does; unreadable is treated as annual (notice early, hold late).
      let longTerm = longTermRow(row)
      const left = Date.parse(row.current_period_end ?? "") - now.getTime()
      if (longTerm === null && !isTrial && row.stripe_subscription_id && left > 0 && left <= (ANNUAL_REMINDER_DAYS + SEND_MARGIN_DAYS) * DAY_MS) {
        try {
          const stripe: ChargeStripe = deps.stripe ?? ((await (await import("@/lib/stripe")).getPlatformStripe()) as unknown as ChargeStripe)
          const rec = (await stripe.subscriptions.retrieve(row.stripe_subscription_id))?.items?.data?.[0]?.price?.recurring
          longTerm = rec?.interval === "month" ? (rec.interval_count ?? 1) >= 12 : rec?.interval === "week" || rec?.interval === "day" ? false : true
        } catch (err) {
          out.errors.push(`${row.id}: could not check the renewal term — ${(err as Error)?.message}`)
          longTerm = true
        }
      }
      const planned = longTerm && row.current_period_end ? { ...row, current_period_start: new Date(Date.parse(row.current_period_end) - 365 * DAY_MS).toISOString() } : row

      const reminder = planLifecycleReminder(planned, now, fallback)
      let heldNow = false
      if (reminder && !stillHeld.has(`${row.id}:${reminder.cycle}`)) {
        // A renewal notice that can only arrive late is held FIRST, so what it says about the date is true when it is sent.
        const pre = reminder.kind === "renewal" ? await guardRenewal(svc, row, reminder, null, !!longTerm, now, deps) : null
        const r = await sendSubscriptionReminder(svc, row, pre?.held ? { ...reminder, held: { now } } : reminder, { send: deps.send, stripe: deps.stripe, notifyStaff: deps.notifyStaff })
        out.remindersAttempted += r.attempted
        out.remindersSent += r.sent
        out.noticesReplayed += r.replayed
        if (r.error) out.errors.push(`${row.id}: ${r.error}`)
        if (r.unchecked) unreadFor.set(r.unchecked, [...(unreadFor.get(r.unchecked) ?? []), `${row.id}: ${r.error}`])
        if (reminder.kind === "renewal") {
          // Held (or refused) before the send: not tried twice in one run. An undelivered notice is still escalated.
          if (pre?.held && !(r.sent > 0) && Date.parse(reminder.aboutIso) - now.getTime() <= ANNUAL_ESCALATE_DAYS * DAY_MS) await alertHeldNotice(svc, { brokerageId: row.brokerage_id, subscriptionId: row.id, kind: "renewal", cycle: `${reminder.cycle}:t-3`, reason: `${longTerm ? "ANNUAL" : "MONTHLY"} renewal on ${reminder.aboutIso.slice(0, 10)} and its notice is not delivered: ${r.held ?? r.error ?? "no send succeeded"}` }, deps.notifyStaff)
          const g = pre && (pre.held || pre.error) ? pre : await guardRenewal(svc, row, reminder, r, !!longTerm, now, deps)
          if (g.held) { out.renewalsHeld += 1; heldNow = true }
          if (g.error) out.errors.push(`${row.id}: ${g.error}`)
        }
      }
      // The second annual notice, and the note when its window closed without one: asked of every annual row, not only one the
      // first planner picked this tick (legal r3: a row out of the sweep in its window was skipped and nobody was told).
      if (!heldNow && longTerm && !isTrial && row.current_period_end) await sendSecondAnnualNotice(svc, row, planned, reminderCycle("renewal", row.current_period_end), stillHeld, now, deps, out)
    } catch (e) {
      out.errors.push(`${row.id}: ${(e as Error)?.message ?? String(e)}`)
    }
  }
  // One item per unreadable record per run, however many subscriptions it stopped.
  for (const [what, lines] of unreadFor) await unchecked(svc, out, what, `${lines.length} subscription(s), first: ${lines[0]}`, now, deps)
  const followUp = await followUpRenewalHolds(svc, list, now, deps)
  if (followUp) await unchecked(svc, out, "renewal hold follow-up", followUp, now, deps)
  return out
}

// ─── STRIPE EVENT IDEMPOTENCY (wave 140J) ─────────────────────────────────────
//
// What was missing: the tenant billing webhook's ROW writers are idempotent by key
// (upsertBrokerageSubscription is brokerage-keyed, billing_invoices upserts on
// stripe_invoice_id), but its SIDE EFFECTS were not — a redelivered
// invoice.payment_failed inserted a second "Payment Failed" bell, a redelivered
// customer.subscription.deleted re-emitted the cancellation transition and a second
// alert. Stripe redelivers on any non-2xx and on its own retries, so a duplicate
// event is routine, not hypothetical. No event ledger table exists live (checked
// 2026-10-11: no *stripe*/*webhook* event table beyond the tenant-webhook and
// workflow ones), and the ONE at-most-once mechanism the OS already has is
// agent_action_ledger's UNIQUE idempotency_key (lib/kernel/action-ledger.ts
// withActionLedger) — so the event rides it: subject = the Stripe event id, cycle =
// the event id, action billing.stripe_event.apply. A replay returns the recorded
// outcome without acting; a failed earlier attempt is re-claimed (Stripe's retry
// re-runs it); an in-flight twin is told to stand down. LAW 5 for free: every
// applied event is a ledger row naming the tenant, the event and what happened.
//
// Blind spot, published: an event whose tenant cannot be resolved BEFORE the
// switch (account.updated has none) runs unledgered — its one write is a boolean
// the applier derives from the event, so a replay re-derives the same value.

/** Resolve the tenant a platform-signed Stripe event is about, from the OBJECT's
 *  metadata first (sessions, subscriptions) and the subscription it names second
 *  (invoices, a session without metadata). null = genuinely not ours (account.updated,
 *  no reference, no metadata, no such subscription). Any other failed retrieve THROWS,
 *  so the route answers 5xx and Stripe redelivers — never a guess, never a silent 200. */
export async function resolveStripeEventTenant(
  stripe: { subscriptions: { retrieve: (id: string) => Promise<{ metadata?: Record<string, string | undefined> | null }> } },
  event: { type: string; data: { object: unknown } },
): Promise<string | null> {
  const obj = (event.data?.object ?? {}) as Record<string, any>
  const direct = obj?.metadata?.brokerage_id
  if (typeof direct === "string" && direct) return direct
  if (String(event.type).startsWith("customer.subscription")) return null
  const ref = stripeSubscriptionRef(obj)
  if (!ref) return null
  try {
    const sub = await stripe.subscriptions.retrieve(ref)
    const b = sub?.metadata?.brokerage_id
    return typeof b === "string" && b ? b : null
  } catch (err) {
    console.error("[billing] Stripe event tenant could not be resolved from its subscription:", ref, (err as Error)?.message)
    if ((err as { code?: string })?.code === "resource_missing") return null // Stripe says there is no such subscription
    throw err
  }
}

export type StripeEventApplyOutcome<T> =
  | { kind: "applied"; result: T; ledgered: boolean }
  /** An earlier delivery of the SAME event id already executed — nothing re-ran. */
  | { kind: "replay" }
  /** The same event id is being applied by a concurrent delivery — this one stands down. */
  | { kind: "in_flight" }
  /** An earlier attempt's outcome is unknown (it threw a timeout-like error) — not re-run; the
   *  daily reconcile (lib/billing/seat-sync.ts) re-mirrors Stripe's status. */
  | { kind: "unknown" }
  /** The ledger refused the claim — fail closed; the caller answers Stripe with a retryable 5xx. */
  | { kind: "refused"; error: string }

/**
 * Apply one Stripe event AT MOST ONCE per event id for its tenant. `run` is the
 * route's switch; it executes only for a fresh claim (or unledgered, when the
 * event has no tenant). `client` is the proof's seam (default: the service client
 * inside withActionLedger).
 */
export async function withStripeEventLedger<T>(
  ev: { eventId: string; eventType: string; brokerageId: string | null },
  run: () => Promise<T>,
  opts: { client?: { from: (table: string) => any } } = {},
): Promise<StripeEventApplyOutcome<T>> {
  if (!ev.brokerageId) return { kind: "applied", result: await run(), ledgered: false }
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  type Boxed = { kind: "ran"; result: T } | { kind: "threw"; cause: unknown } | { kind: "replay" | "in_flight" | "unknown" | "refused"; error?: string }
  const boxed = await withActionLedger<Boxed>(
    {
      brokerageId: ev.brokerageId, action: "billing.stripe_event.apply", actor: { type: "system" },
      subject: { type: "stripe_event", id: ev.eventId, ref: ev.eventType }, cycle: ev.eventId,
      reasonCode: "SUBSCRIPTION_LIFECYCLE", reasonDetail: `Stripe ${ev.eventType}`, riskClass: "FINANCIAL",
      systemSource: "billing_lifecycle", channel: "stripe_webhook", detail: { event_type: ev.eventType, event_id: ev.eventId },
    },
    // Applying an event is local, idempotent writes — never an unknown outside effect. A throw settles 'failed' (re-claimable
    // on redelivery) whatever its words: left to withActionLedger, a "statement timeout" settles 'unknown' and never re-runs.
    async (): Promise<Boxed> => { try { return { kind: "ran", result: await run() } } catch (cause) { return { kind: "threw", cause } } },
    {
      settle: (b) => b.kind === "threw"
        ? { status: "failed", outcome: "apply_failed", error: ((b.cause as Error)?.message ?? String(b.cause)).slice(0, 2000) }
        : { status: "executed", outcome: "applied", provider: "stripe", providerRef: ev.eventId },
      replay: (claim) => claim.kind === "refused" ? { kind: "refused", error: claim.error } : { kind: claim.kind },
    },
    opts.client ? { client: opts.client } : undefined,
  )
  if (boxed.kind === "threw") throw boxed.cause
  if (boxed.kind === "ran") return { kind: "applied", result: boxed.result, ledgered: true }
  if (boxed.kind === "refused") return { kind: "refused", error: boxed.error ?? "action ledger refused the claim" }
  return { kind: boxed.kind }
}
