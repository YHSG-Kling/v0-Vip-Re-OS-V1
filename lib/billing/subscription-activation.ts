// lib/billing/subscription-activation.ts
// ─────────────────────────────────────────────────────────────────────────────
// Closes the money loop: collect a SETUP FEE (one-time) + the recurring plan at
// checkout, and ACTIVATE the account on payment by LINKING the existing (trialing)
// subscription row — never inserting a duplicate.
//
// The bug this fixes: signup creates a `subscriptions` row with NO
// stripe_subscription_id; the webhook upserted by stripe_subscription_id, so a
// real checkout inserted a SECOND row per brokerage instead of linking the first,
// and no checkout.session.completed handler ever flipped the account active. Both
// the checkout.session.completed and customer.subscription.updated branches now
// route through ONE brokerage-keyed writer (upsertBrokerageSubscription) so a
// brokerage can only ever have one live subscription row.

import { isStripeBillingLive } from "@/lib/billing/stripe-status"
import { customPricingCheckoutRefusal, isConfiguredPriceCents, priceNotConfiguredRefusal, type PriceNotConfiguredRefusal } from "./plan-catalog"

/** The surface name every plan-checkout price_not_configured refusal and incident carries. */
export const TENANT_PLAN_PRICE_SURFACE = "tenant_plan_checkout"

/** PURE (wave 140J): the typed refusal when the catalogue row holds no recurring
 *  price for the chosen cycle (null / 0 / not an integer), or null when it does.
 *  Both self-serve checkouts (hosted createActivationCheckout, embedded
 *  app/actions/billing.ts startSubscriptionCheckout) ask this BEFORE any Stripe
 *  call — an unset `subscription_tiers.*_price_cents` must never become a $0
 *  (or any invented) charge. Custom-priced tiers are refused earlier by
 *  customPricingCheckoutRefusal and never reach this. */
export function planPriceNotConfigured(
  tier: { tier_name?: string | null; display_name?: string | null; monthly_price_cents?: number | null; annual_price_cents?: number | null },
  billingCycle: "monthly" | "annual",
): PriceNotConfiguredRefusal | null {
  const cents = billingCycle === "annual" ? tier.annual_price_cents : tier.monthly_price_cents
  if (isConfiguredPriceCents(cents)) return null
  const name = tier.display_name ?? tier.tier_name ?? "this"
  return priceNotConfiguredRefusal({
    surface: TENANT_PLAN_PRICE_SURFACE,
    what: `${tier.tier_name ?? "unknown"} tier ${billingCycle === "annual" ? "annual" : "monthly"}_price_cents (subscription_tiers)`,
    whatIsBlocked: `no checkout was created for the ${name} plan`,
  })
}

// ── PURE: checkout line items (recurring plan + one-time setup fee) ────────────

export interface CheckoutTier {
  tier_name: string
  display_name: string
  monthly_price_cents: number
  annual_price_cents: number
  setup_fee_cents?: number | null
}

export interface CheckoutConfig {
  /** The recurring plan line. */
  lineItems: Array<Record<string, unknown>>
  /** The one-time setup-fee line (no `recurring`) — charged on the FIRST invoice
   *  only. It goes into the Checkout Session's `line_items` beside the plan:
   *  `line_items: [...lineItems, ...addInvoiceItems]`. Lane 79D: it used to be
   *  sent as `subscription_data.add_invoice_items`, which is a Subscriptions-API
   *  parameter the Checkout Sessions API does not accept ("Received unknown
   *  parameter: subscription_data[add_invoice_items]") — so the moment a tier
   *  carried a fee, EVERY paid activation would have been refused at Stripe. It
   *  never surfaced because every live tier's setup_fee_cents is still 0. */
  addInvoiceItems: Array<Record<string, unknown>>
}

/** Build the Stripe Checkout config: the recurring plan line item + a one-time
 *  setup-fee add-invoice-item (only when the tier carries a setup fee, and only
 *  when it has not been WAIVED — a waiver is a platform-staff decision recorded
 *  and audited by the caller, lib/kernel/tenant-creation.ts; this builder only
 *  honours the flag it is handed). */
