"use server"

import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { createClient } from "@/lib/supabase/server"
import { siteUrl } from "@/lib/platform/site-url"
import { getAgentContext } from "@/lib/identity/get-agent-context"
import { KernelEvent } from "@/lib/kernel/events"
import { toPlanTier } from "@/lib/billing/plan-tier"
import { isStripeBillingLive } from "@/lib/billing/stripe-status"
import { planCardAllowances } from "@/lib/usage/metric-labels"

// TRUE ADMIN GATE, brokerage-wide MONEY (billing): derived from THE finance
// roster (admin/broker/broker_owner — mirrors public.is_brokerage_finance_admin,
// m472) instead of a retyped list. 'superadmin'/'super_admin' were dead here —
// tested against users.user_type, where 0 live rows store either spelling.
import { BROKERAGE_FINANCE_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"
const BILLING_ADMIN_ROLES = BROKERAGE_FINANCE_ADMIN_USER_TYPES

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// WAVE 159 resume (lane 159A1 — owner ruling OC-2, ADDENDUM §E/§K; owner canary 3 "Office broker opens ONLY office billing").
// "An office broker can open their own office's billing page (read); payment-method changes, refunds and tenant-wide payment
// authority stay with the finance/owner tiers; never another office's invoices or payouts." The roster above answers WHICH SEAT;
// it never answered WHICH OFFICE: every broker of a multi-office tenant opened the tenant's Stripe portal, cancelled the
// subscription, started a checkout and read the tenant's invoices. Every door in this file now also asks lane 159A0's ONE
// office-billing rule (lib/auth/agent-work-oversight.ts assertOfficeBillingReach) with the SESSION's own ids:
//   · the tenant's own account (`locationId: null`) — the subscription, the plan, the payment method, the invoices from the
//     platform — is opened by a TENANT-WIDE books seat only (a tenant leadership grant, the owner of record, or any books seat of
//     a tenant with fewer than two active offices: nothing to narrow, so no single-office tenant loses a door);
//   · a change of payment (portal, checkout, cancel, save offer, plan, seats, discount, producer exemption) needs that same
//     tenant scope;
//   · an office broker opens their OWN office's billing (getOfficeBillingViewAction) and nothing else.
// The commerce doors keep their roster (team lead included, CLAUDE.md §4 TENANT_COMMERCE_ADMIN_USER_TYPES); a BOOKS seat there is
// additionally held to the tenant scope, so an office broker cannot buy seats or change the plan for the whole tenant.
// Not exported ("use server": every export is a public endpoint). Fails closed: a blind read refuses.
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function tenantBillingReach(
  viewer: { userId: string; brokerageId: string; userType: string | null | undefined },
  act: "read" | "change_payment",
): Promise<{ ok: true } | { ok: false; error: string }> {
  const [{ createServiceClient }, { assertOfficeBillingReach }] = await Promise.all([import("@/lib/supabase/service"), import("@/lib/auth/agent-work-oversight")])
  const r = await assertOfficeBillingReach(createServiceClient(), viewer, { locationId: null, act })
  return r.ok ? { ok: true } : { ok: false, error: r.error }
}

/**
 * Open the Stripe billing portal for the caller's brokerage — self-serve card /
 * invoices / cancellation, parity with the vendor flow (one shared implementation).
 */
export async function createBrokerageBillingPortalAction(returnUrl?: string): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: "Unauthenticated" }
  const { data: u } = await supabase.from("users").select("user_type, brokerage_id").eq("id", user.id).maybeSingle()
  if (!u?.brokerage_id) return { ok: false, error: "Brokerage not configured" }
  if (!BILLING_ADMIN_ROLES.has((u as any).user_type ?? "")) return { ok: false, error: "Only an admin/broker can manage billing" }
  // OC-2: the portal changes the card and cancels — the tenant's payment authority, never an office broker's.
  const reach = await tenantBillingReach({ userId: user.id, brokerageId: u.brokerage_id as string, userType: (u as any).user_type }, "change_payment")
  if (!reach.ok) return { ok: false, error: reach.error }

  const { data: sub } = await supabase.from("subscriptions").select("stripe_customer_id").eq("brokerage_id", u.brokerage_id).not("stripe_customer_id", "is", null).order("created_at", { ascending: false }).limit(1).maybeSingle()
  // THE ONE PUBLIC-ORIGIN RESOLVER (wave 148, lane 148A): a bare NEXT_PUBLIC_APP_URL handed Stripe a relative return_url when unset.
  const base = returnUrl ?? siteUrl()
  if (!/^https?:\/\//i.test(base)) return { ok: false, error: "The billing portal needs the app's public address — set NEXT_PUBLIC_APP_URL on the deployment." }
  try {
    const { createBillingPortalUrl } = await import("@/lib/billing/stripe-portal")
    return { ok: true, url: await createBillingPortalUrl((sub as any)?.stripe_customer_id, `${base}/dashboard/admin/billing`) }
  } catch (err: any) {
    return { ok: false, error: err?.message ?? "Could not open the billing portal" }
  }
}

// ─── CANCELLATION SAVE-OFFER ─────────────────────────────────────────────────
// The retention step before cancel. The offer coupon is configured by platform
// staff (platform_settings.retention_offer → a platform_coupons code); a tenant
// is only ever shown an offer they are actually eligible to redeem (same rules
// as a manual redemption — lib/platform/save-offer.ts). Honest empty: no offer
// configured or ineligible ⇒ { offer: null } and the cancel flow proceeds.

async function requireTenantBillingAdmin(act: "read" | "change_payment"): Promise<
  | { ok: true; userId: string; brokerageId: string }
  | { ok: false; error: string }
> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: "Unauthenticated" }
  const { data: u } = await supabase.from("users").select("user_type, brokerage_id").eq("id", user.id).maybeSingle()
  if (!u?.brokerage_id) return { ok: false, error: "Brokerage not configured" }
  if (!BILLING_ADMIN_ROLES.has((u as any).user_type ?? "")) return { ok: false, error: "Only an admin/broker can manage billing" }
  // OC-2: the cancellation save-offer is the tenant account's — never an office broker's.
  const reach = await tenantBillingReach({ userId: user.id, brokerageId: u.brokerage_id as string, userType: (u as any).user_type }, act)
  if (!reach.ok) return { ok: false, error: reach.error }
  return { ok: true, userId: user.id, brokerageId: u.brokerage_id as string }
}

/** Load the save-offer context for the caller's brokerage: config + coupon +
 *  tier price + prior-redemption flag, resolved through the pure layer. */
async function loadSaveOfferResolution(brokerageId: string) {
  const { createServiceClient } = await import("@/lib/supabase/service")
  const { resolveRetentionOfferConfig, resolveSaveOffer } = await import("@/lib/platform/save-offer")
  const svc = createServiceClient()

  // retention_offer column may not be migrated yet — fail soft to "not configured".
  let rawConfig: any = null
  try {
    const { data } = await svc.from("platform_settings").select("retention_offer").limit(1).maybeSingle()
    rawConfig = (data as any)?.retention_offer
  } catch { rawConfig = null }
  const config = resolveRetentionOfferConfig(rawConfig)

  const [brokerageRes, subRes] = await Promise.all([
    svc.from("brokerages").select("plan_tier").eq("id", brokerageId).maybeSingle(),
    svc
      .from("subscriptions")
      .select("id, stripe_subscription_id, status, subscription_tiers:tier_id(monthly_price_cents)")
      .eq("brokerage_id", brokerageId)
      .in("status", ["active", "trialing", "past_due"])
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ])

  let coupon: any = null
  let existingRedemption = false
  if (config.couponCode) {
    const { data: couponRow } = await svc
      .from("platform_coupons")
      .select("id, code, description, percent_off, amount_off_cents, duration, duration_months, applies_to_tier, max_redemptions, redeemed_count, expires_at, active, stripe_coupon_id")
      .eq("code", config.couponCode)
      .maybeSingle()
    coupon = couponRow ?? null
    if (coupon) {
      const { data: existing } = await svc
        .from("platform_coupon_redemptions")
        .select("id")
        .eq("coupon_id", coupon.id)
        .eq("brokerage_id", brokerageId)
        .maybeSingle()
      existingRedemption = !!existing
    }
  }

  // plan_tier only — the save-offer a churning tenant is shown must key off the
  // tier they are actually BILLED on, not an unmaintained twin (m306).
  const tier = toPlanTier((brokerageRes.data as any)?.plan_tier)
  const monthlyPriceCents = Number((subRes.data as any)?.subscription_tiers?.monthly_price_cents ?? 0)
  const resolution = resolveSaveOffer({
    config, coupon, tier, monthlyPriceCents, existingRedemption, now: new Date(),
  })
  return { resolution, coupon, subscription: subRes.data as any, svc }
}

export async function getCancellationSaveOfferAction(): Promise<
  | { ok: true; offer: import("@/lib/platform/save-offer").SaveOffer | null }
  | { ok: false; error: string }
> {
  const gate = await requireTenantBillingAdmin("read")
  if (!gate.ok) return { ok: false, error: gate.error }
  try {
    const { resolution } = await loadSaveOfferResolution(gate.brokerageId)
    return { ok: true, offer: resolution.offer ?? null }
  } catch (err: any) {
    return { ok: false, error: err?.message ?? "Could not load the save-offer" }
  }
}

/**
 * Accept the save-offer INSTEAD of cancelling. The offer is re-derived
 * server-side (the client never picks the coupon): redemption row first
 * (UNIQUE(coupon_id, brokerage_id) is the concurrency guard), derived
 * redeemed_count, then the discount is pushed to Stripe when both the coupon
 * and the subscription are live there (mock/unconfigured ⇒ honest skip; the
 * ledger row is still the source of intent). Audited to audit_log.
 */
export async function acceptCancellationSaveOfferAction(): Promise<
  | { ok: true; summary: string }
  | { ok: false; error: string }
> {
  const gate = await requireTenantBillingAdmin("change_payment")
  if (!gate.ok) return { ok: false, error: gate.error }

  try {
    const { resolution, coupon, subscription, svc } = await loadSaveOfferResolution(gate.brokerageId)
    if (!resolution.offer || !coupon) {
      const detail = resolution.offer ? null : (resolution as { detail?: string }).detail
      return { ok: false, error: detail || "No save-offer is available for this account" }
    }

    // 1+2) Redemption row first (UNIQUE is the double-redeem guard), then redeemed_count =
    // COUNT(ledger) — the ONE writer (wave 141H: lib/billing/discount-codes.ts
    // recordCouponRedemption; the inline two-write copy that stood here is TOMBSTONED there).
    const { recordCouponRedemption } = await import("@/lib/billing/discount-codes")
    const redemption = await recordCouponRedemption(svc, { couponId: coupon.id, brokerageId: gate.brokerageId, redeemedBy: gate.userId, fallbackCount: coupon.redeemed_count ?? 0 })
    if (!redemption.ok) return { ok: false, error: redemption.error ?? "The offer could not be recorded" }
    if (redemption.already) return { ok: false, error: "This offer was already redeemed for your account" }

    // 3) Push the discount to Stripe (skips honestly when mock/unlinked).
    const { stripeApplyCoupon } = await import("@/lib/billing/stripe-subscription-ops")
    const stripeRes = await stripeApplyCoupon(subscription?.stripe_subscription_id, coupon.stripe_coupon_id)
    if (stripeRes.error) console.error("[save-offer] Stripe discount apply failed (ledger row kept):", stripeRes.error)

    // 4) Audit — a retention acceptance is a billing event.
    await sentinelWrite(svc, svc.from("audit_log").insert({
      user_id: gate.userId,
      action: "retention_offer_accepted",
      entity_type: "subscription",
      entity_id: subscription?.id ?? null,
      after: {
        brokerage_id: gate.brokerageId,
        coupon_code: coupon.code,
        summary: resolution.offer.summary,
        stripe_applied: stripeRes.applied,
        stripe_skipped: stripeRes.skipped,
      },
    }), { table: "audit_log", flow: "retention_offer_audit", brokerageId: gate.brokerageId, reason: "audit of a retention acceptance whose ledger row already landed" })

    const { revalidatePath } = await import("next/cache")
    revalidatePath("/settings/billing")
    return { ok: true, summary: resolution.offer.summary }
  } catch (err: any) {
    return { ok: false, error: err?.message ?? "Could not apply the offer" }
  }
}

