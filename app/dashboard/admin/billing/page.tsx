// app/dashboard/admin/billing/page.tsx
// Billing & Tiering admin workspace

import { redirect } from "next/navigation"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { createServiceClient } from "@/lib/supabase/service"
import { createClient } from "@/lib/supabase/server"
import { BillingDashboard } from "@/app/components/features/admin/billing-dashboard"
import {
  SubscriptionTierCard,
  type SubscriptionCardStatus,
} from "@/app/components/features/admin/subscription-tier-card"
import { toPlanTier } from "@/lib/billing/plan-tier"
import { TIER_LABELS } from "@/lib/kernel/tier-role-matrix"
import { planIncludesView } from "@/lib/usage/metric-labels"
import { OverageCalculator } from "@/app/components/features/admin/overage-calculator"
import { FeatureEntitlementList } from "@/app/components/features/admin/feature-entitlement-list"
import { BillingDiagnosticsPanel } from "@/app/components/features/admin/billing-diagnostics-panel"
import { SeatDoorCard } from "./seat-door-card"
import { isBrokerageFinanceAdmin } from "@/lib/auth/resolve-user-role"
import { SubscriptionAgreementCard } from "./subscription-agreement-card"
import { RevenueSummaryCard } from "./revenue-summary-card"
import { ReferralEarningsCard } from "./referral-earnings-card"
import { getSubscriptionAgreementAction } from "@/app/actions/admin/subscription-agreement"
import { getReferralEarningsAction } from "@/app/actions/admin/referral-earnings"
import type { ReferralEarningRow } from "@/lib/platform/referral-payouts"
import { isPlatformSuperadminIdentity } from "@/lib/platform/platform-staff-roster"
import { RoleGateNotice } from "@/app/components/shared/role-gate-notice"
import { getMySponsorConversionOffersAction, getPayerSponsorConversionViewAction } from "@/app/actions/sponsor-conversion"
import { SponsorConversionOfferCard, SponsorConversionPayerCard } from "./sponsor-conversion-card"
import { getOfficeBillingViewAction, getBillingAdminAction, type OfficeBillingView } from "@/app/actions/billing"

const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" })

/** WAVE 159 resume (lane 159A1 — OC-2 / OC-10, canaries 3, 32, 33): each office's billing a seat may open — seat cap, active
 *  agents and the earnings of the vendors the office sponsors; for a tenant-wide seat, also the tenant aggregate. */
