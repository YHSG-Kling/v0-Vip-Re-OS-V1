// lib/billing/stripe-account-scope.ts
// ═══════════════════════════════════════════════════════════════════════════
// WHICH STRIPE ACCOUNT — the rule, stated once, as data. PURE: no I/O, no
// `server-only`, so the guard can assert it without a database.
// ═══════════════════════════════════════════════════════════════════════════
//
// OWNER RULING (verbatim): "the stripe account will be per tenant and platform so
// no configuration should be hardcoded."
//
// That REPLACES the architecture the previous wave documented, which was one
// global `STRIPE_SECRET_KEY` for everybody. lib/providers/tenancy-matrix.ts said
// it outright — "Never tenant-owned keys" — and ENV_CONFIGURATION.md,
// PRODUCTION-READINESS.md, lib/platform/launch-checklist.ts and
// lib/platform/go-live-readiness.ts all wrote that single key into a go-live
// board. All five are corrected.
//
// ── THE RULE ───────────────────────────────────────────────────────────────
//
// A Stripe API call is made BY a merchant of record. The merchant is the party
// that COLLECTS the money, never the party that happens to trigger the request.
// So:
//
//   payee === "platform"   →  the PLATFORM's Stripe account
//   payee is anyone else   →  that TENANT's own Stripe account
//
// There is no third answer and, deliberately, no default. The failure this file
// exists to prevent is a tenant-side charge quietly landing on the platform's
// account (the platform collects money it did not earn, on a customer it does not
// have) or the reverse (a tenant's account is charged for the platform's own
// invoice). Both are money defects — a wrong Stripe account is a wrong invoice,
// a wrong 1099 and a wrong refund destination — so the resolver
// (lib/billing/resolve-stripe-account.ts) REFUSES rather than falling back.
//
// ── WHY THE PAYEE AND NOT THE TENANT ───────────────────────────────────────
//
// "Per tenant" does not mean "every Stripe call a tenant causes runs on their
// account". A brokerage paying us for its seats is a payment TO the platform: the
// platform is the merchant, the platform's account is charged, the platform's
// webhook secret signs the receipt. The tenant's own account is for the money the
// tenant collects — vendor package fees, client payments — and for the money it
// pays out. Reading the direction off the payer instead of the payee inverts
// exactly the SaaS-subscription path, which is the one with live tiers behind it.
//
// The vendor money paths already have their directions pinned as data in
// lib/vendors/vendor-money-directions.ts; the sides below agree with that file
// path-for-path, and the guard asserts the agreement rather than trusting it.

/** Who can hold money in this product. Same vocabulary as
 *  lib/vendors/vendor-money-directions.ts :: MoneyParty, widened to the owner
 *  scopes lib/connections/scope.ts cascades over. */
export type StripeMoneyParty = "platform" | "brokerage" | "team" | "agent" | "vendor" | "contact"

/** The two Stripe accounts that exist. "tenant" resolves through the ownership
 *  cascade (agent → team → brokerage); "platform" resolves to the product's own. */
export type StripeAccountSide = "platform" | "tenant"

/**
 * THE RULE. Pure, total, and with no default branch: every party is either the
 * platform or is not.
 */
export function stripeAccountSideFor(payee: StripeMoneyParty): StripeAccountSide {
  return payee === "platform" ? "platform" : "tenant"
}

export interface StripeMoneyPath {
  /** Stable id — used in assertions and refusal messages, never renamed lightly. */
  readonly id: string
  readonly payer: StripeMoneyParty
  readonly payee: StripeMoneyParty
  /** Where the call is made from, so a reader can check the claim against code. */
  readonly livesIn: string
  /** One sentence a human can hold against the owner ruling. */
  readonly says: string
}

/**
 * EVERY Stripe money path this repo has, with its payee named. The guard walks
 * this list and asserts each path's side against `stripeAccountSideFor`, so a new
 * path cannot be added without stating who collects.
 *
 * This is a roster of DIRECTIONS, not of call sites — several paths share a file.
 */