export function buildCheckoutConfig(
  tier: CheckoutTier,
  billingCycle: "monthly" | "annual",
  opts: { waiveSetupFee?: boolean } = {},
): CheckoutConfig {
  const priceInCents = billingCycle === "annual" ? tier.annual_price_cents : tier.monthly_price_cents
  const lineItems = [{
    price_data: {
      currency: "usd",
      product_data: { name: tier.display_name, description: `${tier.tier_name} plan - ${billingCycle} billing` },
      unit_amount: priceInCents,
      recurring: { interval: billingCycle === "annual" ? "year" : "month" },
    },
    quantity: 1,
  }]

  const setup = opts.waiveSetupFee === true ? 0 : (tier.setup_fee_cents ?? 0)
  const addInvoiceItems = setup > 0
    ? [{
        price_data: {
          currency: "usd",
          product_data: { name: `${tier.display_name} — one-time setup fee` },
          unit_amount: setup,
        },
        quantity: 1,
      }]
    : []

  return { lineItems, addInvoiceItems }
}

/** PURE: the Stripe-Tax session fragment. Gated on platform_settings.collect_tax
 *  (default OFF — enabling requires a live Stripe Tax registration, so the flag
 *  lives in the DB, never a hardcode). automatic_tax needs a customer address,
 *  hence customer_update address auto-save. */
export function buildCheckoutTaxConfig(collectTax: boolean): Record<string, unknown> {
  if (!collectTax) return {}
  return {
    automatic_tax: { enabled: true },
    customer_update: { address: "auto", name: "auto" },
    tax_id_collection: { enabled: true },
  }
}

// ── IMPURE: the HOSTED activation checkout (wave 78A) ─────────────────────────
//
// Owner, 2026-09-22: "not all converts or tenant creations are going to enroll
// in the trial. there is a setup fee." The in-app checkout survivor
// (app/actions/billing.ts::startSubscriptionCheckout) is EMBEDDED and
// session-gated — it needs a signed-in tenant admin, which a prospect saying
// "activate me now" on the phone, in the chat, or on /get-started does not yet
// have. This is the same checkout (the SAME buildCheckoutConfig line items,
// the SAME add_invoice_items setup fee, the SAME tax flag, the SAME
// metadata the webhook's checkout.session.completed branch resolves the
// tenant from) as a HOSTED session with a URL that can be sent by email/SMS or
// redirected to. It is not a second Stripe client: it rides
// lib/stripe.ts::getPlatformStripe, the platform's account, because a tenant
// paying the platform for its plan is the platform's money
// (lib/billing/stripe-account-scope.ts STRIPE_MONEY_PATHS
// tenant_saas_subscription — this file is already named in its livesIn).
//
// WHAT IT RECORDS: the setup fee is a line on the FIRST Stripe invoice, so the
// ledger the OS already keeps (billing_invoices, written by the webhook's
// invoice.paid branch from amount_paid) carries it without a new table. The
// session and subscription metadata also carry setup_fee_cents and
// setup_fee_waived so the invoice can be read back against what was quoted.

export interface ActivationCheckoutInput {
  brokerageId: string
  tierId: string
  billingCycle: "monthly" | "annual"
  /** Where Stripe sends the payer afterwards. */
  successUrl: string
  cancelUrl: string
  /** Pre-fills the hosted page; ignored when the brokerage already has a Stripe customer. */
  customerEmail?: string | null
  /** A platform-staff waiver the caller has ALREADY audited (tenant-creation.ts). */
  waiveSetupFee?: boolean
  /** wave 141H: a discount code typed for this checkout. Absent → the signup coupon on
   *  brokerages.billing_metadata.coupon is applied when one exists; with neither, the hosted
   *  page takes a Stripe promotion code itself (allow_promotion_codes). */
  discountCode?: string | null
}

export type ActivationCheckoutResult =
  | { ok: true; url: string; sessionId: string; setupFeeCents: number; setupFeeWaived: boolean; recurringCents: number
      /** The discount Stripe will apply (code + "20% off for 3 months"), or null. The AMOUNT is Stripe's invoice. */
      discount: { code: string; summary: string } | null }
  /** `priceNotConfigured` (wave 140J): the catalogue row holds no price for the cycle — refused
   *  BEFORE Stripe, platform incident raised, `error` is the tenant's sentence.
   *  `discountRefused` (wave 141H): the code is invalid / expired / ineligible — refused BEFORE any
   *  session exists, `error` names why in the tenant's words. */
  | { ok: false; error: string; notConfigured?: boolean; customPricing?: boolean; priceNotConfigured?: boolean; discountRefused?: boolean }

/** PURE (wave 148, lane 148A) — Stripe refuses a relative success_url / cancel_url, and the door that built one had
 *  no public origin (lib/platform/site-url.ts siteUrl() returned ""). Refused here, BEFORE any Stripe call, with the
 *  configuration named — so the subscriber journey reports "set NEXT_PUBLIC_APP_URL", never an opaque provider error.
 *  scripts/subscriber-provisioning-guard.ts drives both outcomes through createActivationCheckout itself. */