// ─── GET SUBSCRIPTION TIERS ──────────────────────────────────────────────────
export async function getSubscriptionTiers() {
  const supabase = await createClient()

  const { data: tiers, error } = await supabase
    .from("subscription_tiers")
    .select("*")
    .eq("is_active", true)
    .order("monthly_price_cents", { ascending: true })

  if (error) throw error

  // THE PLAN'S ALLOWANCES — plan_limits rows (authenticated-readable; the live catalogue is
  // 17 metrics × 4 tiers), grouped by tier and folded to the MEASURED ones a plan card may
  // name (lib/usage/metric-labels.ts:planCardAllowances). The upgrade modal used to look for
  // `features.ai_calls_monthly` / `storage_gb` / `video_minutes_monthly` — keys the live
  // features object does not carry — so the plan-comparison cards promised no allowance at
  // all. A refused read degrades to "no allowances listed" (the tier cards still render), never
  // to an invented number.
  const { data: limitRows, error: limitsError } = await supabase
    .from("plan_limits")
    .select("plan_tier, metric, limit_value")
  const byTier = new Map<string, Array<{ metric: string; limit_value: number | string | null }>>()
  if (!limitsError) {
    for (const r of limitRows ?? []) {
      const list = byTier.get(r.plan_tier) ?? []
      list.push({ metric: r.metric, limit_value: r.limit_value })
      byTier.set(r.plan_tier, list)
    }
  }
  return (tiers || []).map((t) => ({ ...t, allowances: planCardAllowances(byTier.get(t.tier_name) ?? []) }))
}

// ─── GET CURRENT SUBSCRIPTION ────────────────────────────────────────────────
export async function getCurrentSubscription(_brokerageId?: string) {
  // AUTH GATE — was returning any brokerage's subscription by id.
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId) {
    return null
  }
  // OC-2 (canary 3): the tenant's subscription is the tenant account — an office broker opens their office's billing instead.
  const reach = await tenantBillingReach({ userId: ctx.userId as string, brokerageId: ctx.brokerageId, userType: ctx.userType }, "read")
  if (!reach.ok) return null

  const supabase = await createClient()

  const { data: subscription, error } = await supabase
    .from("subscriptions")
    .select(`
      *,
      subscription_tiers:tier_id(*)
    `)
    .eq("brokerage_id", ctx.brokerageId)
    .in("status", ["active", "trialing", "past_due"])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error) throw error
  return subscription
}

// ─── GET BILLING USAGE — REMOVED (wave 143J, orphan doctrine §1.1) ──────────────
// `getBillingUsage` DELETED. Its one caller was app/settings/billing/page.tsx, which drew the
// "Usage This Period" bars from a billing_usage row set against allowances the PAGE invented
// (`features.ai_calls_monthly || 1000`, `storage_gb || 5`, `video_minutes_monthly || 60` — keys
// the live tier features object does not carry). SURVIVOR: app/actions/usage-overview.ts
// `loadUsageOverview`, which joins the plan's real plan_limits rows to usage_counters (+ live
// stock counts) and which the page now renders. Merged BEFORE deleting: the period-keyed read rule
// (lib/usage/period.ts — the start identifies the month) is already carried by the survivor
// (usage-overview.ts reads usage_counters on period_start alone). billing_usage itself stays the
// invoice/overage projection's table (lib/kernel/billing.ts recordUsageEvent is its writer).

// ─── GET INVOICE HISTORY ─────────────────────────────────────────────────────
export async function getInvoiceHistory(_brokerageId?: string, year?: number) {
  // AUTH GATE — was returning any brokerage's invoice history (PII +
  // financial data).
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId) return []
  // OC-2 (canary 3): the platform's invoices to the tenant are the tenant account's — never an office broker's.
  const reach = await tenantBillingReach({ userId: ctx.userId as string, brokerageId: ctx.brokerageId, userType: ctx.userType }, "read")
  if (!reach.ok) return []
  const supabase = await createClient()

  let query = supabase
    .from("billing_invoices")
    .select("*")
    .eq("brokerage_id", ctx.brokerageId)
    .order("invoice_date", { ascending: false })

  if (year) {
    const startOfYear = `${year}-01-01`
    const endOfYear = `${year}-12-31`
    query = query.gte("invoice_date", startOfYear).lte("invoice_date", endOfYear)
  }

  const { data: invoices, error } = await query

  if (error) throw error
  return invoices || []
}

// ─── START SUBSCRIPTION CHECKOUT ─────────────────────────────────────────────
export async function startSubscriptionCheckout(
  _brokerageId: string, // ignored — derived from session
  tierId: string,
  billingCycle: "monthly" | "annual",
  /** wave 141H: a discount code typed in the upgrade modal. Absent → the signup coupon on the
   *  account applies when one exists; with neither, the embedded page takes a Stripe promotion
   *  code itself (allow_promotion_codes). A refused code THROWS the tenant's sentence before any
   *  Stripe customer or session exists. */
  discountCode?: string | null,
) {
  // AUTH GATE — was creating Stripe checkout sessions on any brokerage id,
  // letting a caller initiate paid subscription changes for tenants they
  // don't belong to. Now scoped to caller's brokerage + admin role only.
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId) {
    throw new Error("Unauthorized")
  }

  const supabase = await createClient()

  const { data: u } = await supabase
    .from("users")
    .select("user_type")
    .eq("id", ctx.userId)
    .maybeSingle()
  const userType = u?.user_type ?? ctx.userType
  if (!BILLING_ADMIN_ROLES.has(userType)) {
    throw new Error("Forbidden: admin only")
  }
  // OC-2: a checkout obligates the whole tenant to pay — the tenant's payment authority only.
  const reach = await tenantBillingReach({ userId: ctx.userId as string, brokerageId: ctx.brokerageId, userType }, "change_payment")
  if (!reach.ok) throw new Error(reach.error)

  const brokerageId = ctx.brokerageId

  // ONE SUBSCRIPTION PER TENANT (wave 160 F2a): refused HERE, before any Stripe customer or session — the screen is not the
  // gate. Service client after the gate: an RLS-filtered empty read would read as "nothing live". A refused read refuses.
  const { data: subRows, error: subRowsError } = await createServiceClient()
    .from("subscriptions")
    .select("status, stripe_subscription_id, stripe_customer_id")
    .eq("brokerage_id", brokerageId)
    .limit(50)
  if (subRowsError) throw new Error("Your current subscription could not be checked, so no checkout was started. Please try again.")
  const ownRows = (subRows ?? []) as Array<{ status: string | null; stripe_subscription_id: string | null; stripe_customer_id: string | null }>
  if (ownRows.some(isStripeBillingLive)) {
    throw new Error("You already have a subscription. Use Change plan to move it — a second checkout would bill you twice.")
  }

  // Get the tier
  const { data: tier, error: tierError } = await supabase
    .from("subscription_tiers")
    .select("*")
    .eq("id", tierId)
    .single()

  if (tierError || !tier) throw new Error("Tier not found")
  // A custom-priced tier (multi-location) is quoted by a person — refused
  // BEFORE any Stripe customer or session is created (wave 87C).
  const { customPricingCheckoutRefusal } = await import("@/lib/billing/plan-catalog")
  const customRefusal = customPricingCheckoutRefusal((tier as { tier_name?: string }).tier_name)
  if (customRefusal) throw new Error(customRefusal)
  // price_not_configured (wave 140J): an unset catalogue price is refused BEFORE any
  // Stripe customer or session exists — the same pure check the hosted checkout
  // asks (lib/billing/subscription-activation.ts planPriceNotConfigured), and the
  // same platform incident. Never a $0 or invented charge.
  const { planPriceNotConfigured } = await import("@/lib/billing/subscription-activation")
  const priceRefusal = planPriceNotConfigured(tier as any, billingCycle)
  if (priceRefusal) {
    const { raisePriceNotConfiguredIncident } = await import("@/lib/billing/price-not-configured")
    await raisePriceNotConfiguredIncident(createServiceClient(), priceRefusal, { brokerageId })
    throw new Error(priceRefusal.tenantMessage)
  }

  // Get brokerage info for customer
  const { data: brokerage, error: brokerageError } = await supabase
    .from("brokerages")
    .select("name, email")
    .eq("id", brokerageId)
    .single()

  if (brokerageError || !brokerage) throw new Error("Brokerage not found")

  // An existing Stripe customer (a cancelled tenant coming back) is reused — from the rows read above.
  let customerId = ownRows.find((ownSub) => ownSub.stripe_customer_id)?.stripe_customer_id ?? undefined

  // DISCOUNT (wave 141H): code → Stripe validation → eligibility → `discounts`, through the ONE
  // resolver (lib/billing/discount-codes.ts) — BEFORE a customer or session exists, so a refusal
  // has no side effect. Ad-hoc price_data lines carry no catalogue product (productIds []).
  const { resolveDiscountForCheckout } = await import("@/lib/billing/discount-codes")
  const discount = await resolveDiscountForCheckout(createServiceClient(), {
    brokerageId, tier: String(tier.tier_name ?? ""), code: discountCode ?? null, productIds: [],
    amountCents: Number(billingCycle === "annual" ? tier.annual_price_cents : tier.monthly_price_cents) + Number(tier.setup_fee_cents ?? 0),
    currency: "usd", customerId: customerId ?? null, isFirstTransaction: customerId ? null : true,
  })
  if (discount.status === "refused") throw new Error(discount.message)
  const discountParams = discount.status === "applied" ? discount.params : { allow_promotion_codes: true as const }

  // WAVE 155 (lane 155R21, LAW 5): ONE receipt per checkout session opened — FINANCIAL (it starts a paid subscription change for the
  // tenant). Session user and tenant (CLAUDE.md §4); subject the brokerage. No key: a person who closes the modal and opens it again
  // gets a new session. Every refusal above (custom tier, unset price, refused code) happens BEFORE the claim and leaves no row. A
  // refusing ledger changes nothing; a non-acting claim throws instead of returning a value of another shape.
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const opened = await ledgerSessionAction({ brokerageId, action: "billing.subscription_checkout.start", actor: { type: "user", userId: ctx.userId, agentId: ctx.agentId }, subject: { type: "brokerage", id: brokerageId }, riskClass: "FINANCIAL", reasonCode: "HUMAN_REQUESTED", detail: { tier_name: tier.tier_name ?? null, billing_cycle: billingCycle, discount: discount.status, new_customer: !customerId } }, async (): Promise<{ clientSecret: string | null }> => {
  // Create customer if not exists
  if (!customerId) {
    const { stripe } = await import("@/lib/stripe")
    const customer = await stripe.customers.create({
      email: brokerage.email || undefined,
      name: brokerage.name,
      metadata: {
        brokerage_id: brokerageId,
      },
    }, { idempotencyKey: `vip-customer-${brokerageId}` }) // two tabs of a first-time tenant get the SAME customer (Stripe, 24h)
    customerId = customer.id
  }

  const { stripe } = await import("@/lib/stripe")

  // Collect the recurring plan + a one-time SETUP FEE on the first invoice.
  const { buildCheckoutConfig, buildCheckoutTaxConfig } = await import("@/lib/billing/subscription-activation")
  const { lineItems, addInvoiceItems } = buildCheckoutConfig(tier as any, billingCycle)

  // Stripe Tax rides the platform flag (requires a live Stripe Tax registration).
  const { data: platformRow } = await supabase.from("platform_settings").select("collect_tax").limit(1).maybeSingle()
  const taxConfig = buildCheckoutTaxConfig((platformRow as any)?.collect_tax === true)

  // ONE OPEN SUBSCRIPTION CHECKOUT PER CUSTOMER (wave 160 F2): a second tab's session is expired before this one opens,
  // so it cannot be paid too. Every refusal stops here — a session we could not expire could still be completed.
  const open = await stripe.checkout.sessions.list({ customer: customerId, status: "open", limit: 100 })
  if (open.has_more) throw new Error("Too many checkouts are still open for your account — please try again later.")
  for (const other of open.data) {
    if (other.mode === "subscription") await stripe.checkout.sessions.expire(other.id)
  }

  // Create checkout session for subscription
  const session = await stripe.checkout.sessions.create({
    customer: customerId,
    ui_mode: "embedded",
    mode: "subscription",
    ...(taxConfig as any),
    // The one-time setup fee rides line_items (a non-recurring price lands on
    // the FIRST invoice only in subscription mode). Lane 79D: it was passed as
    // subscription_data.add_invoice_items, a parameter Checkout Sessions reject
    // — see lib/billing/subscription-activation.ts CheckoutConfig.
    line_items: [...lineItems, ...addInvoiceItems] as any,
    // `discounts` and `allow_promotion_codes` are mutually exclusive on a Checkout Session.
    ...(discountParams as any),
    subscription_data: {
      metadata: {
        brokerage_id: brokerageId,
        tier_id: tierId,
        tier_name: tier.tier_name,
      },
    },
    // Also stamp the session so checkout.session.completed can resolve the tenant.
    metadata: { brokerage_id: brokerageId, tier_id: tierId, tier_name: tier.tier_name },
    redirect_on_completion: "never",
  })

  return { clientSecret: session.client_secret }
  })
  if (!("clientSecret" in opened)) throw new Error(opened.error ?? "The checkout could not be started — please try again.")
  return opened.clientSecret
}