function OfficeBillingPanel({ view }: { view: OfficeBillingView }) {
  return (
    <div className="rounded-lg border bg-card p-4 space-y-4">
      <div>
        <h2 className="text-lg font-semibold">{view.scope === "tenant" ? "Offices" : "Your office's billing"}</h2>
        {!view.sponsorRecorded && (
          <p className="text-xs text-muted-foreground mt-1">
            Which office sponsors each vendor is not recorded yet, so vendor earnings are shown to the account owner and finance only.
          </p>
        )}
      </div>
      {view.offices.length === 0 && <p className="text-sm text-muted-foreground">No offices are set up for this account.</p>}
      {view.offices.map((o) => (
        <div key={o.id} className="rounded border p-3 text-sm space-y-1">
          <p className="font-medium">{o.name}</p>
          <p className="text-muted-foreground">
            {o.activeAgents} active agent{o.activeAgents === 1 ? "" : "s"}{o.seatCap != null ? ` of ${o.seatCap} seats` : ""}
          </p>
          <p className="text-muted-foreground">
            {o.vendorEarnings.vendors === 0
              ? "No vendors are sponsored by this office."
              : `${o.vendorEarnings.vendors} sponsored vendor${o.vendorEarnings.vendors === 1 ? "" : "s"} earned ${usd(o.vendorEarnings.net)} after fees: ${usd(o.vendorEarnings.paidOut)} paid out, ${usd(o.vendorEarnings.available)} ready to pay, ${usd(o.vendorEarnings.pending)} not yet cleared.`}
          </p>
        </div>
      ))}
      {view.tenantVendorAggregate && (
        <div className="rounded border border-dashed p-3 text-sm space-y-1">
          {/* WAVE 159 round QZ (lane FQ7): "3 vendors: earned $0.00 gross, $0.00 net — … (shown here only)" read as a plan figure
              on a plan page. It now says what it is: what the vendors the brokerage sponsors have earned, and why some are listed
              only here. */}
          <p className="font-medium">Vendor earnings across the account</p>
          <p className="text-muted-foreground">
            {view.tenantVendorAggregate.vendors === 0
              ? "No vendor is sponsored on this account."
              : view.tenantVendorAggregate.gross === 0
                ? `The ${view.tenantVendorAggregate.vendors} vendor${view.tenantVendorAggregate.vendors === 1 ? "" : "s"} this account sponsors ${view.tenantVendorAggregate.vendors === 1 ? "has" : "have"} earned nothing yet.`
                : `The ${view.tenantVendorAggregate.vendors} vendor${view.tenantVendorAggregate.vendors === 1 ? "" : "s"} this account sponsors earned ${usd(view.tenantVendorAggregate.gross)} before fees and ${usd(view.tenantVendorAggregate.net)} after.`}
            {view.tenantVendorAggregate.unsponsoredVendors > 0 ? ` ${view.tenantVendorAggregate.unsponsoredVendors} ${view.tenantVendorAggregate.unsponsoredVendors === 1 ? "has" : "have"} no office recorded as sponsor, so ${view.tenantVendorAggregate.unsponsoredVendors === 1 ? "it is" : "they are"} counted here and in no office above.` : ""}
          </p>
        </div>
      )}
    </div>
  )
}

/**
 * Billing & Tiering Admin Workspace
 * Accessible only to superadmins
 * 
 * Displays:
 * - Subscription management (tier, status, period)
 * - Feature entitlements & overrides
 * - Usage & overage projections
 * - Cost tracking
 */

export const dynamic = "force-dynamic"