function checkoutReturnUrlRefusal(input: Pick<ActivationCheckoutInput, "successUrl" | "cancelUrl">): string | null {
  const absolute = (u: string) => /^https?:\/\/[^/\s]+/i.test(u ?? "")
  if (absolute(input.successUrl) && absolute(input.cancelUrl)) return null
  return "The checkout return URLs have no public origin — set NEXT_PUBLIC_APP_URL on the deployment (Vercel provides VERCEL_URL on its own deployments). The hosted checkout was NOT created; the in-app paywall collects after sign-in."
}

export async function createActivationCheckout(svc: any, input: ActivationCheckoutInput): Promise<ActivationCheckoutResult> {
  const urlRefusal = checkoutReturnUrlRefusal(input)
  if (urlRefusal) return { ok: false, error: urlRefusal, notConfigured: true }
  const { data: tier, error: tierErr } = await svc
    .from("subscription_tiers")
    .select("id, tier_name, display_name, monthly_price_cents, annual_price_cents, setup_fee_cents, is_active")
    .eq("id", input.tierId)
    .maybeSingle()
  if (tierErr) return { ok: false, error: `Plan tier read refused: ${tierErr.message}` }
  if (!tier) return { ok: false, error: "Plan tier not found — the activation checkout has no price to charge." }
  // A CUSTOM-PRICED tier (multi-location) is quoted by a person: its catalogue
  // amount is a placeholder and is never charged through a self-serve checkout
  // (wave 87C). Refused BEFORE any Stripe call.
  const customRefusal = customPricingCheckoutRefusal((tier as { tier_name?: string }).tier_name)
  if (customRefusal) return { ok: false, error: customRefusal, customPricing: true }
  // An UNSET catalogue price is not a $0 plan — it is the typed price_not_configured
  // state: refused before any Stripe call, platform staff told which row is empty.
  const priceRefusal = planPriceNotConfigured(tier as CheckoutTier, input.billingCycle)
  if (priceRefusal) {
    const { raisePriceNotConfiguredIncident } = await import("./price-not-configured")
    await raisePriceNotConfiguredIncident(svc, priceRefusal, { brokerageId: input.brokerageId })
    return { ok: false, error: priceRefusal.tenantMessage, priceNotConfigured: true }
  }

  const { data: brokerage, error: bErr } = await svc
    .from("brokerages").select("name, email").eq("id", input.brokerageId).maybeSingle()
  if (bErr) return { ok: false, error: `Brokerage read refused: ${bErr.message}` }
  if (!brokerage) return { ok: false, error: "Brokerage not found — nothing to activate." }

  // Reuse an existing Stripe customer (the staff door may have minted one).
  const { data: existingSub, error: subErr } = await svc
    .from("subscriptions").select("stripe_customer_id").eq("brokerage_id", input.brokerageId)
    .not("stripe_customer_id", "is", null).limit(1).maybeSingle()
  if (subErr) return { ok: false, error: `Subscription read refused: ${subErr.message}` }
  const customerId = (existingSub as { stripe_customer_id?: string | null } | null)?.stripe_customer_id ?? null

  const { lineItems, addInvoiceItems } = buildCheckoutConfig(tier as CheckoutTier, input.billingCycle, { waiveSetupFee: input.waiveSetupFee === true })
  const { data: platformRow } = await svc.from("platform_settings").select("collect_tax").limit(1).maybeSingle()
  const taxConfig = buildCheckoutTaxConfig((platformRow as { collect_tax?: boolean } | null)?.collect_tax === true)

  const setupFeeCents = input.waiveSetupFee === true ? 0 : Number((tier as { setup_fee_cents?: number | null }).setup_fee_cents ?? 0)
  const recurringCents = input.billingCycle === "annual"
    ? Number((tier as { annual_price_cents?: number | null }).annual_price_cents ?? 0)
    : Number((tier as { monthly_price_cents?: number | null }).monthly_price_cents ?? 0)

  // DISCOUNT (wave 141H) — code → Stripe validation → eligibility → `discounts`, through the ONE
  // resolver (lib/billing/discount-codes.ts). A refused code is an IMMEDIATE, specific refusal
  // BEFORE any session exists; a signup coupon rides along without the tenant retyping it; with
  // neither, Stripe's own page takes a promotion code (allow_promotion_codes — Stripe validates).
  // The line items are ad-hoc price_data (no catalogue product id), so a product-restricted
  // coupon is refused as such rather than silently dropped by Stripe at session creation.
  const { resolveDiscountForCheckout } = await import("./discount-codes")
  const discount = await resolveDiscountForCheckout(svc, {
    brokerageId: input.brokerageId, tier: String((tier as { tier_name: string }).tier_name), code: input.discountCode ?? null,
    productIds: [], amountCents: recurringCents + setupFeeCents, currency: "usd", customerId, isFirstTransaction: customerId ? null : true,
  })
  if (discount.status === "refused") return { ok: false, error: discount.message, discountRefused: true }
  const discountParams = discount.status === "applied" ? discount.params : { allow_promotion_codes: true as const }
  const metadata = {
    brokerage_id: input.brokerageId,
    tier_id: input.tierId,
    tier_name: String((tier as { tier_name: string }).tier_name),
    billing_cycle: input.billingCycle,
    setup_fee_cents: String(setupFeeCents),
    setup_fee_waived: input.waiveSetupFee === true ? "true" : "false",
    activation: "hosted_checkout",
  }

  try {
    const { getPlatformStripe } = await import("@/lib/stripe")
    const stripe = await getPlatformStripe()
    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      ...(customerId ? { customer: customerId } : { customer_email: (input.customerEmail ?? (brokerage as { email?: string | null }).email ?? undefined) || undefined }),
      ...(taxConfig as Record<string, never>),
      // One-time prices in subscription-mode line_items land on the initial
      // invoice only (Stripe Checkout docs) — that IS the setup fee.
      line_items: [...lineItems, ...addInvoiceItems] as never,
      // `discounts` and `allow_promotion_codes` are mutually exclusive on a Checkout Session.
      ...(discountParams as unknown as Record<string, never>),
      subscription_data: { metadata },
      metadata,
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
    })
    if (!session.url) return { ok: false, error: "Stripe returned no hosted checkout URL" }
    return {
      ok: true, url: session.url, sessionId: session.id, setupFeeCents, setupFeeWaived: input.waiveSetupFee === true, recurringCents,
      discount: discount.status === "applied" ? { code: discount.code, summary: discount.summary } : null,
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    // No platform Stripe credential is an honest "not configured", not a bug —
    // the tenant still exists and the in-app paywall collects when keys land.
    const notConfigured = /STRIPE_SECRET_KEY|no stripe|not configured|credential/i.test(msg)
    return { ok: false, error: `Activation checkout could not be created: ${msg}`, notConfigured }
  }
}