// ─── CANCEL SUBSCRIPTION ─────────────────────────────────────────────────────
export async function cancelSubscription(subscriptionId: string) {
  // CRITICAL: was previously open — any caller could cancel any
  // brokerage's Stripe subscription by passing its id. Require admin
  // role + verify the subscription belongs to caller's brokerage.
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId) throw new Error("Unauthorized")
  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc = createServiceClient()
  // The seat type is read from the row, the tenant from the session.
  const { data: u, error: uErr } = await svc.from("users").select("user_type").eq("id", ctx.userId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
  if (uErr) throw new Error("Your seat could not be read, so nothing was changed. Please try again.")
  // OC-2 + wave 160 LP2: the owner of record, or the tenant-wide payment authority — never an office broker.
  const { assertSubscriptionCancelReach } = await import("@/lib/auth/agent-work-oversight")
  const reach = await assertSubscriptionCancelReach(svc, { userId: ctx.userId as string, brokerageId: ctx.brokerageId, userType: u?.user_type ?? ctx.userType })
  if (!reach.ok) throw new Error(reach.error)

  const { data: subscription, error } = await svc
    .from("subscriptions")
    .select("stripe_subscription_id, brokerage_id, current_period_end")
    .eq("id", subscriptionId)
    .eq("brokerage_id", ctx.brokerageId)
    .single()

  if (error || !subscription?.stripe_subscription_id) {
    throw new Error("Subscription not found")
  }

  // Cancel at period end in Stripe, ledgered. The local cancel_at is the date the service ENDS (Stripe's), never "now".
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const stripeAnswer = await ledgerSessionAction(
    { brokerageId: ctx.brokerageId, action: "billing.subscription.cancel_at_period_end", actor: { type: "user", userId: ctx.userId as string }, subject: { type: "subscription", id: subscriptionId }, riskClass: "FINANCIAL", reasonCode: "HUMAN_REQUESTED", detail: { basis: reach.basis } },
    async () => {
      const { stripe } = await import("@/lib/stripe")
      const r = await stripe.subscriptions.update(subscription.stripe_subscription_id as string, { cancel_at_period_end: true })
      return { ok: true as const, cancelAt: (r as { cancel_at?: number | null } | null)?.cancel_at ?? null }
    },
  )
  const cancelAt = (stripeAnswer as { cancelAt?: number | null } | null)?.cancelAt
  const endsAt = cancelAt ? new Date(cancelAt * 1000).toISOString() : (subscription.current_period_end as string | null)

  const { data: written, error: updateError } = await svc
    .from("subscriptions")
    .update({ cancel_at: endsAt, updated_at: new Date().toISOString() })
    .eq("id", subscriptionId)
    .eq("brokerage_id", ctx.brokerageId)
    .select("id")

  if (updateError || (written ?? []).length === 0) throw new Error("Your cancellation reached the payment provider, but our record was not updated. Contact support; you will not be charged again.")

  // BUILT (orphan doctrine §1.2 — no duplicate existed, the capability is wanted).
  // `KernelEvent` was imported at the top of this file and read by NOTHING — a dead
  // import that is the stub of exactly this wire. lib/kernel/events.ts:409
  // SUBSCRIPTION_CANCELLED was declared and emitted by NOBODY, so the one lifecycle
  // transition a tenant cares most about never reached the reactor, while
  // events.ts:9 states the rule: "every lifecycle state transition maps to exactly
  // one KernelEvent". The reader half already exists — lib/kernel/emit.ts:59
  // emitKernelEvent writes lifecycle_events AND fans out to notifications, marketing
  // triggers and sequences — so this closes the pair rather than adding a new one.
  //
  // Best-effort, matching app/actions/auth/signup-brokerage.ts:465 (SUBSCRIPTION_CREATED):
  // the Stripe cancel and the local row already landed above; a fan-out failure must
  // not turn a completed cancellation into a thrown error the caller retries.
  try {
    const { emitKernelEvent } = await import("@/lib/kernel/emit")
    await emitKernelEvent({
      event:       KernelEvent.SUBSCRIPTION_CANCELLED,
      brokerageId: ctx.brokerageId,
      entityType:  "subscription",
      entityId:    subscriptionId,
      metadata:    { cancel_at_period_end: true, cancelled_by: ctx.userId, stripe_subscription_id: subscription.stripe_subscription_id },
    })
  } catch (err) {
    console.warn("[cancelSubscription] SUBSCRIPTION_CANCELLED emit failed:", (err as any)?.message)
  }

  // 02 §5: every cancellation is confirmed by email, on the billing rail (once per subscription and end date). Best-effort: the
  // cancellation above already stands, and an email that does not go out tells platform billing.
  try {
    const { sendCancellationConfirmation } = await import("@/lib/billing/stripe-subscription-ops")
    await sendCancellationConfirmation(svc, { id: subscriptionId, brokerage_id: ctx.brokerageId }, endsAt)
  } catch (err) {
    console.warn("[cancelSubscription] cancellation confirmation not sent:", (err as any)?.message)
  }

  // Revalidate inside function to avoid module-level server dependency
  const { revalidatePath } = await import("next/cache")
  revalidatePath("/settings/billing")

  return { success: true }
}

// ═══════════════════════════════════════════════════════════════════════════════
// PLATFORM (CROSS-TENANT) BILLING
// ═══════════════════════════════════════════════════════════════════════════════
//
// Everything below this line reads or writes ACROSS EVERY TENANT. The gate is
// lib/auth/platform-guard.ts:requirePlatformCapability — the ONE gate that
// resolves platform_role the canonical way and answers from the capability map
// (+ superadmin overrides). It is NOT interchangeable with a tenant-role list:
// 'admin' and 'broker' are TENANT user_types in this schema, so a list like
// ["superadmin","admin","broker"] hands every brokerage's broker the whole
// platform's revenue. The previous gate here checked (user_type ?? role) against
// two superadmin spellings — closer, but it ignored platform_role entirely, so a
// real platform 'admin' employee was locked out while the capability-override
// table that is supposed to govern them was never consulted.
//
// ── TOMBSTONE (orphan doctrine §1.1) — BURN-C, 2026-09-04 ────────────────────
//
// Three cross-tenant billing actions stood here, complete, correctly gated and
// called by NOTHING. Lane G4 measured each against its survivor on 2026-08-28,
// named what the survivors were missing, and then left all three in place — so
// the census kept reporting them and the merge never happened. It happens here.
//
//   getAllBrokeragesBilling → lib/platform/subscription-oversight.ts:loadSubscriptionOversight
//     Nothing to merge. The survivor returns the same tenant/tier/status/MRR per
//     brokerage and additionally CLASSIFIES each one into an operational state
//     with an attention flag. Deleted outright (§1.3).
//
//   getDelinquentAccounts → lib/platform/subscription-oversight.ts:loadSubscriptionOversight
//     MERGED FIRST, THEN DELETED. The survivor's past-due set was already
//     broader (it detects past_due from subscriptions.status AND from the latest
//     unpaid invoice, where this one filtered `status = 'past_due'` alone), but
//     it did not carry the brokerage EMAIL — the dunning contact, which on a
//     collections queue is the actionable half. `email` is now a field on
//     SubscriptionOversightRow, selected in loadSubscriptionOversight, and
//     rendered on each attention row at
//     app/dashboard/superadmin/subscriptions/page.tsx.
//
//   manualTierOverride → app/actions/superadmin/brokerage-management.ts:changeBrokerageTierAction
//     MERGED FIRST, THEN DELETED. G4 verified live that subscription_tiers holds
//     exactly the four rows the survivor's CanonicalTier union names, so this
//     action reached no tier the survivor cannot, and the survivor is otherwise
//     strictly fuller (brokerages.plan_tier AND subscriptions.tier_id, the Stripe
//     price swap, the ai_subscription_tier entitlement row, the
//     SUBSCRIPTION_UPGRADED/DOWNGRADED kernel events, superadmin_audit_log). The
//     one thing only this copy had was the MANDATORY 10-char reason on a price
//     change; the survivor took `reason?` and wrote null. That gate now lives on
//     changeBrokerageTierAction (params.reason is required, 10-char floor, and
//     both the audit-log row and the kernel event carry the validated string),
//     and its caller at
//     app/dashboard/superadmin/brokerages/[id]/brokerage-actions.tsx:applyTierChange
//     checks it before the round trip.
//
// The requirePlatformCapability import went with them: these three were its only
// users in this file. Everything left here is TENANT-scoped and gates on
// BROKERAGE_FINANCE_ADMIN_USER_TYPES / getAgentContext instead, so nothing in
// app/actions/billing.ts reads across tenants any more — the cross-tenant reads
// now live behind the platform capability in lib/platform/ and app/actions/superadmin/.

// ═════════════════════════════════════════════════════════════════════════════
// THE SEAT DOOR (wave 79A) — owner verbatim: "if the tenant hits a limit they
// will be able to either upgrade to a higher tier (or lower tier if their
// business changes) or buy more seats. subscriptions will be setup in stripe
// so they sync."
//
// Three tenant-side actions on the survivors: the ONE gate (seatGate) for
// the door, stripeSwapPrice for a tier change, stripeSetSeatPackages for a
// package (a quantity on the tier's seat price — a second Stripe subscription
// item, prorated). Tenant from the SESSION; the gate is the COMMERCE roster
// (may obligate the brokerage to pay). Stripe is written FIRST and the row
// only after Stripe accepted — the webhook re-syncs the same row from the
// same items, so a missed local write is repaired, never invented. Every row
// write is COUNTED (§3) and every door use is audited.
// ═════════════════════════════════════════════════════════════════════════════

import { TENANT_COMMERCE_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"
import { createServiceClient } from "@/lib/supabase/service"
import { seatGate, resolveSeatUsage, resolveCatalogSeatLimits, resolveTenantSeatTerms, setLicensedProducerExemption, resolveSeatLedger, previewSeatPackageChange, isNotCountedRow, readAccountSetupGaps, ACCOUNT_SETUP_GAP_WORDS, COORDINATOR_SETUP_HREF, type SeatLedger, type SeatPackageChangePreview } from "@/lib/kernel/seat-usage"
import { isCanonicalTier, TIER_ORDER, TIER_LABELS, LICENSED_SEAT_ROLES, effectiveSeatLimit, parseSeatOverride, type SeatDecision, type SeatPath } from "@/lib/kernel/tier-role-matrix"
import { seatPackageSellable, monthlyPriceOnRecord, isCustomPricedTier } from "@/lib/billing/plan-catalog"
import { stripeSwapPrice, stripeSetSeatPackages, stripeKeyMode } from "@/lib/billing/stripe-subscription-ops"
import { syncBrokeragePlanTier } from "@/lib/billing/sync-plan-tier"

/** The commerce door. `act` defaults to the STRICTER "change_payment" (OC-2: a books seat of a multi-office tenant must hold the
 *  tenant scope), so a door that names no act is judged as a payment change, never as a read; only the seat door's read names "read". */
async function requireTenantCommerceAdmin(act: "read" | "change_payment" = "change_payment"): Promise<
  | { ok: true; userId: string; email: string | null; brokerageId: string; userType: string | null }
  | { ok: false; error: string }
> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: "Unauthenticated" }
  const { data: u, error } = await supabase.from("users").select("user_type, brokerage_id, email").eq("id", user.id).maybeSingle()
  if (error) return { ok: false, error: `Seat door could not read your account: ${error.message}` }
  if (!u?.brokerage_id) return { ok: false, error: "Brokerage not configured" }
  if (!TENANT_COMMERCE_ADMIN_USER_TYPES.has(String((u as any).user_type ?? "").toLowerCase())) {
    return { ok: false, error: "Only a broker, owner, admin or team lead can change the plan or buy seats" }
  }
  // OC-2: a BOOKS seat (broker / broker_admin / broker_owner / admin) acts on the tenant's plan and seats only with the tenant
  // scope — an office broker of a multi-office tenant reads their office's billing and does not buy for the whole tenant.
  if (BILLING_ADMIN_ROLES.has(String((u as any).user_type ?? "").toLowerCase())) {
    const reach = await tenantBillingReach({ userId: user.id, brokerageId: u.brokerage_id as string, userType: (u as any).user_type }, act)
    if (!reach.ok) return { ok: false, error: reach.error }
  }
  return { ok: true, userId: user.id, email: (u as any).email ?? user.email ?? null, brokerageId: u.brokerage_id as string, userType: (u as any).user_type ?? null }
}