export const STRIPE_MONEY_PATHS: readonly StripeMoneyPath[] = [
  {
    id: "tenant_saas_subscription",
    payer: "brokerage",
    payee: "platform",
    livesIn: "app/actions/billing.ts · lib/billing/subscription-activation.ts · app/api/billing/webhook/route.ts",
    says: "A brokerage pays the platform for its plan. The platform is the merchant; the platform's Stripe account is charged.",
  },
  {
    id: "tenant_ai_overage",
    payer: "brokerage",
    payee: "platform",
    livesIn: "lib/billing/ai-overage.ts · app/api/cron/ai-overage-billing/route.ts",
    says: "Per-tier AI overage is platform revenue on the platform's account — CLAUDE.md §5, 'AI is platform-covered, with per-tier overage'.",
  },
  {
    id: "vendor_platform_tier",
    payer: "vendor",
    payee: "platform",
    livesIn: "app/api/webhooks/stripe/vendor/route.ts · lib/kernel/vendor-subscription.ts",
    says: "A marketplace vendor pays the PLATFORM for its own tier — VENDOR_PLATFORM_TIER in lib/vendors/vendor-money-directions.ts. Not a brokerage's money.",
  },
  {
    id: "vendor_package",
    payer: "vendor",
    payee: "brokerage",
    livesIn: "lib/vendors/premium-placement.ts · app/actions/vendor-payments.ts (vendor_invoices, billed_to='vendor')",
    says: "A vendor pays the BROKERAGE for a package in that brokerage's marketplace — VENDOR_PACKAGE. The brokerage collects, so the brokerage's Stripe account is the merchant.",
  },
  {
    id: "vendor_job_bill",
    payer: "brokerage",
    payee: "vendor",
    livesIn: "app/actions/vendor-payments.ts (vendor_invoices, billed_to='brokerage')",
    says: "A vendor invoices the brokerage per job. The money leaves the brokerage, so it leaves the BROKERAGE's Stripe account — never the platform's.",
  },
  {
    id: "agent_payout",
    payer: "brokerage",
    payee: "agent",
    livesIn: "lib/providers/payment/index.ts :: createTransfer",
    says: "A brokerage disburses to its agent. The brokerage's account funds the transfer; the agent's Connect account receives it.",
  },
  {
    id: "client_payment",
    payer: "contact",
    payee: "brokerage",
    livesIn: "lib/providers/payment/index.ts :: createPaymentIntent",
    says: "A client pays the brokerage. The brokerage is the merchant of record and its own Stripe account settles the charge.",
  },
] as const

/** Pure: look one up by id. Returns null rather than throwing — a caller that
 *  cannot name its path must refuse, and refusing needs a value, not an exception. */
export function stripeMoneyPath(id: string): StripeMoneyPath | null {
  return STRIPE_MONEY_PATHS.find((p) => p.id === id) ?? null
}

/**
 * ═══════════════════════════════════════════════════════════════════════════
 * CONNECT TOPOLOGY — an `acct_…` is only addressable from its OWN platform.
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Picking the right ACCOUNT is the first half of the ruling; addressing a
 * DESTINATION from it is the second, and getting that half wrong is the failure
 * the owner's sentence does not cover on its own: the money leaves the correct
 * balance and lands nowhere, or Stripe refuses with "No such destination account"
 * — an opaque provider error at a portal button, which is what a payer sees
 * instead of a sentence naming what is missing.
 *
 * A transfer's `destination`, and a Checkout session's
 * `payment_intent_data[transfer_data][destination]`, may only name a connected
 * account belonging to the SAME Connect platform as the account the call is made
 * on. There are exactly two shapes a payer can be (the `mode` the resolver
 * returns, lib/billing/resolve-stripe-account.ts):
 *
 *   connect  the payer is itself an `acct_…` under the PLATFORM's Connect
 *            platform. Its siblings — every other `acct_…` this product minted —
 *            are addressable.
 *   direct   the payer holds its OWN Stripe account, and therefore its own Connect
 *            platform. Accounts minted under the product's platform are foreign to
 *            it and cannot be addressed at all.
 *
 * ── THE PREMISE, AND WHERE IT IS HELD ──────────────────────────────────────
 *
 * "Every `acct_…` in this product was minted under the PLATFORM's Connect
 * platform" is a fact about the CODE, not a stored field, so it is not carried as
 * a column that would have exactly one possible value and no second writer
 * (CLAUDE.md §1). There are two minting sites — `stripe.accounts.create` in
 * app/actions/vendor-payments.ts and `v1/accounts` in
 * lib/providers/payment/index.ts :: createConnectedAccount — and BOTH resolve the
 * platform account. scripts/stripe-account-scope-simulator.ts asserts that, so a
 * tenant-side minter cannot appear without this function being given a real input
 * for where the destination came from.
 */