// ── PURE: the subscription-row patch from a normalized Stripe subscription ─────

export interface NormalizedStripeSub {
  stripeSubscriptionId: string
  stripeCustomerId: string | null
  tierId: string | null
  /** Already mapped to a value subscriptions.status can hold
   *  (lib/billing/stripe-status.ts toStoredSubscriptionStatus). null = a status
   *  we do not recognise; the patch then OMITS status so an unrecognised Stripe
   *  state cannot overwrite — or silently fail to overwrite — a real one. */
  status: string | null
  currentPeriodStart: number | null
  currentPeriodEnd: number | null
  trialEnd: number | null
  cancelAt: number | null
  /** SEAT FACTS (wave 79A) — present only when the caller derived them from
   *  the subscription ITEMS (lib/billing/seat-packages.ts). Absent ⇒ the patch
   *  leaves the seat columns alone, so a caller that did not look at the items
   *  can never zero a tenant's purchased seats by omission. */
  stripePriceId?: string | null
  stripeSeatItemId?: string | null
  seatPackages?: number
  extraSeats?: number
}

const iso = (unix: number | null): string | null => (unix ? new Date(unix * 1000).toISOString() : null)

/** Build the `subscriptions` row patch (never includes brokerage_id — the writer
 *  scopes by that). Pure + unit-testable. */
export function buildSubscriptionPatch(s: NormalizedStripeSub): Record<string, unknown> {
  const seatFacts = s.seatPackages !== undefined && s.extraSeats !== undefined
    ? {
        seat_packages: s.seatPackages,
        extra_seats: s.extraSeats,
        stripe_seat_item_id: s.stripeSeatItemId ?? null,
        ...(s.stripePriceId ? { stripe_price_id: s.stripePriceId } : {}),
      }
    : {}
  return {
    stripe_subscription_id: s.stripeSubscriptionId,
    stripe_customer_id: s.stripeCustomerId,
    tier_id: s.tierId,
    // Omitted entirely when null — see NormalizedStripeSub.status. Writing a
    // status the CHECK rejects is worse than writing none: the update is
    // discarded and the row keeps a stale 'active'.
    ...(s.status ? { status: s.status } : {}),
    current_period_start: iso(s.currentPeriodStart),
    current_period_end: iso(s.currentPeriodEnd),
    trial_end: iso(s.trialEnd),
    cancel_at: iso(s.cancelAt),
    ...seatFacts,
    updated_at: new Date().toISOString(),
  }
}

