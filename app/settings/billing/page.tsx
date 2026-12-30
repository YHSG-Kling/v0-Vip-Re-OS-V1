import { createClient } from "@/lib/supabase/server"
import { redirect } from "next/navigation"
import { isBrokerageFinanceAdmin } from "@/lib/auth/resolve-user-role"
import {
  getSubscriptionTiers,
  getCurrentSubscription,
  getInvoiceHistory,
  getOfficeBillingViewAction,
  getBillingAdminAction,
} from "@/app/actions/billing"
// TOMBSTONE (wave 143J): getBillingUsage stood in this import. The usage card now renders
// loadUsageOverview (plan_limits joined to usage_counters + live stock counts) — the survivor
// that already serves /dashboard/settings/usage — instead of billing_usage rows set against
// limits this page invented (see the note on the removed `|| 1000 / 5 / 60` fallbacks below).
import { loadUsageOverview } from "@/app/actions/usage-overview"
// TOMBSTONE (§1.3): sixteen dead imports stood here — Card/CardContent/
// CardHeader/CardTitle/CardDescription, Badge, Button, Progress, the seven
// lucide icons (CreditCard, FileText, AlertTriangle, Users, Cpu, HardDrive,
// Video) and UpgradeModal. None was referenced in this file. They are leftovers
// from the inline version of this page, whose markup was EXTRACTED into the
// three child components below; the functionality did not disappear, it moved:
//   · the plan card + cancel flow → ./current-plan-card.tsx
//   · the four usage meters       → ./usage-section.tsx
//   · the invoice table           → ./invoice-history-table.tsx
// UpgradeModal is the one worth naming separately: it is not unused product,
// it is RENDERED by CurrentPlanCard (current-plan-card.tsx:300) and opened by
// its own "Upgrade Plan" button, so importing it here as well was a second
// reference to a component this page never mounts.
import { CurrentPlanCard } from "./current-plan-card"
import { OwnerCancelCard } from "./owner-cancel-card"
// The payment portal button moved here from Billing & Tiering's header (wave 159 round QZ, lane SD): this is the tenant's
// billing page (plan, invoices and now the payment card), and that page links to it once instead of offering two routes.
import { ManageBillingButton } from "@/app/dashboard/admin/billing/manage-billing-button"
import type { PlanFacts } from "./current-plan-card"
import { UsageSection } from "./usage-section"
import { InvoiceHistoryTable } from "./invoice-history-table"
import { noInvoicesYetWords } from "@/lib/billing/plan-catalog"
import { ensureAgentContextInPlace } from "@/lib/identity/ensure-agent-context"
import { userTypeLabel, normalizeCatalogSeatLimit } from "@/lib/kernel/tier-role-matrix"
import { usageCardAddsToPlanCard } from "@/lib/usage/metric-labels"
import { RoleGateNotice } from "@/app/components/shared/role-gate-notice"

export const dynamic = "force-dynamic"