export default async function BillingAdminPage({
  searchParams,
}: {
  searchParams: Promise<{ brokerageId?: string }>
}) {
  // WAVE 159 (lane 159A1 — reach audit §7.2 "BillingAdminPage calls auth.getUser() on the service client"). The identity was
  // asked of the SERVICE-ROLE client, which carries no person's session: a service key is not a signed-in user, so the gate
  // below was judging nobody (and a blocked tenant routed here at login was bounced to the sign-in page). The person now comes
  // from the cookie session (lib/supabase/server), and only then is the service client used — gate first (CLAUDE.md §4).
  const session = await createClient()
  const {
    data: { user },
  } = await session.auth.getUser()

  if (!user) {
    redirect("/login")
  }
  const supabase = createServiceClient()

  // PAYWALL FIX: this page is where a blocked (past-due/expired) tenant is
  // routed at login — it must admit the TENANT'S OWN billing admins, not just
  // superadmin (the old superadmin-only gate bounced blocked tenants straight
  // back to /dashboard, defeating the paywall). Superadmin may inspect any
  // brokerage via ?brokerageId=; a tenant admin is pinned to their own.
  const { data: userProfile, error: profileErr } = await supabase
    .from("users")
    .select("user_type, platform_role, brokerage_id")
    .eq("id", user.id)
    .maybeSingle()
  // A refused read is not "no profile" (which sends a person to onboarding): fail closed, in words.
  if (profileErr) {
    return <div className="max-w-3xl mx-auto px-4 py-8 text-sm text-muted-foreground">We could not confirm your seat right now, so billing is not shown. Please try again shortly.</div>
  }

  // ONE DEFINITION (owner ruling 1, 2026-08-24): the both-columns test was spelled
  // out here. Survivor: lib/platform/platform-staff-roster.ts:isPlatformSuperadminIdentity.
  const isSuper = isPlatformSuperadminIdentity(userProfile?.user_type, (userProfile as any)?.platform_role)
  const isTenantBillingAdmin = isBrokerageFinanceAdmin({ user_type: userProfile?.user_type ?? "" })
  if (!userProfile) redirect("/dashboard/onboarding")
  // WAVE 157 (lane 157E, D13): a seat whose payer cancelled lands HERE (the paywall's exempt page) — its own conversion offer is
  // its billing surface. The SESSION's own offers only (the action reads auth, never a parameter).
  const mySponsorOffers = await getMySponsorConversionOffersAction()
  const sponsorOfferCard = mySponsorOffers.ok && mySponsorOffers.offers.length > 0
    ? <SponsorConversionOfferCard view={mySponsorOffers} />
    : null
  if (!isSuper && !isTenantBillingAdmin) {
    if (sponsorOfferCard) return <div className="max-w-3xl mx-auto px-4 py-8">{sponsorOfferCard}</div>
    return <RoleGateNotice surface="Billing" audience="your broker, broker owner and brokerage admins" />
  }

  // WAVE 159 resume (lane 159A1 — owner ruling OC-2, canary 3): WHICH billing this seat opens. A tenant-wide books seat (the
  // owner of record, a tenant grant, finance — or any books seat of a tenant with fewer than two offices) gets the whole page
  // below; an OFFICE broker of a multi-office tenant gets their own office's billing and nothing of the tenant account — no
  // plan card, no seat purchase, no "Manage billing" portal, no subscription or cancellation (each of those doors also refuses
  // them server-side: app/actions/billing.ts tenantBillingReach). A refused or blind read shows its words (fail closed).
  const officeView = isSuper ? null : await getOfficeBillingViewAction()
  if (officeView && !officeView.ok) {
    return <div className="max-w-3xl mx-auto px-4 py-8 text-sm text-muted-foreground">{officeView.error ?? "Billing could not be opened."}</div>
  }
  if (officeView?.scope === "offices") {
    return (
      <div className="max-w-4xl mx-auto px-4 py-8 space-y-6">
        {sponsorOfferCard}
        <div>
          <h1 className="text-3xl font-bold mb-2">Office billing</h1>
          <p className="text-sm text-muted-foreground">
            Your office&apos;s seats and the vendors it sponsors. Plan, payment-method, refund and subscription changes are made by the
            account owner or finance.
          </p>
        </div>
        <OfficeBillingPanel view={officeView} />
      </div>
    )
  }

  const params = await searchParams
  const brokerageId = isSuper
    ? (params.brokerageId || (userProfile as any).brokerage_id || user.id)
    : (userProfile as any).brokerage_id

  // LANE 1 (m481): the platform-authored subscription agreement, signed in-app
  // by the tenant's own admins. This page is where a blocked tenant lands at
  // login AND where an activating tenant manages their subscription — the
  // natural seam to surface the contract. Shown only to the tenant's own admins
  // (signing binds THEIR brokerage; a superadmin inspecting another tenant via
  // ?brokerageId= must not be offered someone else's signature line). The
  // agreement is surfaced, not enforced: no blocking gate is added here — see
  // the m481 follow-up note (a hard gate would strand live tenants).
  let agreementView = null
  if (isTenantBillingAdmin && (userProfile as any).brokerage_id) {
    const agreementRes = await getSubscriptionAgreementAction()
    if (agreementRes.ok) agreementView = agreementRes.view
  }

  // REFERRAL EARNINGS — the RECIPIENT half of subscriber-referral payouts
  // (owner ruling: "posted and received by the recipient"). Payouts POSTED to
  // THIS tenant (referral_payouts.recipient_brokerage_id, m573) render here —
  // the tenant's own money page — with a "confirm received" acknowledgment.
  // SESSION tenant only (§4): the action resolves the brokerage from the
  // session profile, never from ?brokerageId=, so a superadmin inspecting
  // another tenant sees their OWN earnings or nothing, never someone else's
  // acknowledgment buttons. Pre-m573 the ledger is absent and this renders
  // nothing (the action reports `unavailable`, the card returns null on empty).
  // The PAYER's view of the conversion offers its cancellation produced — status only (lib/kernel/sponsor-conversion.ts).
  const payerSponsorView = isTenantBillingAdmin && (userProfile as any).brokerage_id ? await getPayerSponsorConversionViewAction() : null

  let referralEarnings: ReferralEarningRow[] = []
  if (isTenantBillingAdmin && (userProfile as any).brokerage_id) {
    const earningsRes = await getReferralEarningsAction()
    if (earningsRes.ok) referralEarnings = earningsRes.rows
  }

  // ── THE PLAN CARD WAS TELLING EVERY TENANT THE SAME THING, AND IT WAS FALSE ──
  //
  // This card was rendered `tierName="starter" status="active"` — two literals.
  //   · 'starter' is the RETIRED tier vocabulary (scripts/1023-align-plan-tier-
  //     vocabulary.sql mapped starter → solo_agent); brokerages.plan_tier is
  //     CHECK-constrained to solo_agent | team | brokerage | multi_location, so
  //     no tenant has ever been on it.
  //   · 'active' is worse, because THIS PAGE IS THE PAYWALL DESTINATION
  //     (lib/kernel/onboarding.ts routes a blocked tenant here). A past-due or
  //     lapsed tenant was sent to a page that told them their subscription was
  //     ACTIVE — and the card renders its "Cancel Subscription" button on
  //     exactly that value, so it also offered to cancel a subscription that in
  //     the live database does not exist.
  //
  // Both now come from the row. `subscriptions` is read for the real status and
  // `brokerages.plan_tier` names the plan; with no subscription row (the live
  // state for both tenants) the card says so instead of asserting "ACTIVE".
  const [{ data: planRow, error: planErr }, { data: subRow, error: subErr }] = await Promise.all([
    supabase.from("brokerages").select("plan_tier, name").eq("id", brokerageId).maybeSingle(),
    supabase
      .from("subscriptions")
      .select("status")
      .eq("brokerage_id", brokerageId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ])
  // A refused read is not "no subscription" (CLAUDE.md §3): the page says it could not read the plan instead of guessing one.
  if (planErr || subErr) {
    console.error("[admin-billing] plan or subscription read refused:", planErr?.message ?? subErr?.message)
    return <div className="max-w-3xl mx-auto px-4 py-8 text-sm text-muted-foreground">Your plan could not be read right now, so billing is not shown. Nothing was changed. Please try again shortly.</div>
  }
  // WAVE 159 round QZ (lane FQ7): the plan's renewal, seats and price — from the ONE billing reader, which reads the SESSION's
  // brokerage. So it is asked only when the page shows that brokerage; a platform viewer inspecting another tenant by
  // ?brokerageId= gets no lines rather than their own tenant's facts under someone else's name (fail closed, §4).
  const showsOwnBrokerage = brokerageId === (userProfile as any).brokerage_id
  const billingView = showsOwnBrokerage ? await getBillingAdminAction() : null
  const planFacts = billingView?.ok
    ? { tierKey: billingView.tier ?? null, renewsOn: billingView.renewsOn, cancelAt: billingView.cancelAt, seatsInUse: billingView.seatsInUse, seatLimit: billingView.seatLimit, monthlyPriceCents: billingView.monthlyPriceCents ?? null }
    : null
  const brokerageName = (planRow as { name?: string | null } | null)?.name ?? null
  const planTierName = toPlanTier((planRow as { plan_tier?: string | null } | null)?.plan_tier)
  const planDisplayName = TIER_LABELS[planTierName]
  // WHAT THE PLAN INCLUDES — from the ONE allowance source (wave 159 round QZ, lane SD): plan_limits for the brokerage's plan
  // tier, the rows the usage page meters against and the projection beside this card decides "no plan limits" on
  // (lib/kernel/billing.ts calculateOverageExposure). The card was a fixed sentence promising "AI, video, contacts and deals"
  // while the projection said no limits were on record. A refused read is said as one (null), never as "none on record".
  const { data: limitRows, error: limitErr } = await supabase.from("plan_limits").select("metric, limit_value").eq("plan_tier", planTierName)
  if (limitErr) console.error("[admin-billing] plan_limits read refused:", limitErr.message)
  const includes = planIncludesView(planDisplayName, limitErr ? null : ((limitRows ?? []) as Array<{ metric: string; limit_value: number | string | null }>))
  const storedStatus = (subRow as { status?: string | null } | null)?.status ?? null
  const cardStatus: SubscriptionCardStatus =
    storedStatus === "active" || storedStatus === "trialing" || storedStatus === "past_due" ||
    storedStatus === "cancelled" || storedStatus === "paused"
      ? storedStatus
      : "none"

  return (
    <div className="min-h-screen bg-background">
      <div className="max-w-7xl mx-auto px-4 py-8">
        {/* Header */}
        <div className="mb-8 flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-4xl font-bold mb-2">Billing & Tiering</h1>
            {/* WAVE 159 round QZ (lane FJ): a tenant admin read platform wording ("…for brokerages") and never their own name. */}
            <p className="text-gray-600">
              {isSuper
                ? "Manage subscriptions, feature entitlements, and usage for brokerages"
                : `Your plan, seats and what's included for ${brokerageName ?? "your brokerage"}`}
            </p>
          </div>
          {/* THE PAYWALL DEAD-ENDED HERE. lib/kernel/onboarding.ts routes a
              blocked tenant to this page, and the only money action on it was
              "Manage billing" — the Stripe billing PORTAL, which
              lib/billing/stripe-portal.ts refuses outright without an existing
              stripe_customer_id ("No billing account yet — subscribe to a plan
              first"). Nothing on this page let anyone subscribe, so a lapsed
              tenant was routed to a page whose single button told them to do
              something the page did not offer. The checkout is not missing —
              it lives on /settings/billing (CurrentPlanCard → UpgradeModal →
              app/actions/billing.ts startSubscriptionCheckout) — so this links
              to it rather than growing a second one (§1). */}
          {/* ONE billing link (wave 159 round QZ, lane SD): "Manage billing" (the payment portal) here and the plan card's "Plan
              details, invoices and plan changes" read as two routes to one thing. TOMBSTONE: the portal button left this header;
              SURVIVOR: /settings/billing (app/settings/billing/page.tsx), the tenant's billing page — plan, invoices and now the
              portal button — which the plan card links to. With no subscription the plan card has no link, so the header offers
              "Choose a plan" to the same page; with one, the card's link is the page's only billing route. */}
          {cardStatus === "none" && (
            <div className="flex items-center gap-2">
              <Button asChild size="sm">
                <Link href="/settings/billing">Choose a plan</Link>
              </Button>
            </div>
          )}
        </div>

        {/* Brokerage Selector — platform staff only (wave 159): ?brokerageId= is honoured for them alone, so a tenant admin was
            shown a raw id and an invitation to view "other brokerages" that the page then ignored. */}
        {isSuper && <div className="mb-6 p-4 bg-gray-50 rounded-lg border">
          <label className="text-sm font-semibold">Current Brokerage ID:</label>
          <input
            type="text"
            value={brokerageId}
            readOnly
            className="mt-2 px-3 py-2 bg-white border rounded w-full font-mono text-sm"
          />
          <p className="mt-2 text-xs text-gray-600">
            Pass ?brokerageId=YOUR_ID to view other brokerages
          </p>
        </div>}

        {/* Main Grid — WAVE 159 round QZ (lane FQ7): the plan comes FIRST (it was the 4th card, under a destructive "Stop
            sponsoring this team…" that was the page's first control), then the seat summary, then the sponsor and office
            cards. "What your plan includes" moved to the right rail, which at 1440 held one short card above ~1,000px of blank. */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left Column - Plan, seats, sponsorship, agreement */}
          <div className="lg:col-span-2 space-y-6">
            <SubscriptionTierCard
              brokerageId={brokerageId}
              tierName={planDisplayName}
              status={cardStatus}
              platformControls={isSuper}
              facts={planFacts}
            />
            {billingView && !billingView.ok && (
              <p className="text-sm text-muted-foreground" role="status">
                {billingView.error ?? "Your plan's renewal, seats and price could not be read just now."} Nothing was changed.
              </p>
            )}
            <SeatDoorCard />
            {sponsorOfferCard}
            {payerSponsorView?.ok && <SponsorConversionPayerCard view={payerSponsorView} />}
            {agreementView && <SubscriptionAgreementCard initialView={agreementView} />}
            {referralEarnings.length > 0 && <ReferralEarningsCard initialRows={referralEarnings} />}
            {/* PLATFORM-ONLY PANELS (wave 159 round QZ, lane FJ). BillingDashboard and FeatureEntitlementList call
                /api/admin/billing/dashboard (and the list writes …/entitlements/[id]) — superadmin-only (requireSuperadminAuth) — so a tenant
                admin got two red "Superadmin access required" panels on their own billing page, a refusal dressed as a fault,
                and the URL carried the tenant id. They render for platform staff only; the tenant's plan, seats and what the
                plan includes are on the cards beside them and on the usage page linked below. */}
            {isSuper && <BillingDashboard brokerageId={brokerageId} />}
            {isSuper && <FeatureEntitlementList brokerageId={brokerageId} />}
          </div>

          {/* Right Column - what the plan includes, the usage projection, and the offices (moved here from the left column: at 1440
              this rail was blank from ~640px down while the left ran on — wave 159 round QZ, lane SD). */}
          <div className="space-y-6">
            {!isSuper && (
              <div className="rounded-lg border p-4 text-sm" data-plan-includes={includes.state}>
                <h2 className="font-semibold">What your plan includes</h2>
                <p className="mt-1 text-muted-foreground">{includes.text}</p>
                {includes.lines.length > 0 && (
                  <ul className="mt-2 space-y-1">
                    {includes.lines.map((l) => <li key={l}>{l}</li>)}
                  </ul>
                )}
                {includes.state === "none" ? (
                  <Link href="/support" className="mt-2 inline-flex min-h-touch items-center font-medium text-primary underline underline-offset-2">
                    Contact support
                  </Link>
                ) : (
                  <Link href="/dashboard/settings/usage" className="mt-2 inline-flex min-h-touch items-center font-medium text-primary underline underline-offset-2">
                    See how much of each this period has used
                  </Link>
                )}
              </div>
            )}
            <OverageCalculator brokerageId={brokerageId} projectionDays={30} />
            {officeView?.ok && <OfficeBillingPanel view={officeView} />}
            {/* PLATFORM-WIDE revenue: superadmin only. A tenant billing admin
                lands on this same page (it is where a blocked tenant is routed
                at login), so the card is not rendered for them at all — and the
                action behind it enforces the same gate server-side. */}
            {isSuper && <RevenueSummaryCard />}
            {/* Superadmin-only support drill-down (handler-parity wave 60B): calls
                the per-brokerage subscription/entitlement GET routes for an
                ARBITRARY brokerage id, independent of the page's own ?brokerageId=.
                Gated the same way RevenueSummaryCard is — platform staff only. */}
            {isSuper && <BillingDiagnosticsPanel defaultBrokerageId={brokerageId} />}
          </div>
        </div>
      </div>
    </div>
  )
}