// ── IMPURE: the ONE brokerage-keyed writer (no duplicate rows) ─────────────────

export interface UpsertResult {
  action: "updated" | "inserted"
  id: string | null
  /** The row's status BEFORE this write (wave 99A) — the webhook emits the transition from it. */
  previousStatus?: string | null
}

/** A DIFFERENT Stripe subscription already in force for this brokerage, or null. "In force" is the ONE definition,
 *  isStripeBillingLive (lib/billing/stripe-status.ts): linked and not cancelled, so past_due / paused / incomplete count.
 *  TOMBSTONE (wave 160 F2): the narrower `.in("status", ["active", "trialing"])` rule that stood here merged onto it.
 *  A refused read throws — "none found" on it would let a second subscription take over the row. */
export async function otherLiveSubscription(svc: any, brokerageId: string, stripeSubscriptionId: string): Promise<{ id: string; stripe_subscription_id: string; stripe_customer_id: string | null } | null> {
  const { data, error } = await svc.from("subscriptions").select("id, stripe_subscription_id, stripe_customer_id, status")
    .eq("brokerage_id", brokerageId).limit(50)
  if (error) throw new Error(`subscription read refused: ${error.message}`)
  const rows = (data ?? []) as Array<{ id: string; stripe_subscription_id: string | null; stripe_customer_id: string | null; status: string | null }>
  if (rows.some((r) => r.stripe_subscription_id === stripeSubscriptionId)) return null
  return (rows.find(isStripeBillingLive) as { id: string; stripe_subscription_id: string; stripe_customer_id: string | null } | undefined) ?? null
}

/**
 * Link a Stripe subscription to a brokerage's ONE subscription row.
 * Resolution order (so a brokerage can never accumulate rows):
 *   1) an existing row already carrying this stripe_subscription_id → update it,
 *   2) else the brokerage's row that has NO stripe_subscription_id yet (the
 *      trialing row signup created) → link it,
 *   3) else the brokerage's most-recent row → update it,
 *   4) else insert a fresh row.
 */
export async function upsertBrokerageSubscription(
  svc: any,
  brokerageId: string,
  patch: Record<string, unknown>,
): Promise<UpsertResult> {
  const stripeSubId = patch.stripe_subscription_id as string | undefined

  const { data: rows, error: readError } = await svc
    .from("subscriptions")
    .select("id, stripe_subscription_id, status, created_at")
    .eq("brokerage_id", brokerageId)
    .order("created_at", { ascending: false })
    .limit(50)
  // A refused read is not "no row": inserting on it would mint a second subscription row.
  if (readError) throw new Error(`subscription read refused: ${readError.message}`)
  const list = (rows ?? []) as Array<{ id: string; stripe_subscription_id: string | null; status?: string | null }>

  const target =
    list.find((r) => stripeSubId && r.stripe_subscription_id === stripeSubId) ??
    list.find((r) => !r.stripe_subscription_id) ??
    list[0] ??
    null

  // THIS IS THE MONEY PATH — a discarded error here is a tenant who keeps paid
  // access for free. supabase-js RESOLVES on a rejected write ({ error }) rather
  // than throwing, so `await svc.from(...).update(...)` with the result thrown
  // away cannot tell "saved" from "the CHECK refused it". That is exactly how a
  // cancelled subscription kept a stale 'active' status: Stripe's 'canceled'
  // spelling was rejected and nobody heard. Surfaced now — loudly, and to the
  // caller, so a Stripe retry can actually re-deliver the event.
  if (target) {
    const { error } = await svc.from("subscriptions").update(patch).eq("id", target.id)
    if (error) {
      console.error("[billing] subscription UPDATE rejected — access state is now stale:", error.message, patch)
      throw new Error(`subscription update rejected: ${error.message}`)
    }
    return { action: "updated", id: target.id, previousStatus: target.status ?? null }
  }

  const { data: inserted, error: insertError } = await svc
    .from("subscriptions")
    .insert({ brokerage_id: brokerageId, created_at: new Date().toISOString(), ...patch })
    .select("id")
    .maybeSingle()
  if (insertError) {
    console.error("[billing] subscription INSERT rejected:", insertError.message, patch)
    throw new Error(`subscription insert rejected: ${insertError.message}`)
  }
  return { action: "inserted", id: (inserted as any)?.id ?? null, previousStatus: null }
}