export type StripePayerMode = "direct" | "connect"

export type ConnectReachability = { ok: true } | { ok: false; reason: string }

/**
 * THE RULE, pure and total over the two payer modes. `payerLabel` is only used to
 * write the refusal — a sentence naming the tenant is what an operator needs.
 */
export function connectDestinationReachable(args: {
  payerMode: StripePayerMode
  payerLabel: string
  destinationAccountId: string
}): ConnectReachability {
  if (args.payerMode === "connect") return { ok: true }
  return {
    ok: false,
    reason:
      `${args.payerLabel} holds its OWN Stripe account (a direct credential), so it is its own Connect platform — but ` +
      `${args.destinationAccountId} was created under THIS PRODUCT's Connect platform and is not reachable from it. ` +
      `Stripe would refuse the call with an opaque "no such destination account". Either onboard this payee under the ` +
      `brokerage's own Stripe Connect platform, or connect the brokerage through Stripe Connect (Settings → Connections) ` +
      `so payer and payee sit under the same platform. Refusing rather than paying out of the wrong balance.`,
  }
}

/**
 * ═══════════════════════════════════════════════════════════════════════════
 * THE RESIDUAL, NAMED — tenant money still running on the PLATFORM's key.
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Stating it as DATA rather than as a note, for the reason
 * lib/vendors/vendor-money-directions.ts states its own directions as data: a
 * known-wrong money path that lives only in prose gets re-derived as correct by
 * the next reader.
 *
 * ── THE LIST IS EMPTY. THE MECHANISM IS NOT. ───────────────────────────────
 *
 * OWNER RULING (verbatim): "no sites should move tenant money on the platform key."
 *
 * Both entries this list carried are GONE BY REPOINTING, not by deletion — the
 * §1 "deleting to move a number" failure is exactly what an empty list would be
 * if the finder went with it. Each names where it went:
 *
 *   · `app/actions/vendor-payments.ts` :: `stripe.transfers.create()`
 *     (pathId `vendor_job_bill` — a brokerage paying a vendor for a job it
 *     commissioned) → SURVIVOR `lib/providers/payment/index.ts :: createTransfer`,
 *     called from `initiateVendorPayout` with `{ side: "tenant", brokerageId }`
 *     taken from `resolveWriteContext()`. That function existed with no caller;
 *     this is its first, so nothing was duplicated to get here.
 *
 *   · `app/actions/vendor-payments.ts` :: `stripe.checkout.sessions.create()`
 *     (pathId `client_payment` — a contact paying a vendor invoice through the
 *     portal) → SURVIVOR `lib/providers/payment/index.ts :: createCheckoutSession`,
 *     BUILT for it (§1.2 — no duplicate existed; `createPaymentIntent` cannot
 *     produce a hosted Checkout URL), called from `startVendorInvoiceCheckout`
 *     with the brokerage of the SESSION-VERIFIED contact. Its paired read,
 *     `checkout.sessions.retrieve`, moved with it to
 *     `retrieveCheckoutSession` — a session created on the tenant's account is
 *     invisible to the platform's key, so leaving the read behind would have
 *     turned a paid invoice into "checkout session does not match".
 *
 * WHAT STILL IMPORTS THE PLATFORM SEAM THERE, AND WHY THAT IS CORRECT: three
 * Connect-PLATFORM admin calls — `accounts.create`, `accountLinks.create`,
 * `accounts.retrieve`. Minting and onboarding an `acct_…` happens on the Connect
 * platform that will own it, and this product has exactly one, so those are
 * platform-scoped by construction (the same reasoning
 * lib/providers/payment/index.ts :: createConnectedAccount states). They move no
 * money and are not residuals.
 *
 * ── THE CONTROLS THAT KEEP THE EMPTY LIST HONEST ───────────────────────────
 *
 * An empty list proves nothing on its own — a broken finder and a clean tree
 * report the same zero (CLAUDE.md §2). So
 * `scripts/stripe-account-scope-simulator.ts` (C8) does not read this list as a
 * fact; it DERIVES the set by scanning comment-stripped product source for
 * money-moving calls on the platform seam, and asserts the found set equals the
 * declared set. That gives three live behaviours:
 *
 *   · a NEW tenant-money importer is found, is not declared, and fails CI;
 *   · a declaration with no matching call site is stale and fails CI;
 *   · a POSITIVE CONTROL injects `stripe.transfers.create(` into a real file and
 *     requires the finder to go red, so "0 found" is a measurement rather than a
 *     broken regex.
 *
 * The importer roster of lib/stripe.ts is held in the same block, so the platform
 * client cannot gain an undeclared consumer either.
 */
