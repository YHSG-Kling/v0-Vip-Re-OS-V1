// lib/platform/public-tiers.ts
// ─────────────────────────────────────────────────────────────────────────────
// THE ONE public tier loader — /signup and /pricing render the SAME DB-driven
// plans (keep-one). Prices + copy are the single source of truth in
// subscription_tiers: a production price change is a DB update, not a code
// change. Nothing here is hardcoded except the row → card field mapping.
//
// CUSTOM-PRICED TIERS (wave 87C — owner: "multi location tier is custom pricing
// for seats"; the live Multi-Location row still carries a 199900 / 1999000
// placeholder, which /pricing rendered as "$1,999 / month" with a "Start free
// trial" button). A tier whose seat band is null (lib/billing/plan-catalog.ts
// isCustomPricedTier — derived, never a second list) is loaded with
// customPriced: true and its catalogue amounts ZEROED here, at the one loader,
// so no public surface (pricing, get-started, the AI sales rep's tier lines,
// the growth board) can show or quote the placeholder; each renders the
// custom-pricing door instead. The owner's catalogue value is untouched.

import { isCustomPricedTier, customPricingDoorPath } from "@/lib/billing/plan-catalog"

export interface PublicTier {
  tierName: string
  displayName: string
  description: string
  bullets: string[]
  featured: boolean
  monthlyCents: number
  annualCents: number
  setupCents: number
  /** Quoted by a person — amounts are zeroed; render tierPriceLabel + tierCallToAction. */
  customPriced: boolean
}

/** Load the active, publicly-marketable tiers (cheapest first). */
export async function loadPublicTiers(svc: any): Promise<PublicTier[]> {
  const { data, error } = await svc
    .from("subscription_tiers")
    .select("tier_name, display_name, description, marketing_bullets, is_featured, monthly_price_cents, annual_price_cents, setup_fee_cents")
    .eq("is_active", true)
    .order("monthly_price_cents", { ascending: true })
  if (error) return []
  return ((data ?? []) as any[]).map((t) => publicTierFromRow(t))
}

/** PURE: one subscription_tiers row → the public card. A custom-priced tier's
 *  catalogue amounts never leave this function. */
export function publicTierFromRow(t: Record<string, any>): PublicTier {
  const customPriced = isCustomPricedTier(t.tier_name as string)
  return {
    tierName: t.tier_name as string,
    displayName: (t.display_name as string) ?? t.tier_name,
    description: (t.description as string) ?? "",
    bullets: Array.isArray(t.marketing_bullets) ? (t.marketing_bullets as string[]) : [],
    featured: !!t.is_featured,
    monthlyCents: customPriced ? 0 : (t.monthly_price_cents ?? 0),
    annualCents: customPriced ? 0 : (t.annual_price_cents ?? 0),
    setupCents: customPriced ? 0 : (t.setup_fee_cents ?? 0),
    customPriced,
  }
}

/** Format cents → whole dollars ("$149"); "—" when the tier has no price yet. */
export function formatTierPrice(cents: number | undefined | null): string {
  if (!cents || cents <= 0) return "—"
  return "$" + Math.round(cents / 100).toLocaleString("en-US")
}

/** The headline price for a public card: "Custom pricing" for a quoted tier. */
export function tierPriceLabel(t: Pick<PublicTier, "monthlyCents" | "customPriced">): string {
  return t.customPriced ? "Custom pricing" : formatTierPrice(t.monthlyCents)
}

/** The self-serve free trial's length — the ONE number the sign-up action (app/actions/auth/signup-brokerage.ts) provisions and
 *  the renewal sentence below states. */
export const SELF_SERVE_TRIAL_DAYS = 14

export interface SubscriptionOffer {
  tier: Pick<PublicTier, "displayName" | "monthlyCents" | "annualCents" | "setupCents" | "customPriced">
  activation: "trial" | "paid"
  billingCycle: "monthly" | "annual"
  trialDays: number
}

/**
 * PURE — THE AUTOMATIC-RENEWAL SENTENCE shown directly above the sign-up's subscription box (wave 159, lane 159L resumed; draft
 * v2026-12-07 document 02 §3). It states, from the tier row's own numbers and never a literal: the plan, the price, the billing
 * cycle, the setup fee, that it renews automatically until canceled, and how to cancel. The sign-up page renders it and the server
 * rebuilds it from the catalog and records the exact sentence on the receipt — the same function, so what was shown is what is kept.
 */
export function subscriptionRenewalTerms(o: SubscriptionOffer): string {
  const name = o.tier.displayName
  if (o.tier.customPriced) return `The ${name} plan is priced by a person: nothing is created or charged until you accept a written quote, and the quote states the price, the billing cycle and how renewal and cancellation work.`
  const cents = o.billingCycle === "annual" ? o.tier.annualCents : o.tier.monthlyCents
  if (!(o.tier.monthlyCents > 0) || (o.activation === "paid" && !(cents > 0))) return `The price of the ${name} plan is not set yet, so nothing can be charged; you will see the price and agree to it before any charge.`
  const setup = o.tier.setupCents > 0 ? `, plus a one-time ${formatTierPrice(o.tier.setupCents)} setup fee on the first invoice` : ""
  const cancel = "You can cancel online at any time from the Billing page; canceling stops the next renewal."
  if (o.activation === "trial") {
    const annual = o.tier.annualCents > 0 ? ` (or each year at ${formatTierPrice(o.tier.annualCents)} a year if you choose annual billing)` : ""
    return `Your ${o.trialDays}-day free trial starts with no card, and nothing is charged during it; the trial does not turn into a paid plan by itself. If you later subscribe to the ${name} plan, it renews automatically each month at ${formatTierPrice(o.tier.monthlyCents)} a month${annual} until you cancel${setup}. ${cancel}`
  }
  const period = o.billingCycle === "annual" ? "year" : "month"
  // Clearance memo string B-01 (02 §3, §4): the notices the lifecycle sweep sends (lib/billing/stripe-subscription-ops.ts) and the
  // 30-day price-change lead (PRICE_CHANGE_NOTICE_DAYS) are stated here, where the person agrees.
  return `You are subscribing to the ${name} plan now. It renews automatically each ${period} at ${formatTierPrice(cents)} a ${period} until you cancel${setup}. ${cancel} You keep access until the end of the ${period} you paid for. We email you before each renewal: 7 days ahead for a monthly plan, and at least 30 days ahead for a yearly plan. A price change takes effect only after 30 days' notice.`
}

/** The card's call to action: a quoted tier opens the sales door, never a trial/checkout. */
export function tierCallToAction(t: Pick<PublicTier, "tierName" | "customPriced">): { label: string; href: string } {
  return t.customPriced
    ? { label: "Contact sales", href: customPricingDoorPath(t.tierName) }
    : { label: "Start free trial", href: `/signup?tier=${encodeURIComponent(t.tierName)}` }
}