async function auditSeatDoor(svc: any, actor: { userId: string; email: string | null }, action: string, brokerageId: string, details: Record<string, unknown>): Promise<void> {
  const { error } = await svc.from("superadmin_audit_log").insert({
    actor_user_id: actor.userId, actor_email: actor.email, action,
    target_type: "brokerage", target_id: brokerageId, details,
  })
  if (error) console.warn("[seat-door] audit insert refused:", error.message)
}

export interface SeatDoor {
  ok: boolean
  error?: string
  tier: string | null
  seatCount: number | null
  /** The decision for ONE more producer — the door's paths ride on it. */
  decision: SeatDecision | null
  message: string | null
  paths: SeatPath[]
  /** The tenant's LICENSED users (broker / broker_owner) and whether each is
   *  billed (wave 80A: a seat by type unless the tenant marks them
   *  non-producing). Empty when the door could not run. */
  licensed: LicensedSeatRow[]
}

export interface LicensedSeatRow {
  userId: string
  label: string
  role: string
  /** false = the tenant exempted them (billing_metadata.non_producing_user_ids). */
  producing: boolean
  /** The offices this person is the MANAGING BROKER of (wave 81A, m661) —
   *  non-empty means a seat that cannot be exempted; the card shows the
   *  office names and hides the toggle. */
  managingBrokerOf: string[]
}

/** What the tenant is offered when the next producer would cross the limit
 *  (asked for one seat). Inside the limit: paths is empty. */
export async function getSeatDoorAction(): Promise<SeatDoor> {
  const auth = await requireTenantCommerceAdmin("read")
  if (!auth.ok) return { ok: false, error: auth.error, tier: null, seatCount: null, decision: null, message: null, paths: [], licensed: [] }
  const svc = createServiceClient()
  // "agent" is the plainest producer — the door asks what happens when one is added.
  const verdict = await seatGate(svc, auth.brokerageId, "agent", { seatsRequested: 1 })
  if (!verdict.decision) return { ok: false, error: verdict.message ?? "Seat check could not run", tier: verdict.tier, seatCount: verdict.seatCount, decision: null, message: verdict.message, paths: [], licensed: [] }
  // The licensed roster, with the exemption the meter applied — read through
  // the ONE count so this list and the seat number come from the same facts.
  const usage = await resolveSeatUsage(svc, auth.brokerageId)
  const exempt = new Set(usage.nonProducingIds)
  const [{ data: people, error: peopleErr }, { data: offices, error: officesErr }] = await Promise.all([
    svc.from("users").select("id, first_name, last_name, email, user_type, status")
      .eq("brokerage_id", auth.brokerageId).in("user_type", [...LICENSED_SEAT_ROLES]),
    // The offices each licensed person is the managing broker of (wave 81A) —
    // read here so the row and the seat number come from the same tick.
    svc.from("locations").select("id, name, managing_broker_user_id")
      .eq("brokerage_id", auth.brokerageId).not("managing_broker_user_id", "is", null),
  ])
  if (peopleErr) console.warn("[seat-door] licensed roster read refused:", peopleErr.message)
  if (officesErr) console.warn("[seat-door] managing-broker offices read refused:", officesErr.message)
  const officesOf = new Map<string, string[]>()
  for (const o of (offices ?? []) as Array<{ id: string; name: string | null; managing_broker_user_id: string | null }>) {
    if (!o.managing_broker_user_id) continue
    officesOf.set(o.managing_broker_user_id, [...(officesOf.get(o.managing_broker_user_id) ?? []), o.name || o.id.slice(0, 8)])
  }
  const licensed: LicensedSeatRow[] = ((people ?? []) as Array<{ id: string; first_name?: string | null; last_name?: string | null; email?: string | null; user_type?: string | null; status?: string | null }>)
    .filter((p) => p.status !== "suspended")
    .map((p) => ({
      userId: p.id,
      label: [p.first_name, p.last_name].filter(Boolean).join(" ") || p.email || p.id.slice(0, 8),
      role: p.user_type ?? "",
      // A managing broker is billed whatever the list says (the meter already
      // dropped them from nonProducingIds); say so on the row.
      producing: !exempt.has(p.id) || officesOf.has(p.id),
      managingBrokerOf: officesOf.get(p.id) ?? [],
    }))
  return { ok: true, tier: verdict.tier, seatCount: verdict.seatCount, decision: verdict.decision, message: verdict.message, paths: verdict.decision.paths, licensed }
}

/**
 * MARK A LICENSED BROKER NON-PRODUCING (or producing again) — wave 80A, owner:
 * "brokers and broker owners can be a producing seat." The default is the
 * seat; this is the tenant's exemption for the broker of record who runs the
 * shop and never sells. Tenant from the SESSION, commerce-admin gate (it
 * moves the bill), the ONE writer (setLicensedProducerExemption), audited.
 * The writer itself REFUSES an office's managing broker (wave 81A: the broker
 * of record is always a producing seat) — the refusal names the office.
 */
export async function setLicensedProducerAction(userId: string, producing: boolean): Promise<
  | { ok: true; producing: boolean; seatCount: number | null }
  | { ok: false; error: string }