export interface StripeAccountResidual {
  readonly file: string
  /** The call site, spelled as it appears in source — C8 uses this to prove the
   *  declaration still matches a real call, so it is asserted, not decorative. */
  readonly at: string
  readonly pathId: string
  readonly why: string
}

export const TENANT_MONEY_ON_PLATFORM_KEY: readonly StripeAccountResidual[] = [] as const

/**
 * The Stripe SDK calls that MOVE MONEY, spelled as they appear on the
 * `lib/stripe.ts` platform-client proxy. C8 hunts for these in comment-stripped
 * product source; anything found must be declared in
 * TENANT_MONEY_ON_PLATFORM_KEY above (i.e. admitted as a known-wrong residual) or
 * be a platform-payee path on the published importer roster.
 *
 * Account ADMIN calls are deliberately absent: `accounts.create`,
 * `accountLinks.create` and `accounts.retrieve` administer the Connect platform
 * and move nothing.
 *
 * @proofSeam a SOURCE-SCANNER vocabulary: its reader is scripts/stripe-account-scope-simulator.ts C8, which hunts these spellings in comment-stripped product source. A running server has no source to scan, so there is no runtime half to build (lane 82E, 2026-09-25); its declared-residual sibling TENANT_MONEY_ON_PLATFORM_KEY is read at runtime by lib/platform/launch-checklist.ts (the platform Stripe row).
 */
export const MONEY_MOVING_STRIPE_CALLS = [
  "transfers.create",
  "payouts.create",
  "charges.create",
  "paymentIntents.create",
  "checkout.sessions.create",
  "invoices.pay",
  "refunds.create",
  // Legal r3e: a credit note with refund_amount returns money to the card (lib/billing/stripe-subscription-ops.ts
  // stripeRefundInvoiceByCreditNote, a platform_payee file).
  "creditNotes.create",
] as const