export default async function BillingSettingsPage() {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect("/login")


  // Self-healing identity: provision a missing brokerage/agents row IN PLACE before
  // reading the profile, so an incomplete account renders this page instead of being
  // bounced away (the "bounce" class in the live walkthrough). The redirect below now
  // only fires for an account that genuinely cannot self-provision — a pending
  // brokerage invite, or a staff user whose brokerage comes from their org.
  await ensureAgentContextInPlace()
  const { data: profile } = await supabase
    .from("users")
    .select("id, user_type, brokerage_id")
    .eq("id", user.id)
    .maybeSingle()

  // Role gate: broker-level only — use the CANONICAL set (isBrokerageFinanceAdmin), not a
  // hand-typed ["broker","admin"] that silently excluded superadmin / broker_admin
  // / broker_owner and bounced the actual owner off their own billing page.
  if (!profile?.brokerage_id || !isBrokerageFinanceAdmin(profile)) {
    // The owner of record who is not on the finance roster (a solo agent) still needs the cancel door the billing emails name.
    if (profile?.brokerage_id) {
      const { createServiceClient } = await import("@/lib/supabase/service")
      const { assertSubscriptionCancelReach } = await import("@/lib/auth/agent-work-oversight")
      const svc = createServiceClient()
      const reach = await assertSubscriptionCancelReach(svc, { userId: user.id, brokerageId: profile.brokerage_id, userType: profile.user_type })
      if (reach.ok) {
        const { data: s, error } = await svc.from("subscriptions").select("id, cancel_at, current_period_end").eq("brokerage_id", profile.brokerage_id)
          .not("stripe_subscription_id", "is", null).in("status", ["active", "trialing", "past_due"]).order("created_at", { ascending: false }).limit(1).maybeSingle()
        return <OwnerCancelCard subscription={s ?? null} readFailed={!!error} />
      }
    }
    // WAVE 159 round QZ (lane FJ): the notice names WHO keeps the plan and seats, so the person knows whom to ask. Read with
    // the person's own session (their brokerage only); a refused or empty read keeps the role words rather than guessing.
    const owner = profile?.brokerage_id ? await brokerOwnerName(supabase, profile.brokerage_id) : null
    return (
      <RoleGateNotice
        surface="The billing page"
        audience={owner
          ? `your broker owner, ${owner}, and your brokerage's admins. Ask them to change the plan or seats`
          : "your broker, broker owner and brokerage admins. Ask them to change the plan or seats"}
      />
    )
  }

  // WAVE 159 resume (lane 159A1 — owner ruling OC-2, canary 3): this page IS the tenant account (plan, cancel, discount,
  // invoices from the platform). An office broker of a multi-office tenant opens their OFFICE's billing instead — the same
  // rule every door on this page asks server-side (app/actions/billing.ts tenantBillingReach). A blind read shows its words.
  const officeView = await getOfficeBillingViewAction()
  if (!officeView.ok) {
    return <div className="max-w-3xl mx-auto px-4 py-8 text-sm text-muted-foreground">{officeView.error ?? "Billing could not be opened."}</div>
  }
  if (officeView.scope === "offices") redirect("/dashboard/admin/billing")

  const brokerageId = profile.brokerage_id

  // Parallel data fetching
  const [tiers, subscription, overview, invoices, billing] = await Promise.all([
    getSubscriptionTiers(),
    getCurrentSubscription(brokerageId),
    loadUsageOverview(),
    getInvoiceHistory(brokerageId),
    getBillingAdminAction(),
  ])

  // THE PLAN — ONE READER (wave 159 round QZ, lane FJ). This page named the plan from the subscription row's tier_id embed and
  // so said "No Plan" (with an Active badge, a renewal date and Cancel) for a tenant whose Business administration page said
  // "Multi-Location · active, 9 revenue seats": two readers, two answers. It now reads the survivor Business administration
  // reads (getBillingAdminAction: brokerages.plan_tier through TIER_LABELS, the subscription by the seat terms, the seat count
  // through resolveSeatUsage). The catalogue row is still looked up — for the PRICE only — by that plan's key.
  const plan: PlanFacts | null = billing.ok
    ? { label: billing.tierLabel, tierKey: billing.tier ?? null, status: billing.status, renewsOn: billing.renewsOn, cancelAt: billing.cancelAt, seatsInUse: billing.seatsInUse, seatLimit: billing.seatLimit, monthlyPriceCents: billing.monthlyPriceCents ?? null }
    : null
  const currentTier = (billing.tier ? (tiers ?? []).find((t: { tier_name?: string | null }) => t.tier_name === billing.tier) : null) ?? subscription?.subscription_tiers
  // `max_agents || 1` was the bug: the live multi_location tier stores NULL for
  // UNLIMITED, and `|| 1` turned that into a ONE-seat cap on the tenant's own
  // billing page — the exact opposite of what they pay for. NULL now travels
  // through as null and UsageSection folds it via the shared normalizer.
  //
  // TOMBSTONE (wave 159 round QZ, lane FJ): the cap was `currentTier?.max_agents ?? null` — the catalogue row's band, which
  // left out the tenant's extra seats and custom terms, and was null (UNLIMITED) whenever no catalogue row was read. It is now
  // the survivor's effective limit (effectiveSeatLimit over the tenant's terms), still NULL for unlimited, never `|| 1`.
  const maxAgents: number | null = plan ? plan.seatLimit : null
  // …and the SECOND reading of that same absent value: whether a catalogue row
  // was read AT ALL. Without this, a tenant with no subscription (every tenant
  // on this database today — `subscriptions` holds 0 rows) reached the identical
  // `null` and was shown UNLIMITED seats beside the words "No Plan". Absence of
  // an entitlement must not render as the largest entitlement sold (§4).
  //
  // WAVE 159 round QZ (lane FJ): "was a plan READ" is now asked of the survivor — a canonical plan_tier read — not of whether
  // the subscription row's tier embed resolved (it did not, so a Multi-Location tenant read as "No plan").
  const hasTier = Boolean(plan && plan.label)
  // Wave 143J: `features?.ai_calls_monthly || 1000`, `features?.storage_gb || 5` and
  // `features?.video_minutes_monthly || 60` stood here. subscription_tiers.features carries
  // none of those keys (live: eight boolean flags), so every tenant was shown an invented
  // allowance. The plan's real allowances are plan_limits rows; the overview joins them.
  const usageOverview = overview.ok && overview.data ? { metrics: overview.data.metrics } : null
  const usageError = overview.ok ? null : (overview.error ?? "Usage is unavailable right now.")
  // ONE place for "how many seats, against what" (wave 159 round QZ, lane TD): the usage card is drawn only when it says more than
  // the plan card's seat sentence (lib/usage/metric-labels.ts usageCardAddsToPlanCard). Where it would only repeat it, the plan
  // card carries the "every metric" link instead.
  const showUsageCard = usageCardAddsToPlanCard({
    usageReadFailed: !usageOverview,
    metrics: usageOverview?.metrics ?? [],
    planChosen: hasTier,
    planUnreadable: !plan,
    seatCap: normalizeCatalogSeatLimit(maxAgents),
  })

  return (
    <div className="container mx-auto p-6 space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          {/* Whose settings, as whom (wave 159 round QZ, lane TD): the settings shell names the tenant only, and below md it has no
              "Settings" label at all. The role is the viewer's own users.user_type, read above, in the one label map. */}
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-muted-foreground" data-testid="billing-eyebrow">
            Settings · {userTypeLabel(profile.user_type)}
          </p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight">Billing & Subscription</h1>
          <p className="text-muted-foreground mt-1">
            {billing.ok && billing.payerName
              ? `The plan, seats, usage and invoices for ${billing.payerName}.`
              : "Your brokerage's plan, seats, usage and invoices."}
          </p>
        </div>
      </div>

      {/* Current Plan Card. The payment portal (lane SD moved it to this page) is offered BY the card, beside the plan, and only
          where it can open: online payment switched on and a Stripe-linked subscription. It sat in the page header above "Online
          payment isn't switched on", a third billing action beside "Contact us to change your plan" (wave 159 round QZ, lane TD). */}
      <CurrentPlanCard
        subscription={subscription}
        tier={currentTier}
        tiers={tiers}
        brokerageId={brokerageId}
        plan={plan}
        planError={billing.ok ? null : (billing.error ?? "Your plan could not be read just now.")}
        manageBilling={<ManageBillingButton />}
        usageLink={!showUsageCard}
      />

      {/* Usage Section — only when it says more than the plan card (showUsageCard above). */}
      {showUsageCard && (
        <UsageSection
          overview={usageOverview}
          error={usageError}
          hasTier={hasTier}
          maxAgents={maxAgents}
          seatsInUse={plan ? plan.seatsInUse : null}
          planUnreadable={!plan}
        />
      )}

      {/* Invoice History */}
      <InvoiceHistoryTable
        invoices={invoices}
        emptyWords={noInvoicesYetWords({ renewsOn: plan?.renewsOn ?? null, status: plan?.status ?? null, planChosen: hasTier })}
      />
    </div>
  )
}

/** The brokerage's broker owner by name, read with the viewer's own session (their own brokerage only). Null when the read is
 *  refused, empty or ambiguous — the notice then keeps the role words. */
async function brokerOwnerName(supabase: Awaited<ReturnType<typeof createClient>>, brokerageId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from("users")
    .select("first_name, last_name")
    .eq("brokerage_id", brokerageId)
    .eq("user_type", "broker_owner")
    .is("deleted_at", null)
    .limit(2)
  if (error || !data || data.length !== 1) return null
  const row = data[0] as { first_name?: string | null; last_name?: string | null }
  const name = [row.first_name, row.last_name].map((x) => String(x ?? "").trim()).filter(Boolean).join(" ")
  return name || null
}