> {
  const auth = await requireTenantCommerceAdmin()
  if (!auth.ok) return auth
  const id = String(userId ?? "").trim()
  if (!id) return { ok: false, error: "A user is required" }
  const svc = createServiceClient()
  const res = await setLicensedProducerExemption(svc, auth.brokerageId, id, !producing)
  if (!res.ok) return { ok: false, error: res.error }
  const usage = await resolveSeatUsage(svc, auth.brokerageId)
  await auditSeatDoor(svc, auth, "seat.licensed_producer_set", auth.brokerageId, { user_id: id, producing, non_producing_user_ids: res.nonProducingIds, producers_after: usage.ok ? usage.seatCount : null })
  return { ok: true, producing, seatCount: usage.ok ? usage.seatCount : null }
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// BUY SEATS — PREVIEW FIRST, SANDBOX OR CAPPED, WITH A RECEIPT (wave 159 round QZ, lane QC1 — gates QZ07 / QZ35; DIRECTIVE §3/§13:
// "show seat availability, purchase, proration and payer before any charge"; "no paid activation without a cap").
//
// The door that sets the seat-package quantity was one click from Stripe: no preview, no cap, no difference between a test key
// and a live one, and the only evidence an audit row. Now:
//   · previewSeatPurchaseAction shows what the change costs — the proration Stripe will put on the next invoice (credit for the
//     unused time on the old quantity, charge for the remaining time on the new one — lib/kernel/seat-usage.ts
//     previewSeatPackageChange), the renewal, the seats it buys, who pays (the brokerage's subscription — the sponsor of record)
//     and the mode — and seals it with a DIGEST over every fact it read;
//   · buySeatPackagesAction refuses without that digest, re-derives the same facts AT THE PREVIEWED INSTANT and refuses when
//     anything moved (price, packages, period, seats in use, cap, mode), passes that instant to Stripe as `proration_date` so the
//     charge is the one shown, and runs only on a SANDBOX key — or on a LIVE key under a recorded monthly seat-spend cap the new
//     quantity fits (brokerages.billing_metadata.seat_spend_cap_cents, set by the brokerage's finance seat:
//     setSeatSpendCapAction). A key whose mode cannot be told refuses;
//   · the Stripe write runs inside withActionLedger (FINANCIAL — LAW 5): the receipt is the ledger row, read back and returned.
// Tenant from the SESSION, the commerce roster (requireTenantCommerceAdmin) — never a body field. Decreases need no cap (they
// lower the bill) but still need the preview.
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

/** The tenant's monthly seat-spend cap (cents) — brokerages.billing_metadata.seat_spend_cap_cents; null when none is recorded. */
function parseSeatSpendCap(billingMetadata: unknown): number | null {
  const v = billingMetadata && typeof billingMetadata === "object" ? (billingMetadata as Record<string, unknown>).seat_spend_cap_cents : null
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null
}

export interface SeatPurchasePreview {
  ok: boolean
  error?: string
  /** "sandbox" = Stripe test mode (no money moves); "live" = real charges, only under a cap; "unknown" = refused. */
  mode: "sandbox" | "live" | "unknown"
  tierLabel: string | null
  payerName: string | null
  seatsInUse: number | null
  limitBefore: number | null
  limitAfter: number | null
  preview: SeatPackageChangePreview | null
  capCents: number | null
  capRequired: boolean
  withinCap: boolean
  /** Why it cannot be bought as previewed (empty = it can). */
  blockers: string[]
  /** Seals the preview; buySeatPackagesAction refuses any other. */
  digest: string | null
  /** The instant the proration was computed for (unix seconds) — sent back with the digest. */
  prorationAt: number | null
}

interface SeatPurchaseFacts extends SeatPurchasePreview {
  subscriptionId: string | null
  stripeSubId: string | null
  stripePriceId: string | null
  tier: string | null
}

async function loadSeatPurchase(svc: any, brokerageId: string, qty: number, prorationAt: Date): Promise<SeatPurchaseFacts> {
  const mode = stripeKeyMode()
  const base: SeatPurchaseFacts = { ok: false, mode, tierLabel: null, payerName: null, seatsInUse: null, limitBefore: null, limitAfter: null, preview: null, capCents: null, capRequired: false, withinCap: false, blockers: [], digest: null, prorationAt: null, subscriptionId: null, stripeSubId: null, stripePriceId: null, tier: null }
  const fail = (error: string): SeatPurchaseFacts => ({ ...base, error })
  const { data: brokerage, error: bErr } = await svc.from("brokerages").select("name, plan_tier, billing_metadata").eq("id", brokerageId).maybeSingle()
  if (bErr || !brokerage) return fail(`Your plan could not be read${bErr ? ` (${bErr.message})` : ""} — nothing was priced.`)
  const tier = (brokerage as { plan_tier?: string | null }).plan_tier ?? null
  if (!isCanonicalTier(tier)) return fail("Your plan is not a canonical tier — contact support to buy seats.")
  // The custom-priced rule (lib/billing/plan-catalog.ts isCustomPricedTier — a null seat band; today Multi-Location), the SAME
  // predicate getBillingAdminAction's seatsCustomPriced reads, so Business administration states the rule this door refuses by.
  if (isCustomPricedTier(tier)) return fail(`Seats on the ${TIER_LABELS[tier]} plan are priced for you — contact us to add more.`)
  const meta = (brokerage as { billing_metadata?: unknown }).billing_metadata
  const capCents = parseSeatSpendCap(meta)
  const catalog = await resolveCatalogSeatLimits(svc)
  if (!catalog.ok) return fail(`The plan catalog could not be read (${catalog.error}) — nothing was priced.`)
  const facts = catalog.packages[tier]
  const terms = await resolveTenantSeatTerms(svc, brokerageId)
  if (!terms.ok) return fail(`Your purchased seats could not be read (${terms.error}) — nothing was priced.`)
  const usage = await resolveSeatUsage(svc, brokerageId)
  if (!usage.ok) return fail("The number of seats in use could not be read — nothing was priced.")
  const blockers: string[] = []
  if (!seatPackageSellable(facts)) blockers.push(`Seat packages for the ${TIER_LABELS[tier]} plan are not on sale yet (no priced Stripe seat package is linked) — contact us.`)
  if (!terms.subscriptionId) blockers.push("No live subscription to add seats to — activate your plan first.")
  let sub: { id: string; stripe_subscription_id: string | null; status: string | null; current_period_start: string | null; current_period_end: string | null; tier_id: string | null } | null = null
  if (terms.subscriptionId) {
    const { data, error } = await svc.from("subscriptions").select("id, stripe_subscription_id, status, current_period_start, current_period_end, tier_id").eq("id", terms.subscriptionId).eq("brokerage_id", brokerageId).maybeSingle()
    if (error || !data) return fail(`Your subscription could not be read${error ? ` (${error.message})` : ""} — nothing was priced.`)
    sub = data
    if (!sub?.stripe_subscription_id) blockers.push("Your plan is not linked to Stripe yet (trial or invoiced) — add a payment method from Billing first, then buy seats.")
  }
  let planMonthlyCents: number | null = null
  if (sub?.tier_id) {
    const { data: t, error: tErr } = await svc.from("subscription_tiers").select("monthly_price_cents").eq("id", sub.tier_id).maybeSingle()
    if (tErr) return fail(`Your plan's price could not be read (${tErr.message}) — nothing was priced.`)
    const c = (t as { monthly_price_cents?: number | null } | null)?.monthly_price_cents
    planMonthlyCents = typeof c === "number" && c >= 0 ? c : null
  }
  const fromPackages = terms.terms.seatPackages ?? 0
  const size = facts?.size ?? 0
  const price = facts?.priceCents ?? 0
  const override = parseSeatOverride(meta)
  const limitBefore = effectiveSeatLimit(tier, override, catalog.limits, { extraSeats: terms.terms.extraSeats ?? 0 }).limit
  const limitAfter = effectiveSeatLimit(tier, override, catalog.limits, { extraSeats: qty * size }).limit
  if (limitAfter !== null && usage.seatCount > limitAfter) blockers.push(`You have ${usage.seatCount} revenue seats in use; ${qty} package${qty === 1 ? "" : "s"} would leave room for only ${limitAfter}. Remove a producer first or keep more packages.`)
  if (qty === fromPackages) blockers.push(`You already have ${qty} seat package${qty === 1 ? "" : "s"} — nothing would change.`)
  const preview = previewSeatPackageChange({
    fromPackages, toPackages: qty, packageSize: size, packagePriceCents: price,
    periodStart: sub?.current_period_start ?? null, periodEnd: sub?.current_period_end ?? null, prorationAt,
    planMonthlyCents, trialing: sub?.status === "trialing",
  })
  if (sub && preview.fractionRemaining === null && sub.status !== "trialing") blockers.push("Your billing period is not known yet, so the proration cannot be shown — try again after your next invoice.")
  const increase = qty > fromPackages
  const capRequired = mode === "live" && increase
  const withinCap = !increase ? true : capCents === null ? !capRequired : preview.seatPackagesRenewalCents <= capCents
  if (mode === "unknown") blockers.push("The payment key in this environment is neither a test nor a live key, so no seats can be bought here.")
  if (capRequired && capCents === null) blockers.push("This is a live purchase and no monthly seat-spend cap is recorded — your brokerage's finance admin sets one first. Nothing is charged without a cap.")
  else if (increase && capCents !== null && !withinCap) blockers.push(`The new seat packages cost ${usd(preview.seatPackagesRenewalCents)} a month, over your monthly seat-spend cap of ${usd(capCents)}.`)
  const sealed = {
    brokerageId, subscriptionId: sub?.id ?? null, stripeSubId: sub?.stripe_subscription_id ?? null, priceId: facts?.stripePriceId ?? null,
    tier, from: fromPackages, to: qty, size, price, periodStart: sub?.current_period_start ?? null, periodEnd: sub?.current_period_end ?? null,
    status: sub?.status ?? null, at: preview.prorationAtUnix, mode, capCents, seatsInUse: usage.seatCount, planMonthlyCents,
  }
  const { createHash } = await import("node:crypto")
  const digest = createHash("sha256").update(JSON.stringify(sealed)).digest("hex").slice(0, 32)
  return {
    ok: true, mode, tierLabel: TIER_LABELS[tier], payerName: (brokerage as { name?: string | null }).name ?? null,
    seatsInUse: usage.seatCount, limitBefore, limitAfter, preview, capCents, capRequired, withinCap, blockers, digest,
    prorationAt: preview.prorationAtUnix, subscriptionId: sub?.id ?? null, stripeSubId: sub?.stripe_subscription_id ?? null,
    stripePriceId: facts?.stripePriceId ?? null, tier,
  }
}

function usd(cents: number): string { return `$${(cents / 100).toFixed(2)}` }

function publicPreview(f: SeatPurchaseFacts): SeatPurchasePreview {
  const { subscriptionId: _s, stripeSubId: _ss, stripePriceId: _p, tier: _t, ...rest } = f
  return rest
}

/** PREVIEW a change to the seat-package quantity (an absolute number, like the purchase). Read-only: nothing is charged. */
export async function previewSeatPurchaseAction(packagesTotal: number): Promise<SeatPurchasePreview> {
  const auth = await requireTenantCommerceAdmin()
  const none: SeatPurchasePreview = { ok: false, mode: stripeKeyMode(), tierLabel: null, payerName: null, seatsInUse: null, limitBefore: null, limitAfter: null, preview: null, capCents: null, capRequired: false, withinCap: false, blockers: [], digest: null, prorationAt: null }
  if (!auth.ok) return { ...none, error: auth.error }
  const qty = Math.floor(Number(packagesTotal))
  if (!Number.isFinite(qty) || qty < 0 || qty > 500) return { ...none, error: "Seat packages must be a whole number between 0 and 500" }
  return publicPreview(await loadSeatPurchase(createServiceClient(), auth.brokerageId, qty, new Date()))
}

export interface SeatPurchaseReceipt {
  /** The action-ledger row that IS the receipt (null only when the ledger could not be read back — said, never hidden). */
  reference: string | null
  recorded: boolean
  mode: "sandbox" | "live"
  stripeLivemode: boolean | null
  fromPackages: number
  toPackages: number
  seatDelta: number
  proratedNetCents: number
  seatPackagesRenewalCents: number
  renewalTotalCents: number | null
  periodEnd: string | null
  at: string
}

/**
 * BUY SEAT PACKAGES: set the tenant's package quantity to `packagesTotal` (an ABSOLUTE quantity, so a double-click cannot buy
 * twice) — only with the digest of a preview made in the last 30 minutes (`confirm`), only when that preview still holds, only on
 * a sandbox key or under the recorded cap. Refuses when the tier's seat price is not linked, when there is no Stripe subscription
 * to add the item to, or when a DEcrease would drop the limit under the producers already seated.
 */
export async function buySeatPackagesAction(packagesTotal: number, confirm?: { digest?: string | null; prorationAt?: number | null } | null): Promise<
  | { ok: true; seatPackages: number; extraSeats: number; effectiveLimit: number | null; stripeApplied: boolean; receipt: SeatPurchaseReceipt }
  | { ok: false; error: string }
> {
  const auth = await requireTenantCommerceAdmin()
  if (!auth.ok) return auth
  const qty = Math.floor(Number(packagesTotal))
  if (!Number.isFinite(qty) || qty < 0 || qty > 500) return { ok: false, error: "Seat packages must be a whole number between 0 and 500" }
  const digest = typeof confirm?.digest === "string" ? confirm.digest.trim() : ""
  const at = Math.floor(Number(confirm?.prorationAt ?? NaN))
  if (!digest || !Number.isFinite(at)) return { ok: false, error: "Preview the change first — the price, the proration and who pays are shown before anything is charged. Nothing was bought." }
  const nowSec = Math.floor(Date.now() / 1000)
  if (at > nowSec + 60 || at < nowSec - 30 * 60) return { ok: false, error: "That preview is more than 30 minutes old — preview again. Nothing was bought." }
  const svc = createServiceClient()
  const f = await loadSeatPurchase(svc, auth.brokerageId, qty, new Date(at * 1000))
  if (!f.ok) return { ok: false, error: f.error ?? "The purchase could not be priced — nothing was bought." }
  if (f.digest !== digest) return { ok: false, error: "Something changed since the preview (the price, your seats, your plan, the cap or the payment mode) — preview again. Nothing was bought." }
  if (f.blockers.length) return { ok: false, error: `${f.blockers[0]} Nothing was bought.` }
  if (f.mode === "unknown" || !f.preview || !f.subscriptionId || !f.stripeSubId) return { ok: false, error: "The purchase could not be priced — nothing was bought." }
  const mode = f.mode
  const p = f.preview
  const newExtra = qty * p.packageSize
  const idempotencyKey = `seat_packages:${f.stripeSubId}:${digest}`

  // STRIPE FIRST, inside the ledger (LAW 5 — FINANCIAL). A refusal here means nothing was bought and nothing is recorded as bought.
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  const op = await withActionLedger<Awaited<ReturnType<typeof stripeSetSeatPackages>> & { replayed?: boolean }>(
    { brokerageId: auth.brokerageId, action: "billing.subscription.seat_packages_set", actor: { type: "user", userId: auth.userId },
      subject: { type: "subscription", id: f.subscriptionId, ref: `${p.fromPackages}->${p.toPackages}` }, idempotencyKey,
      reasonCode: "HUMAN_REQUESTED", reasonDetail: `seat packages ${p.fromPackages} → ${p.toPackages} (${mode}) after a preview`, riskClass: "FINANCIAL",
      systemSource: "billing_lifecycle",
      detail: { mode, from_packages: p.fromPackages, to_packages: p.toPackages, package_size: p.packageSize, package_price_cents: p.packagePriceCents,
        seat_delta: p.seatDelta, credit_cents: p.creditCents, charge_cents: p.chargeCents, prorated_net_cents: p.proratedNetCents,
        seat_packages_renewal_cents: p.seatPackagesRenewalCents, renewal_total_cents: p.renewalTotalCents, period_end: p.periodEnd,
        proration_at: p.prorationAtUnix, cap_cents: f.capCents, seats_in_use: f.seatsInUse, limit_after: f.limitAfter, preview_digest: digest } },
    () => stripeSetSeatPackages(f.stripeSubId, f.stripePriceId, qty, { prorationDate: p.prorationAtUnix, expectLivemode: mode === "live" }),
    {
      settle: (r) => ({ status: r.applied ? "executed" : "failed", outcome: r.applied ? `seat_packages_set_${mode}` : r.skipped ? "stripe_unconfigured" : "stripe_refused", provider: "stripe", providerRef: r.itemId ?? f.stripeSubId, error: r.error ?? null }),
      replay: (claim) => ({ applied: false, skipped: false, replayed: true, error: claim.kind === "refused" ? `the purchase could not be recorded on the action ledger (${claim.error})` : "this exact purchase was already made — nothing was charged twice" }),
    },
    { client: svc },
  )
  if (!op.applied) return { ok: false, error: op.skipped ? "Stripe is not configured — seats cannot be sold from this environment." : `${op.replayed ? "" : "Stripe refused the seat change: "}${op.error ?? "unknown"}. Nothing was bought.` }

  const { data: written, error: wErr } = await svc.from("subscriptions")
    .update({ seat_packages: qty, extra_seats: newExtra, stripe_seat_item_id: op.itemId ?? null, updated_at: new Date().toISOString() })
    .eq("id", f.subscriptionId).eq("brokerage_id", auth.brokerageId).select("id")
  // Stripe already holds the truth; a refused local write is reported and the
  // daily reconcile / next webhook repairs the row from the items.
  if (wErr || (written ?? []).length !== 1) console.error("[seat-door] subscriptions seat write refused after Stripe accepted — reconcile will repair:", wErr?.message ?? "matched no row")

  // THE RECEIPT is the ledger row — read back, never assumed.
  const { data: led, error: ledErr } = await svc.from("agent_action_ledger").select("id, status, created_at").eq("brokerage_id", auth.brokerageId).eq("idempotency_key", idempotencyKey).maybeSingle()
  const receipt: SeatPurchaseReceipt = {
    reference: ledErr ? null : (led as { id?: string } | null)?.id ?? null, recorded: !ledErr && !!led, mode, stripeLivemode: op.livemode ?? null,
    fromPackages: p.fromPackages, toPackages: p.toPackages, seatDelta: p.seatDelta, proratedNetCents: p.proratedNetCents,
    seatPackagesRenewalCents: p.seatPackagesRenewalCents, renewalTotalCents: p.renewalTotalCents, periodEnd: p.periodEnd,
    at: ((led as { created_at?: string } | null)?.created_at) ?? new Date().toISOString(),
  }
  await auditSeatDoor(svc, auth, "subscription.seat_packages_changed", auth.brokerageId, { tier: f.tier, mode, from_packages: p.fromPackages, to_packages: qty, extra_seats: newExtra, prorated_net_cents: p.proratedNetCents, receipt: receipt.reference, stripe_item_id: op.itemId ?? null, stripe_subscription_id: f.stripeSubId, local_write_ok: !wErr && (written ?? []).length === 1 })
  return { ok: true, seatPackages: qty, extraSeats: newExtra, effectiveLimit: f.limitAfter, stripeApplied: true, receipt }
}

/**
 * RECORD THE MONTHLY SEAT-SPEND CAP (cents; null clears it) — the cap a LIVE seat purchase must fit. The brokerage's FINANCE seat
 * only (BROKERAGE_FINANCE_ADMIN_USER_TYPES, tenant scope): a team lead may buy seats inside the cap but never move it. Written to
 * brokerages.billing_metadata.seat_spend_cap_cents beside seat_override / non_producing_user_ids (the same carry-bag), COUNTED,
 * audited.
 */
export async function setSeatSpendCapAction(capCents: number | null): Promise<{ ok: true; capCents: number | null } | { ok: false; error: string }> {
  const auth = await requireTenantCommerceAdmin()
  if (!auth.ok) return auth
  if (!BILLING_ADMIN_ROLES.has(String(auth.userType ?? "").toLowerCase())) return { ok: false, error: "Only the brokerage's finance admin (owner, broker or admin) can set the seat-spend cap." }
  const cap = capCents === null ? null : Math.floor(Number(capCents))
  if (cap !== null && (!Number.isFinite(cap) || cap < 0 || cap > 100_000_000)) return { ok: false, error: "The cap must be a dollar amount between $0 and $1,000,000 a month." }
  const svc = createServiceClient()
  type BillingRow = { billing_metadata?: Record<string, unknown> | null; updated_at?: string | null }
  const readBilling = () => svc.from("brokerages").select("billing_metadata, updated_at").eq("id", auth.brokerageId).maybeSingle()
  const { data: b, error: bErr } = await readBilling()
  if (bErr || !b) return { ok: false, error: `Your plan could not be read${bErr ? ` (${bErr.message})` : ""} — the cap was not changed.` }
  const before = (b as BillingRow).billing_metadata ?? {}
  const withCap = (current: Record<string, unknown>): Record<string, unknown> => {
    const next: Record<string, unknown> = { ...current }
    if (cap === null) delete next.seat_spend_cap_cents
    else next.seat_spend_cap_cents = cap
    return next
  }
  // Consequential (FINANCIAL — LAW 5): who moved the cap, from what to what, and whether it landed, on the action ledger. Each
  // press is its own action (a later A→B after B→A is a real change, not a replay); writing the same value twice is harmless.
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  const fromCents = parseSeatSpendCap(before)
  const op = await withActionLedger<{ ok: boolean; error?: string }>(
    { brokerageId: auth.brokerageId, action: "billing.seat_spend_cap.set", actor: { type: "user", userId: auth.userId },
      subject: { type: "brokerage", id: auth.brokerageId }, idempotencyKey: `billing:seat_spend_cap:${auth.brokerageId}:${globalThis.crypto.randomUUID()}`,
      reasonCode: "HUMAN_REQUESTED", reasonDetail: `monthly seat-spend cap ${fromCents ?? "none"} → ${cap ?? "none"} (cents)`, riskClass: "FINANCIAL",
      systemSource: "billing_lifecycle", detail: { from_cents: fromCents, to_cents: cap } },
    async () => {
      // COMPARE-AND-SET (wave 159 round QZ, fix lane FP1 — independent review A, P2-6). billing_metadata is one jsonb many writers
      // share (the provisioning record, the setup-fee waiver, the telephone cap, plan presence). Writing back the whole object
      // read before the ledger claim erased any key another writer landed in between. The cap is now merged onto the CURRENT
      // object and written only while brokerages.updated_at is still the version that object was read at (the
      // lib/settings/brokerage-settings-merge.ts precedent; its nextVersion stamps the write). Matched nothing → re-read and
      // merge again, a bounded number of times; still moving → refuse in words. Never a blind overwrite.
      const { nextVersion } = await import("@/lib/settings/brokerage-settings-merge")
      let row = b as BillingRow
      for (let attempt = 0; attempt < 4; attempt++) {
        let q = svc.from("brokerages").update({ billing_metadata: withCap(row.billing_metadata ?? {}), updated_at: nextVersion(row.updated_at, new Date()) }).eq("id", auth.brokerageId)
        q = row.updated_at == null ? q.is("updated_at", null) : q.eq("updated_at", row.updated_at)
        const { data: up, error: upErr } = await q.select("id")
        if (upErr) return { ok: false, error: `The cap was refused (${upErr.message}).` }
        if ((up ?? []).length === 1) return { ok: true }
        const { data: again, error: againErr } = await readBilling()
        if (againErr || !again) return { ok: false, error: `Your plan could not be re-read${againErr ? ` (${againErr.message})` : ""} — the cap was not changed.` }
        row = again as BillingRow
      }
      return { ok: false, error: "Your billing record kept changing while the cap was being saved — nothing was overwritten. Try again." }
    },
    {
      settle: (r) => ({ status: r.ok ? "executed" : "failed", outcome: r.ok ? "cap_recorded" : "cap_refused", error: r.error ?? null }),
      replay: (claim) => (claim.kind === "refused" ? { ok: false, error: `The action ledger refused the change (${claim.error}) — the cap was not changed.` } : { ok: false, error: "This change was already recorded." }),
    },
  )
  if (!op.ok) return { ok: false, error: op.error ?? "The cap was not changed." }
  await auditSeatDoor(svc, auth, "subscription.seat_spend_cap_set", auth.brokerageId, { from_cents: fromCents, to_cents: cap })
  return { ok: true, capCents: cap }
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// THE BUSINESS ADMINISTRATION HUB'S READS (wave 159 round QZ, lane QC1). Two doors, two gates:
//   · getSeatLedgerAction — WHO holds which seat, for the tenant ADMIN roster (TENANT_ADMIN_USER_TYPES via isAdminOrBroker),
//     narrowed to the viewer's hierarchy (lib/kernel/resolve-user-office.ts resolveViewerHierarchy): tenant leadership sees every
//     person; an office head their offices; a team lead their teams. Counts are computed over what the viewer may see.
//   · getBillingAdminAction — the plan, renewal, seat packages, invoices, receipts, cap and payment mode, for the COMMERCE roster
//     with the tenant scope a books seat needs (requireTenantCommerceAdmin "read").
// Both: tenant from the SESSION, every read's error read, fail closed in words.
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

export interface SeatLedgerView {
  ok: boolean
  error?: string
  /** "tenant" — every person; "scoped" — the viewer's offices / teams only. */
  scope: "tenant" | "scoped" | null
  ledger: SeatLedger | null
  /** Office and team names by id (so no screen prints an id). */
  officeNames: Record<string, string>
  teamNames: Record<string, string>
  /** WAVE 159 round QZ (lane UF): who cannot open their workspace yet, by userId — the ONE setup check User Management reads
   *  (lib/kernel/seat-usage.ts readAccountSetupGaps), in its words, with the step that closes it. */
  setupGaps?: Record<string, { sentence: string; action: { label: string; href: string } }>
  /** Set when that check could not run: no person is marked set up or not (fail closed). */
  setupCheckError?: string | null
}

export async function getSeatLedgerAction(): Promise<SeatLedgerView> {
  const none: SeatLedgerView = { ok: false, scope: null, ledger: null, officeNames: {}, teamNames: {} }
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ...none, error: "Unauthenticated" }
  const svc = createServiceClient()
  const { data: me, error: meErr } = await svc.from("users").select("user_type, brokerage_id").eq("id", user.id).maybeSingle()
  if (meErr) return { ...none, error: `Your account could not be read (${meErr.message}).` }
  const brokerageId = (me as { brokerage_id?: string | null } | null)?.brokerage_id ?? null
  if (!brokerageId) return { ...none, error: "You are not a member of a workspace." }
  const { isAdminOrBroker } = await import("@/lib/auth/resolve-user-role")
  if (!isAdminOrBroker({ user_type: (me as { user_type?: string | null }).user_type ?? null })) return { ...none, error: "Seats and people are managed by your broker, brokerage admins, team leads and the compliance officer." }
  const { resolveViewerHierarchy } = await import("@/lib/kernel/resolve-user-office")
  const h = await resolveViewerHierarchy(svc, { userId: user.id, brokerageId })
  if (!h.ok) return { ...none, error: `Your access could not be checked (${h.error}) — nothing is shown until it can be.` }
  const ledger = await resolveSeatLedger(svc, brokerageId)
  if (!ledger.ok) return { ...none, error: ledger.error }
  const [{ data: offices, error: oErr }, { data: teams, error: tErr }] = await Promise.all([
    svc.from("locations").select("id, name").eq("brokerage_id", brokerageId),
    svc.from("teams").select("id, name").eq("brokerage_id", brokerageId),
  ])
  if (oErr || tErr) return { ...none, error: `Office and team names could not be read (${(oErr ?? tErr)?.message}).` }
  const officeNames = Object.fromEntries(((offices ?? []) as Array<{ id: string; name: string | null }>).map((o) => [o.id, o.name || "Unnamed office"]))
  const teamNames = Object.fromEntries(((teams ?? []) as Array<{ id: string; name: string | null }>).map((t) => [t.id, t.name || "Unnamed team"]))
  // The setup check, over the rows this viewer may see (removed people are not asked about).
  const setupFor = async (rows: SeatLedger["rows"]): Promise<Pick<SeatLedgerView, "setupGaps" | "setupCheckError">> => {
    const named = rows.filter((r) => r.state !== "removed")
    const read = await readAccountSetupGaps(svc, brokerageId, named.map((r) => ({ id: r.userId, userType: r.primaryRole })))
    if (!read.ok) return { setupGaps: {}, setupCheckError: read.error }
    const setupGaps: NonNullable<SeatLedgerView["setupGaps"]> = {}
    for (const r of named) {
      const gap = read.gaps.get(r.userId)
      if (!gap) continue
      setupGaps[r.userId] = {
        sentence: `${r.name} ${ACCOUNT_SETUP_GAP_WORDS[gap]}.`,
        action: gap === "coordinator_profile"
          ? { label: "Set up coordinator profile", href: COORDINATOR_SETUP_HREF }
          : { label: "Create agent record in User Management", href: "/dashboard/admin/users" },
      }
    }
    return { setupGaps, setupCheckError: null }
  }
  if (h.scope.aggregate) return { ok: true, scope: "tenant", ledger, officeNames, teamNames, ...(await setupFor(ledger.rows)) }
  const locs = new Set(h.scope.locationIds), tms = new Set(h.scope.teamIds)
  const rows = ledger.rows.filter((r) => (r.locationId && locs.has(r.locationId)) || (r.teamId && tms.has(r.teamId)) || r.userId === user.id)
  const revenue = rows.filter((r) => r.seatClass === "revenue")
  const invited = revenue.filter((r) => r.state === "invited" || r.state === "invite_expired").length
  return {
    ok: true, scope: "scoped", officeNames, teamNames, ...(await setupFor(rows)),
    ledger: { ...ledger, rows, revenueSeats: revenue.length, revenueActive: revenue.length - invited, revenueInvited: invited,
      sponsoredSeats: revenue.filter((r) => r.payer === "sponsored").length, accountHolderSeats: revenue.filter((r) => r.payer === "account_holder").length,
      staffSeats: rows.filter((r) => r.seatClass === "staff").length, partners: rows.filter((r) => r.seatClass === "partner").length,
      notCounted: rows.filter(isNotCountedRow).length,
      extraAssignmentsAbsorbed: revenue.reduce((n, r) => n + Math.max(0, r.roles.length - 1), 0) },
  }
}

export interface BillingAdminView {
  ok: boolean
  error?: string
  mode: "sandbox" | "live" | "unknown"
  payerName: string | null
  tierLabel: string | null
  /** The plan's key (brokerages.plan_tier, canonical only) — what a catalogue row is matched on. Null when no plan is set.
   *  WAVE 159 round QZ (lane FJ): the tenant's billing page now reads its plan from this view, as Business administration does. */
  tier?: string | null
  status: string | null
  renewsOn: string | null
  cancelAt: string | null
  /** WAVE 159 round QZ (lane FQ7): the plan's monthly price ON RECORD (integer cents) by the ONE rule the platform console uses
   *  (lib/billing/plan-catalog.ts monthlyPriceOnRecord: the subscription's catalogue row, else the plan's); null = none on record.
   *  The tenant's billing pages and the platform said "Custom pricing" and "No price on record" about the same tenant. */
  monthlyPriceCents?: number | null
  seatPackages: number
  extraSeats: number
  packageSize: number | null
  packagePriceCents: number | null
  packagesOnSale: boolean
  /** WAVE 159 round QZ (lane UF): the plan's seats are quoted by a person (isCustomPricedTier — the rule the purchase door,
   *  loadSeatPurchase, refuses by): no seat package is sold on it, so the seat-spend cap governs nothing here. */
  seatsCustomPriced?: boolean
  seatLimit: number | null
  seatsInUse: number | null
  capCents: number | null
  /** May this viewer record the cap (the brokerage's finance seat)? */
  canSetCap: boolean
  invoices: Array<{ id: string; date: string | null; amountCents: number | null; status: string | null; pdfUrl: string | null }>
  /** True when the viewer may act on the plan (the COMMERCE roster: a team lead may buy seats) but does not keep the brokerage's
   *  books (BROKERAGE_FINANCE_ADMIN_USER_TYPES, minus team_lead per m472): the invoices are not read for them at all, and the
   *  page says who keeps them — the same verdict /settings/billing gives (wave 159 round QZ, lane SH — SH12). */
  invoicesWithheld?: boolean
  receipts: Array<{ reference: string; at: string; mode: string | null; fromPackages: number | null; toPackages: number | null; proratedNetCents: number | null; outcome: string | null; status: string | null }>
}

export async function getBillingAdminAction(): Promise<BillingAdminView> {
  const none: BillingAdminView = { ok: false, mode: stripeKeyMode(), payerName: null, tierLabel: null, status: null, renewsOn: null, cancelAt: null, seatPackages: 0, extraSeats: 0, packageSize: null, packagePriceCents: null, packagesOnSale: false, seatLimit: null, seatsInUse: null, capCents: null, canSetCap: false, invoices: [], receipts: [] }
  const auth = await requireTenantCommerceAdmin("read")
  if (!auth.ok) return { ...none, error: auth.error }
  const svc = createServiceClient()
  const [{ data: b, error: bErr }, catalog, terms, usage] = await Promise.all([
    svc.from("brokerages").select("name, plan_tier, billing_metadata").eq("id", auth.brokerageId).maybeSingle(),
    resolveCatalogSeatLimits(svc), resolveTenantSeatTerms(svc, auth.brokerageId), resolveSeatUsage(svc, auth.brokerageId),
  ])
  if (bErr || !b) return { ...none, error: `Your plan could not be read${bErr ? ` (${bErr.message})` : ""}.` }
  if (!catalog.ok || !terms.ok) return { ...none, error: `Your seats could not be read (${!catalog.ok ? catalog.error : terms.error}).` }
  const tier = (b as { plan_tier?: string | null }).plan_tier ?? null
  const meta = (b as { billing_metadata?: unknown }).billing_metadata
  const facts = isCanonicalTier(tier) ? catalog.packages[tier] : null
  // The brokerage's invoices are its BOOKS: read only for a seat that keeps them (BILLING_ADMIN_ROLES is the finance roster), never
  // for a commerce-only seat such as a team lead (CLAUDE.md §4; m472) — not read, so nothing reaches their page to be hidden.
  const keepsBooks = BILLING_ADMIN_ROLES.has(String(auth.userType ?? "").toLowerCase())
  const [subQ, invQ, recQ, priceQ] = await Promise.all([
    terms.subscriptionId ? svc.from("subscriptions").select("status, current_period_end, cancel_at, tier_id").eq("id", terms.subscriptionId).maybeSingle() : Promise.resolve({ data: null, error: null }),
    keepsBooks
      ? svc.from("billing_invoices").select("id, invoice_date, amount_cents, status, pdf_url").eq("brokerage_id", auth.brokerageId).order("invoice_date", { ascending: false }).limit(6)
      : Promise.resolve({ data: [], error: null }),
    svc.from("agent_action_ledger").select("id, created_at, status, outcome, detail").eq("brokerage_id", auth.brokerageId).eq("action", "billing.subscription.seat_packages_set").order("created_at", { ascending: false }).limit(5),
    // The plan catalogue, for the price on record only (a refused read is said in words like every read here — never "no price").
    svc.from("subscription_tiers").select("id, tier_name, monthly_price_cents").limit(200),
  ])
  for (const [what, r] of [["subscription", subQ], ["invoices", invQ], ["purchase receipts", recQ], ["plan's price", priceQ]] as const) {
    const e = (r as { error: { message?: string } | null }).error
    if (e) return { ...none, error: `Your ${what} could not be read (${e.message ?? "refused"}).` }
  }
  const sub = subQ.data as { status?: string | null; current_period_end?: string | null; cancel_at?: string | null; tier_id?: string | null } | null
  const monthlyPriceCents = monthlyPriceOnRecord((priceQ.data ?? []) as Array<{ id?: string | null; tier_name?: string | null; monthly_price_cents?: number | null }>, { tierId: sub?.tier_id ?? null, planTier: tier })
  return {
    ok: true, mode: stripeKeyMode(), payerName: (b as { name?: string | null }).name ?? null,
    tierLabel: isCanonicalTier(tier) ? TIER_LABELS[tier] : null, tier: isCanonicalTier(tier) ? tier : null, status: sub?.status ?? null, renewsOn: sub?.current_period_end ?? null, cancelAt: sub?.cancel_at ?? null,
    monthlyPriceCents,
    seatPackages: terms.terms.seatPackages ?? 0, extraSeats: terms.terms.extraSeats ?? 0,
    packageSize: facts?.size ?? null, packagePriceCents: facts?.priceCents ?? null, packagesOnSale: seatPackageSellable(facts ?? null),
    seatsCustomPriced: isCustomPricedTier(tier),
    seatLimit: isCanonicalTier(tier) ? effectiveSeatLimit(tier, parseSeatOverride(meta), catalog.limits, terms.terms).limit : null,
    seatsInUse: usage.ok ? usage.seatCount : null, capCents: parseSeatSpendCap(meta),
    canSetCap: BILLING_ADMIN_ROLES.has(String(auth.userType ?? "").toLowerCase()),
    invoices: ((invQ.data ?? []) as Array<{ id: string; invoice_date: string | null; amount_cents: number | null; status: string | null; pdf_url: string | null }>).map((i) => ({ id: i.id, date: i.invoice_date, amountCents: i.amount_cents, status: i.status, pdfUrl: i.pdf_url })),
    invoicesWithheld: !keepsBooks,
    receipts: ((recQ.data ?? []) as Array<{ id: string; created_at: string; status: string | null; outcome: string | null; detail: Record<string, unknown> | null }>).map((r) => ({
      reference: r.id, at: r.created_at, status: r.status, outcome: r.outcome, mode: (r.detail?.mode as string | undefined) ?? null,
      fromPackages: typeof r.detail?.from_packages === "number" ? (r.detail.from_packages as number) : null,
      toPackages: typeof r.detail?.to_packages === "number" ? (r.detail.to_packages as number) : null,
      proratedNetCents: typeof r.detail?.prorated_net_cents === "number" ? (r.detail.prorated_net_cents as number) : null,
    })),
  }
}

/**
 * CHANGE PLAN — up OR down (the "business changed" path). A downgrade is
 * allowed only when the producers already seated fit the target tier's band
 * plus any packages kept; an upgrade always fits. Stripe is repriced FIRST
 * (stripeSwapPrice, prorated) when the tenant has a Stripe subscription and
 * the target tier a published price; a Stripe-linked tenant whose target has
 * no price is refused (a tier change that moves what they can do without
 * moving what they pay is the drift this closes). Then subscriptions.tier_id
 * and brokerages.plan_tier follow through the ONE tier sync.
 */
export async function changePlanTierAction(newTier: string): Promise<
  | { ok: true; from: string; to: string; direction: "upgrade" | "downgrade"; stripeApplied: boolean; stripeSkipped: boolean }
  | { ok: false; error: string }
> {
  const auth = await requireTenantCommerceAdmin()
  if (!auth.ok) return auth
  if (!isCanonicalTier(newTier)) return { ok: false, error: "Unknown plan" }
  if (newTier === "multi_location") return { ok: false, error: "The Multi-Location plan is priced for you — contact us and we will set it up." }
  const svc = createServiceClient()

  const { data: brokerage, error: bErr } = await svc.from("brokerages").select("plan_tier, billing_metadata").eq("id", auth.brokerageId).maybeSingle()
  if (bErr || !brokerage) return { ok: false, error: `Your plan could not be read${bErr ? ` (${bErr.message})` : ""} — nothing changed.` }
  const fromTier = (brokerage as { plan_tier?: string | null }).plan_tier ?? null
  if (!isCanonicalTier(fromTier)) return { ok: false, error: "Your current plan is not a canonical tier — contact support." }
  if (fromTier === newTier) return { ok: false, error: `You are already on ${TIER_LABELS[newTier]}.` }
  const direction: "upgrade" | "downgrade" = TIER_ORDER.indexOf(newTier) > TIER_ORDER.indexOf(fromTier) ? "upgrade" : "downgrade"

  const catalog = await resolveCatalogSeatLimits(svc)
  if (!catalog.ok) return { ok: false, error: `The plan catalog could not be read (${catalog.error}) — nothing changed.` }
  const terms = await resolveTenantSeatTerms(svc, auth.brokerageId)
  if (!terms.ok) return { ok: false, error: `Your purchased seats could not be read (${terms.error}) — nothing changed.` }
  const usage = await resolveSeatUsage(svc, auth.brokerageId)
  if (!usage.ok) return { ok: false, error: "The number of seats in use could not be read — nothing changed." }

  if (direction === "downgrade") {
    const { limit } = effectiveSeatLimit(newTier, parseSeatOverride((brokerage as { billing_metadata?: unknown }).billing_metadata), catalog.limits, terms.terms)
    if (limit !== null && usage.seatCount > limit) {
      return { ok: false, error: `${TIER_LABELS[newTier]} seats ${limit} producers and you have ${usage.seatCount}. Remove producers or keep a bigger plan.` }
    }
  }

  const { data: tierRow, error: tErr } = await svc.from("subscription_tiers").select("id, stripe_price_id, is_active").eq("tier_name", newTier).maybeSingle()
  if (tErr || !tierRow) return { ok: false, error: `The ${TIER_LABELS[newTier]} plan could not be read${tErr ? ` (${tErr.message})` : ""} — nothing changed.` }
  if ((tierRow as { is_active?: boolean }).is_active === false) return { ok: false, error: `The ${TIER_LABELS[newTier]} plan is not currently offered.` }

  const { data: subRow, error: sErr } = await svc.from("subscriptions").select("id, stripe_subscription_id")
    .eq("brokerage_id", auth.brokerageId).in("status", ["active", "trialing", "past_due", "paused"]).order("updated_at", { ascending: false }).limit(1).maybeSingle()
  if (sErr) return { ok: false, error: `Your subscription could not be read (${sErr.message}) — nothing changed.` }
  const stripeSubId = (subRow as { stripe_subscription_id?: string | null } | null)?.stripe_subscription_id ?? null
  const priceId = (tierRow as { stripe_price_id?: string | null }).stripe_price_id ?? null

  let stripeApplied = false
  let stripeSkipped = false
  let chargedPriceId = priceId
  if (stripeSubId) {
    if (!priceId) return { ok: false, error: `The ${TIER_LABELS[newTier]} plan has no Stripe price published yet — contact us to change plan.` }
    const r = await stripeSwapPrice(stripeSubId, priceId)
    if (!r.applied && !r.skipped) return { ok: false, error: `Stripe refused the plan change: ${r.error ?? "unknown"}. Nothing changed.` }
    stripeApplied = r.applied
    stripeSkipped = r.skipped
    chargedPriceId = r.priceId ?? priceId
  } else {
    stripeSkipped = true // trial / invoiced tenant: local change only, checkout collects on the new tier
  }

  if (subRow) {
    const { data: written, error: wErr } = await svc.from("subscriptions")
      .update({ tier_id: (tierRow as { id: string }).id, ...(chargedPriceId ? { stripe_price_id: chargedPriceId } : {}), updated_at: new Date().toISOString() })
      .eq("id", (subRow as { id: string }).id).select("id")
    if (wErr) return { ok: false, error: `Stripe ${stripeApplied ? "was repriced but" : "untouched;"} the subscription row refused the tier change: ${wErr.message}` }
    if ((written ?? []).length !== 1) return { ok: false, error: "The subscription row matched nothing — the tier was not changed." }
  }
  const synced = await syncBrokeragePlanTier(auth.brokerageId)
  if (synced !== newTier) {
    // sync derives from the subscription row; a trial tenant with no row still needs plan_tier moved.
    const { data: w2, error: pErr } = await svc.from("brokerages").update({ plan_tier: newTier, updated_at: new Date().toISOString() }).eq("id", auth.brokerageId).select("id")
    if (pErr || (w2 ?? []).length !== 1) return { ok: false, error: `The plan could not be written${pErr ? ` (${pErr.message})` : ""}.` }
  }

  await auditSeatDoor(svc, auth, "subscription.tier_changed_by_tenant", auth.brokerageId, { from: fromTier, to: newTier, direction, stripe_applied: stripeApplied, stripe_skipped: stripeSkipped, producers: usage.seatCount })
  return { ok: true, from: fromTier, to: newTier, direction, stripeApplied, stripeSkipped }
}

/**
 * APPLY A DISCOUNT CODE TO THE LIVE SUBSCRIPTION (wave 141H) — the door for
 * "seat packages" and every later invoice: a Stripe subscription-level discount
 * reaches the plan item, the seat-package item (stripeSetSeatPackages above) and
 * the renewals, per Stripe's own applies_to rules. code → Stripe validation →
 * eligibility (the subscription's actual product ids) → stripeApplyCoupon (the
 * save-offer's survivor) → redemption ledger → action ledger + audit. Tenant from
 * the SESSION, COMMERCE roster (it moves the bill). Refuses IMMEDIATELY and
 * specifically; never computes a price — the next Stripe invoice is the amount.
 */
export async function applyDiscountCodeAction(code: string): Promise<
  | { ok: true; code: string; summary: string; stripeApplied: boolean }
  | { ok: false; error: string }
> {
  const auth = await requireTenantCommerceAdmin()
  if (!auth.ok) return auth
  const typed = String(code ?? "").trim()
  if (!typed) return { ok: false, error: "Enter a code to apply it" }
  const svc = createServiceClient()

  const { data: brokerage, error: bErr } = await svc.from("brokerages").select("plan_tier").eq("id", auth.brokerageId).maybeSingle()
  if (bErr || !brokerage) return { ok: false, error: `Your plan could not be read${bErr ? ` (${bErr.message})` : ""} — nothing changed.` }
  const { data: subRow, error: sErr } = await svc.from("subscriptions").select("id, stripe_subscription_id, stripe_customer_id, status")
    .eq("brokerage_id", auth.brokerageId).in("status", ["active", "trialing", "past_due", "paused"]).order("updated_at", { ascending: false }).limit(1).maybeSingle()
  if (sErr) return { ok: false, error: `Your subscription could not be read (${sErr.message}) — nothing changed.` }
  const stripeSubId = (subRow as { stripe_subscription_id?: string | null } | null)?.stripe_subscription_id ?? null
  if (!subRow || !stripeSubId) return { ok: false, error: "Your plan is not linked to Stripe yet — a code is applied at checkout when you add billing." }

  // The products actually on the subscription — a product-restricted coupon is judged against them.
  const { stripeRetrieveSubscription, stripeApplyCoupon } = await import("@/lib/billing/stripe-subscription-ops")
  const live = await stripeRetrieveSubscription(stripeSubId)
  const productIds: string[] = live.ok
    ? (((live.sub as any)?.items?.data ?? []) as Array<{ price?: { product?: string | { id?: string } } }>)
        .map((it) => (typeof it.price?.product === "string" ? it.price.product : it.price?.product?.id ?? null))
        .filter((p): p is string => !!p)
    : []

  const { resolveDiscountForCheckout, recordCouponRedemption } = await import("@/lib/billing/discount-codes")
  const discount = await resolveDiscountForCheckout(svc, {
    brokerageId: auth.brokerageId, tier: (brokerage as { plan_tier?: string | null }).plan_tier ?? null, code: typed, productIds,
    customerId: (subRow as { stripe_customer_id?: string | null }).stripe_customer_id ?? null, isFirstTransaction: false,
  })
  if (discount.status === "refused") return { ok: false, error: discount.message }
  if (discount.status === "skipped") return { ok: false, error: discount.message }
  if (discount.status !== "applied") return { ok: false, error: "Enter a code to apply it" }

  // Consequential (FINANCIAL): claimed → applied on Stripe → settled, once per (code, subscription).
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  const subscriptionId = (subRow as { id: string }).id
  const op = await withActionLedger<{ applied: boolean; skipped: boolean; error?: string; replayed?: boolean }>(
    { brokerageId: auth.brokerageId, action: "billing.subscription.apply_discount_code", actor: { type: "user", userId: auth.userId },
      subject: { type: "subscription", id: subscriptionId, ref: discount.code }, cycle: `discount:${discount.code}:${stripeSubId}`,
      reasonCode: "HUMAN_REQUESTED", reasonDetail: `discount code ${discount.code} applied by the tenant`, riskClass: "FINANCIAL",
      systemSource: "billing_lifecycle", detail: { code: discount.code, source: discount.source, stripe_coupon_id: discount.stripeCouponId, promotion_code_id: discount.promotionCodeId, product_ids: productIds } },
    () => stripeApplyCoupon(stripeSubId, discount.stripeCouponId, { promotionCodeId: discount.promotionCodeId }),
    {
      settle: (r) => ({ status: r.applied ? "executed" : "failed", outcome: r.applied ? "applied" : r.skipped ? "stripe_unconfigured" : "stripe_refused", provider: "stripe", providerRef: discount.promotionCodeId ?? discount.stripeCouponId, error: r.error ?? null }),
      replay: () => ({ applied: true, skipped: false, replayed: true }),
    },
  )
  if (!op.applied) return { ok: false, error: op.skipped ? "Payments are not configured in this environment — the code could not be applied." : `Stripe refused the code: ${op.error ?? "unknown"}. Nothing changed.` }

  // The redemption ledger (platform coupons only; a Stripe-only promotion code has no platform row).
  if (discount.couponId) {
    const r = await recordCouponRedemption(svc, { couponId: discount.couponId, brokerageId: auth.brokerageId, redeemedBy: auth.userId })
    if (!r.ok) console.error("[billing] discount applied on Stripe but the redemption ledger refused:", r.error)
  }
  await auditSeatDoor(svc, auth, "subscription.discount_code_applied", auth.brokerageId, { code: discount.code, source: discount.source, stripe_subscription_id: stripeSubId, promotion_code_id: discount.promotionCodeId, stripe_coupon_id: discount.stripeCouponId, replayed: op.replayed === true })
  const { revalidatePath } = await import("next/cache")
  revalidatePath("/settings/billing")
  return { ok: true, code: discount.code, summary: discount.summary, stripeApplied: true }
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// AN OFFICE'S BILLING PAGE (wave 159 resume, lane 159A1 — owner rulings OC-2 and OC-10; owner canaries 3, 32 and 33).
// What a books seat may open, office by office: each office's seat cap and active agents, and the earnings of the vendors that
// office SPONSORS (vendors.sponsor_location_id, m1365 — lib/vendors/vendor-scope.ts readVendorSponsorOffices). A TENANT-WIDE seat
// (lib/auth/agent-work-oversight.ts assertOfficeBillingReach on the tenant account) sees every office plus the tenant aggregate
// of all vendor earnings; an OFFICE broker sees only their own offices and only the vendors those offices sponsor — never
// another office's, never the tenant account. A sponsor that is not recorded counts in the tenant aggregate only. Everything is
// read with the SESSION's ids, gate first, then the service client; every read's error is read (fail closed, in words).
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

export interface OfficeVendorEarnings { vendors: number; gross: number; net: number; pending: number; available: number; paidOut: number }
export interface OfficeBillingOffice { id: string; name: string; seatCap: number | null; activeAgents: number; vendorEarnings: OfficeVendorEarnings }
export interface OfficeBillingView {
  ok: boolean
  error?: string
  /** "tenant" — the tenant owner / finance (every office + the aggregate); "offices" — an office broker (their offices only). */
  scope: "tenant" | "offices" | null
  offices: OfficeBillingOffice[]
  /** Tenant-wide seats only: all vendor earnings of the tenant, and how many vendors have no recorded sponsoring office. */
  tenantVendorAggregate: (OfficeVendorEarnings & { unsponsoredVendors: number }) | null
  /** False until the owner applies m1365 — no vendor's sponsoring office is recorded, so no office sees vendor earnings. */
  sponsorRecorded: boolean
}

const NO_EARNINGS = (): OfficeVendorEarnings => ({ vendors: 0, gross: 0, net: 0, pending: 0, available: 0, paidOut: 0 })

function foldVendorEarnings(rows: Array<{ vendor_id: string; gross_amount: number | null; net_amount: number | null; status: string | null }>, vendorIds: ReadonlySet<string>): OfficeVendorEarnings {
  const out = NO_EARNINGS()
  const seen = new Set<string>()
  for (const r of rows) {
    if (!vendorIds.has(r.vendor_id)) continue
    seen.add(r.vendor_id)
    const net = Number(r.net_amount ?? 0)
    out.gross += Number(r.gross_amount ?? 0)
    out.net += net
    if (r.status === "pending") out.pending += net
    else if (r.status === "available") out.available += net
    else if (r.status === "paid_out") out.paidOut += net
  }
  out.vendors = vendorIds.size
  return out
}

export async function getOfficeBillingViewAction(): Promise<OfficeBillingView> {
  const refused = (error: string): OfficeBillingView => ({ ok: false, error, scope: null, offices: [], tenantVendorAggregate: null, sponsorRecorded: false })
  const session = await createClient()
  const { data: { user } } = await session.auth.getUser()
  if (!user) return refused("Sign in to open billing.")
  const svc = createServiceClient()
  const { data: me, error: meErr } = await svc.from("users").select("user_type, brokerage_id").eq("id", user.id).maybeSingle()
  if (meErr) return refused("Your seat could not be read — billing is held until it can.")
  const brokerageId = (me as { brokerage_id?: string | null } | null)?.brokerage_id ?? null
  if (!brokerageId) return refused("Your seat is not in a brokerage.")
  const viewer = { userId: user.id, brokerageId, userType: (me as { user_type?: string | null }).user_type ?? null }
  const { assertOfficeBillingReach } = await import("@/lib/auth/agent-work-oversight")
  const tenant = await assertOfficeBillingReach(svc, viewer, { locationId: null, act: "read" })
  if (!tenant.ok && "unreadable" in tenant && tenant.unreadable) return refused(tenant.error)

  const { data: locs, error: locErr } = await svc.from("locations").select("id, name, seat_cap, status").eq("brokerage_id", brokerageId).order("name")
  if (locErr) return refused("The brokerage's offices could not be read — billing is held until they can be.")
  const allOffices = ((locs ?? []) as Array<{ id: string; name: string | null; seat_cap: number | null; status: string | null }>)
  let inReach = allOffices
  if (!tenant.ok) {
    // Not tenant-wide: only the offices this seat's own office billing rule admits (each asked, never assumed).
    const admitted: typeof allOffices = []
    for (const o of allOffices) {
      const r = await assertOfficeBillingReach(svc, viewer, { locationId: o.id, act: "read" })
      if (r.ok) admitted.push(o)
      else if ("unreadable" in r && r.unreadable) return refused(r.error)
    }
    if (admitted.length === 0) return refused(tenant.error)
    inReach = admitted
  }
  const officeIds = new Set(inReach.map((o) => o.id))

  const { data: agents, error: agentErr } = await svc.from("agents").select("location_id, is_active").eq("brokerage_id", brokerageId)
  if (agentErr) return refused("The brokerage's agents could not be read — billing is held until they can be.")
  const activeByOffice = new Map<string, number>()
  for (const a of (agents ?? []) as Array<{ location_id: string | null; is_active: boolean | null }>) {
    if (!a.location_id || a.is_active === false) continue
    activeByOffice.set(a.location_id, (activeByOffice.get(a.location_id) ?? 0) + 1)
  }

  const { readVendorSponsorOffices } = await import("@/lib/vendors/vendor-scope")
  const sponsors = await readVendorSponsorOffices(svc, brokerageId)
  if (!sponsors.ok) return refused(`${sponsors.error} Billing is held until it can be.`)
  const vendorsByOffice = new Map<string, Set<string>>()
  const unsponsored = new Set<string>()
  for (const [vendorId, loc] of sponsors.byVendor) {
    if (!loc) { unsponsored.add(vendorId); continue }
    if (!vendorsByOffice.has(loc)) vendorsByOffice.set(loc, new Set())
    vendorsByOffice.get(loc)!.add(vendorId)
  }
  // Least privilege: an office broker's read names only the vendors their offices sponsor.
  const readable = tenant.ok ? [...sponsors.byVendor.keys()] : [...officeIds].flatMap((id) => [...(vendorsByOffice.get(id) ?? [])])
  let earnings: Array<{ vendor_id: string; gross_amount: number | null; net_amount: number | null; status: string | null }> = []
  if (readable.length > 0) {
    const { data: e, error: eErr } = await svc.from("vendor_earnings").select("vendor_id, gross_amount, net_amount, status").eq("brokerage_id", brokerageId).in("vendor_id", readable)
    if (eErr) return refused("Vendor earnings could not be read — billing is held until they can be.")
    earnings = (e ?? []) as typeof earnings
  }

  const offices: OfficeBillingOffice[] = inReach.map((o) => ({
    id: o.id, name: o.name ?? "Office", seatCap: o.seat_cap ?? null, activeAgents: activeByOffice.get(o.id) ?? 0,
    vendorEarnings: foldVendorEarnings(earnings, vendorsByOffice.get(o.id) ?? new Set()),
  }))
  const tenantVendorAggregate = tenant.ok
    ? { ...foldVendorEarnings(earnings, new Set(sponsors.byVendor.keys())), unsponsoredVendors: unsponsored.size }
    : null
  return { ok: true, scope: tenant.ok ? "tenant" : "offices", offices, tenantVendorAggregate, sponsorRecorded: sponsors.recorded }
}