/**
 * THE ONE ENVIRONMENT VARIABLES THAT MAY STILL HOLD A STRIPE SECRET, AND WHOSE
 * THEY ARE.
 *
 * The owner's ruling forbids hardcoded CONFIGURATION, not the platform having a
 * home for its own credential. The platform is a single, known party with exactly
 * one Stripe account; storing that account's key in the platform's own deployment
 * environment is not configuration a tenant could ever need to override, and it is
 * the credential that has to exist BEFORE any database row can be read (the
 * bootstrap: `platform_credentials` holds 0 rows today).
 *
 * So env stays — as the PLATFORM's credential of last resort, and nothing else:
 *
 *   · lib/billing/resolve-stripe-account.ts :: resolvePlatformStripeAccount reads
 *     it only after the platform-owned `platform_credentials` row has been looked
 *     for, and only for owner_type='platform'.
 *   · resolveTenantStripeAccount NEVER reads it. A tenant with no credential is a
 *     refusal, not a fallback — falling back would charge the platform's account
 *     for a tenant's money.
 *   · scripts/stripe-account-scope-simulator.ts asserts both halves of that,
 *     including that no tenant-side code path reads these names.
 */
export const PLATFORM_ONLY_STRIPE_ENV = [
  "STRIPE_SECRET_KEY",
  "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY",
  "STRIPE_WEBHOOK_SECRET",
  "STRIPE_VENDOR_WEBHOOK_SECRET",
] as const

/**
 * The two Stripe webhook endpoints this app exposes. They are SEPARATE Stripe
 * endpoint registrations even on one account, so each has its own signing secret
 * — a secret verifies deliveries for the endpoint it was minted for and no other.
 */
export type StripeWebhookEndpoint = "tenant_billing" | "vendor_marketplace"

/** The route each endpoint is registered at, so an operator instruction and the
 *  code cannot drift. This repo has already shipped a launch checklist that told
 *  operators to register `/api/webhooks/stripe`, which is a 404. */
export const STRIPE_WEBHOOK_ROUTES: Record<StripeWebhookEndpoint, string> = {
  tenant_billing: "/api/billing/webhook",
  vendor_marketplace: "/api/webhooks/stripe/vendor",
}

/**
 * THE EVENT VOCABULARY OF THE TENANT-BILLING ENDPOINT — one list, three
 * readers (wave 80A, owner: "go ahead with the add event to stripe webhook
 * endpoint but remember we use stripe sdk"):
 *
 *   · app/api/billing/webhook/route.ts handles exactly these in its switch
 *     (scripts/stripe-webhook-events-guard.ts derives the switch's cases from
 *     stripped source and asserts set EQUALITY — an event handled but not
 *     listed is never delivered; one listed but not handled is a lie on the
 *     registration).
 *   · lib/billing/stripe-webhook-registration.ts unions them onto the
 *     endpoint's `enabled_events` through the Stripe SDK
 *     (stripe.webhookEndpoints.update — never raw HTTP).
 *   · lib/platform/launch-checklist.ts prints them in the operator
 *     instruction, so the checklist can no longer name a stale list (it did:
 *     customer.subscription.created was handled at route.ts:254 and missing
 *     from the instruction, so an operator following it registered an
 *     endpoint Stripe would never send that event to).
 *
 * The VENDOR endpoint's vocabulary is not here either — it is DERIVED in
 * lib/vendors/vendor-webhook-events.ts (payout-completion map ∪ the
 * subscription lane's list) so it can never be a second spelling; the
 * registration module resolves both through requiredWebhookEvents(endpoint).
 */
/** Legal r3e (owner, 2026-12-31: "yes add a refund button inside the OS"): the refunds made in Stripe — by the staff button's
 *  credit note or in the Stripe Dashboard — are booked by the billing webhook (lib/billing/stripe-subscription-ops.ts
 *  recordStripeRefund). Partial refunds arrive as charge.refunded too; a balance credit as credit_note.created. */
export const STRIPE_REFUND_WEBHOOK_EVENTS: readonly string[] = Object.freeze([
  "refund.created",
  "refund.updated",
  "refund.failed",
  "charge.refunded",
  "credit_note.created",
  "credit_note.voided",
])

export const TENANT_BILLING_WEBHOOK_EVENTS: readonly string[] = Object.freeze([
  "checkout.session.completed",
  "invoice.paid",
  "invoice.payment_failed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  // wave 99A — the trial reminder (app/api/billing/webhook/route.ts → sendSubscriptionReminder).
  "customer.subscription.trial_will_end",
  "account.updated",
  ...STRIPE_REFUND_WEBHOOK_EVENTS,
])

/** What a registration run decided — PURE, so the guard can drive it. */
export interface WebhookEventUnionPlan {
  /** The endpoint already enables every event (`*` or a superset) — no write. */
  inSync: boolean
  /** Stripe's wildcard is on: every event is delivered, nothing to add. */
  wildcard: boolean
  /** Events the route handles that the endpoint did not enable. */
  missing: string[]
  /** Events the endpoint enables that the route does not handle — reported
   *  (drift the other way), never removed: another consumer may need them. */
  extra: string[]
  /** The list to write: current ∪ required, deduplicated, stable order. */
  enabledAfter: string[]
}

/**
 * PURE: the UNION a registration writes. `enabled_events` on
 * webhookEndpoints.update REPLACES the list (Stripe API reference: "You may
 * edit the url, the list of enabled_events, and the status"), so the caller
 * must send current ∪ required — sending only the missing events would
 * silently DROP every event another consumer registered on the same endpoint.
 * `['*']` means every event and is left alone.
 */
export function planWebhookEventUnion(current: readonly string[], required: readonly string[] = TENANT_BILLING_WEBHOOK_EVENTS): WebhookEventUnionPlan {
  const cur = [...new Set(current.map((e) => String(e).trim()).filter(Boolean))]
  const req = [...new Set(required.map((e) => String(e).trim()).filter(Boolean))]
  if (cur.includes("*")) return { inSync: true, wildcard: true, missing: [], extra: [], enabledAfter: cur }
  const have = new Set(cur)
  const need = new Set(req)
  const missing = req.filter((e) => !have.has(e))
  const extra = cur.filter((e) => !need.has(e))
  return { inSync: missing.length === 0, wildcard: false, missing, extra, enabledAfter: [...cur, ...missing] }
}

/**
 * The config-blob keys a stored Stripe credential may carry each endpoint's
 * WEBHOOK signing secret under. Closed on purpose — a config blob is
 * caller-supplied, and scanning it for anything that "looks like" a signing
 * secret would let a user-typed key become one. Same discipline, and the same
 * reason, as lib/connections/credential-secret.ts :: CONFIG_SECRET_KEYS.
 */
export const STRIPE_WEBHOOK_CONFIG_KEYS: Record<StripeWebhookEndpoint, readonly string[]> = {
  tenant_billing: ["webhook_secret", "stripe_webhook_secret", "signing_secret"],
  vendor_marketplace: ["vendor_webhook_secret", "stripe_vendor_webhook_secret"],
}

/** The env var holding the PLATFORM account's signing secret for each endpoint.
 *  Platform scope only — a tenant's signing secret is never an env var, because
 *  there are N tenants and env vars are singular by construction. */
export const PLATFORM_WEBHOOK_ENV: Record<StripeWebhookEndpoint, string> = {
  tenant_billing: "STRIPE_WEBHOOK_SECRET",
  vendor_marketplace: "STRIPE_VENDOR_WEBHOOK_SECRET",
}

/** Pure: the signing secret for one endpoint out of a credential row's config
 *  blob, or null when it carries none. An empty string is NOT a secret — a blank
 *  form box writes `""`, and `""` passed to signature verification rejects every
 *  delivery with an opaque error instead of an honest "no secret stored". */
export function webhookSecretFromConfig(
  config: unknown,
  endpoint: StripeWebhookEndpoint = "tenant_billing",
): string | null {
  if (!config || typeof config !== "object") return null
  const blob = config as Record<string, unknown>
  for (const key of STRIPE_WEBHOOK_CONFIG_KEYS[endpoint]) {
    const v = blob[key]
    if (typeof v === "string" && v.trim() !== "") return v
  }
  return null
}
