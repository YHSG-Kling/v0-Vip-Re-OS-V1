"use client"

import { useState } from "react"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { Label } from "@/components/ui/label"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { CreditCard, Calendar, AlertTriangle, BadgePercent, Loader2 } from "lucide-react"
import { useToast } from "@/hooks/use-toast"
import {
  cancelSubscription,
  getCancellationSaveOfferAction,
  acceptCancellationSaveOfferAction,
  applyDiscountCodeAction,
} from "@/app/actions/billing"
import type { SaveOffer } from "@/lib/platform/save-offer"
import { formatTenantSeatLimit, normalizeCatalogSeatLimit } from "@/lib/kernel/tier-role-matrix"
import { pluralNoun } from "@/lib/utils"
import { UpgradeModal, ONLINE_PAYMENT_READY } from "./upgrade-modal"
import { isCustomPricedTier } from "@/lib/billing/plan-catalog"

/** The plan as the ONE billing reader reports it (app/actions/billing.ts getBillingAdminAction — what Business administration
 *  shows). WAVE 159 round QZ (lane FJ): this card named the plan from the subscription row's tier embed and printed "No Plan"
 *  beside an Active badge, a renewal date and a Cancel button for a Multi-Location tenant. */
export interface PlanFacts {
  label: string | null
  tierKey: string | null
  status: string | null
  renewsOn: string | null
  cancelAt: string | null
  seatsInUse: number | null
  seatLimit: number | null
}

interface CurrentPlanCardProps {
  subscription: any
  /** The catalogue row for the plan — read for its PRICE only. */
  tier: any
  tiers: any[]
  brokerageId: string
  /** The plan from the survivor reader; null when it could not be read (see planError). */
  plan?: PlanFacts | null
  planError?: string | null
}

const longDate = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })

const fmtCents = (c: number) =>
  `$${(c / 100).toLocaleString("en-US", { maximumFractionDigits: c % 100 === 0 ? 0 : 2 })}`

export function CurrentPlanCard({ subscription, tier, tiers, brokerageId, plan = null, planError = null }: CurrentPlanCardProps) {
  const [isAnnual, setIsAnnual] = useState(false)
  const [upgradeModalOpen, setUpgradeModalOpen] = useState(false)
  const { toast } = useToast()

  // Cancellation flow: loading offer → (offer | confirm) → done.
  const [cancelOpen, setCancelOpen] = useState(false)
  const [cancelStep, setCancelStep] = useState<"loading" | "offer" | "confirm">("loading")
  const [saveOffer, setSaveOffer] = useState<SaveOffer | null>(null)
  const [busy, setBusy] = useState(false)
  // wave 141H — apply a discount code to the LIVE subscription (seat packages, renewals).
  // Stripe validates; the next Stripe invoice is the amount. Prefixed handlers (wave-137 lesson).
  const [discountCodeInput, setDiscountCodeInput] = useState("")
  const [discountCodeBusy, setDiscountCodeBusy] = useState(false)
  const [discountCodeApplied, setDiscountCodeApplied] = useState<{ code: string; summary: string } | null>(null)

  const handleDiscountCodeApply = async () => {
    if (!discountCodeInput.trim()) return
    setDiscountCodeBusy(true)
    try {
      const res = await applyDiscountCodeAction(discountCodeInput)
      if (res.ok) {
        setDiscountCodeApplied({ code: res.code, summary: res.summary })
        setDiscountCodeInput("")
        toast({ title: `${res.code} applied`, description: `${res.summary} — it appears on your next Stripe invoice.` })
      } else {
        toast({ title: "Code not applied", description: res.error, variant: "destructive" })
      }
    } finally {
      setDiscountCodeBusy(false)
    }
  }

  // Did we read a plan at all? "no plan" and "unlimited plan" both arrive at a
  // null seat cap; only this tells them apart. WAVE 159 round QZ (lane FJ): asked of
  // the survivor reader's plan, not of whether the catalogue row resolved.
  const hasTier = Boolean(plan?.label)
  const status: string | null = plan?.status ?? null
  const renewsOn = plan?.renewsOn ?? subscription?.current_period_end ?? null
  const renewalDate = renewsOn ? longDate(renewsOn) : "the end of the current billing period"
  // A plan exists, none is chosen yet, or it could not be read — three answers, never "No Plan" beside "Active".
  const planState: "unread" | "none" | "chosen" = !plan ? "unread" : hasTier ? "chosen" : subscription?.id ? "chosen" : "none"
  const canCancel = planState === "chosen" && Boolean(subscription?.id) && !plan?.cancelAt

  // A custom-priced tier (multi-location) bills the QUOTED amount on the
  // tenant's own Stripe price, never the catalogue placeholder (wave 87C).
  const customPriced = isCustomPricedTier(plan?.tierKey ?? tier?.tier_name)
  // No price is printed that nobody set: a plan whose catalogue row was not read shows no price line (it used to say "N/A").
  const monthlyPrice: string | null = customPriced
    ? "Custom pricing"
    : tier?.monthly_price_cents
      ? `$${(tier.monthly_price_cents / 100).toFixed(2)}`
      : null
  const annualPrice: string | null = customPriced
    ? "Custom pricing"
    : tier?.annual_price_cents
      ? `$${(tier.annual_price_cents / 100).toFixed(2)}`
      : null
  const shownPrice = isAnnual ? annualPrice : monthlyPrice
  // Revenue seats as the seat ledger counts them (resolveSeatUsage — the count Business administration shows), against the
  // plan's effective cap. NULL cap = unlimited, folded once (normalizeCatalogSeatLimit); no plan never borrows "Unlimited".
  const capWords = formatTenantSeatLimit(hasTier, plan?.seatLimit)
  const inUse = plan?.seatsInUse ?? null
  const seatWords = !hasTier
    ? capWords
    : inUse === null
      ? `${capWords} revenue ${pluralNoun(normalizeCatalogSeatLimit(plan?.seatLimit) ?? 2, "seat")} · in use not counted yet`
      : normalizeCatalogSeatLimit(plan?.seatLimit) === null
        ? `${inUse.toLocaleString("en-US")} revenue ${pluralNoun(inUse, "seat")} in use · no seat cap on this plan`
        : `${inUse.toLocaleString("en-US")} of ${capWords} revenue ${pluralNoun(normalizeCatalogSeatLimit(plan?.seatLimit) ?? 2, "seat")} in use`

  const annualSavings = !customPriced && tier?.monthly_price_cents && tier?.annual_price_cents
    ? Math.round(100 - (tier.annual_price_cents / (tier.monthly_price_cents * 12)) * 100)
    : 0

  // Open the cancel flow — check for a retention offer BEFORE showing confirm.
  const startCancelFlow = async () => {
    setCancelOpen(true)
    setCancelStep("loading")
    setSaveOffer(null)
    try {
      const res = await getCancellationSaveOfferAction()
      if (res.ok && res.offer) {
        setSaveOffer(res.offer)
        setCancelStep("offer")
      } else {
        setCancelStep("confirm") // no offer configured / ineligible — straight to confirm
      }
    } catch {
      setCancelStep("confirm")
    }
  }

  const handleAcceptOffer = async () => {
    setBusy(true)
    try {
      const res = await acceptCancellationSaveOfferAction()
      if (res.ok) {
        toast({ title: "Offer applied — glad you're staying", description: `Your discount: ${res.summary}. It will show on your next invoice.` })
        setCancelOpen(false)
      } else {
        toast({ title: "Could not apply the offer", description: res.error, variant: "destructive" })
      }
    } finally {
      setBusy(false)
    }
  }

  const handleCancelSubscription = async () => {
    if (!subscription?.id) return
    setBusy(true)
    try {
      await cancelSubscription(subscription.id)
      toast({ title: "Cancellation scheduled", description: `Your subscription remains active until ${renewalDate}.` })
      setCancelOpen(false)
    } catch (error: any) {
      toast({ title: "Cancellation failed", description: error?.message ?? "Please try again.", variant: "destructive" })
    } finally {
      setBusy(false)
    }
  }

  const getStatusBadge = (status: string | null) => {
    switch (status) {
      case "active":
        return <Badge className="bg-green-100 text-green-800">Active</Badge>
      case "trialing":
        return <Badge className="bg-blue-100 text-blue-800">Trial</Badge>
      case "past_due":
        return <Badge className="bg-red-100 text-red-800">Past due</Badge>
      case "paused":
        return <Badge className="bg-amber-100 text-amber-900">Paused</Badge>
      case "cancelled":
      case "canceled":
        return <Badge className="bg-gray-100 text-gray-800">Cancelled</Badge>
      default:
        return <Badge variant="outline">No subscription on record</Badge>
    }
  }

  // The one way to choose or change a plan. Disabled, with the reason beside it, where online checkout cannot run.
  const choosePlanButton = (label: string) => (
    <Button onClick={() => setUpgradeModalOpen(true)} disabled={!ONLINE_PAYMENT_READY} className="min-h-touch">
      {label}
    </Button>
  )
  const paymentNote = !ONLINE_PAYMENT_READY && (
    <p className="text-xs text-muted-foreground" role="note">Online payment is not set up in this environment, so the plan can&apos;t be changed here yet.</p>
  )

  return (
    <>
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <CardTitle className="flex items-center gap-2">
                <CreditCard className="h-5 w-5" aria-hidden />
                Current plan
              </CardTitle>
              <CardDescription>
                {planState === "chosen" ? "Your plan, its seats and when it renews" : planState === "none" ? "Your brokerage has no plan yet" : "Your plan could not be shown"}
              </CardDescription>
            </div>
            {planState === "chosen" && getStatusBadge(status)}
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          {planState === "unread" ? (
            <div role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
              <p>{planError ?? "Your plan could not be read just now."} Nothing was changed. Reload the page to try again.</p>
              {/* Says what the card withholds — never "you have no plan" (wave 159 QZ, lane FP2 — rendered-empty-states census). */}
              <p className="mt-1">No details are shown until it can be read.</p>
            </div>
          ) : planState === "none" ? (
            <div className="space-y-3 rounded-lg bg-muted p-4">
              <p className="text-xl font-semibold">You haven&apos;t chosen a plan yet</p>
              <p className="text-sm text-muted-foreground">Choose a plan to add revenue seats for your agents. Your website is set up when the plan starts.</p>
              <div className="flex flex-wrap gap-3">{choosePlanButton("Choose a plan")}</div>
              {paymentNote}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg bg-muted p-4">
                <div className="min-w-0">
                  {/* Unlimited is spelled NULL in subscription_tiers.max_agents (what
                      the live multi_location row holds) and -1 in the older
                      plan_limits convention. Testing only for -1 rendered the
                      UNLIMITED plan as "null agents". One fold, shared with the
                      seat gate — lib/kernel/tier-role-matrix.ts.

                      AND THE OTHER DIRECTION: with NO plan, the cap reached that
                      same fold as null and printed "Unlimited seats" directly
                      beneath the words "No Plan". formatTenantSeatLimit takes the
                      answer to "did we read a plan at all?" so absence can no
                      longer borrow the unlimited label (§4 — fail closed). */}
                  <p className="text-2xl font-bold">{plan?.label ?? "Plan not set"}</p>
                  <p className="text-sm text-muted-foreground">{seatWords}</p>
                </div>
                {shownPrice && (
                  <div className="text-right">
                    <p className="text-xl font-semibold">
                      {shownPrice}
                      {!customPriced && (
                        <span className="text-sm font-normal text-muted-foreground">
                          /{isAnnual ? "year" : "month"}
                        </span>
                      )}
                    </p>
                    {annualSavings > 0 && isAnnual && (
                      <p className="text-xs text-green-700">Save {annualSavings}% annually</p>
                    )}
                  </div>
                )}
              </div>

              {shownPrice && !customPriced && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label htmlFor="billing-cycle">Billing cycle</Label>
                  <div className="flex items-center gap-2">
                    <span className={!isAnnual ? "font-medium" : "text-muted-foreground"}>Monthly</span>
                    <Switch
                      id="billing-cycle"
                      checked={isAnnual}
                      onCheckedChange={setIsAnnual}
                    />
                    <span className={isAnnual ? "font-medium" : "text-muted-foreground"}>Annual</span>
                  </div>
                </div>
              )}

              {renewsOn && !plan?.cancelAt && (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Calendar className="h-4 w-4" aria-hidden />
                  <span>{status === "trialing" ? "Trial ends" : "Renews"} {longDate(renewsOn)}</span>
                </div>
              )}

              {plan?.cancelAt && (
                <div className="flex items-center gap-2 p-3 bg-amber-50 border border-amber-200 rounded-lg text-amber-800 text-sm">
                  <AlertTriangle className="h-4 w-4" aria-hidden />
                  <span>
                    Your subscription will end on {longDate(plan.cancelAt)}
                  </span>
                </div>
              )}

              {/* Discount code on the live subscription (wave 141H) — only when the plan is Stripe-linked. */}
              {subscription?.stripe_subscription_id && (
                <div className="flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-center">
                  <Label htmlFor="plan-discount-code" className="text-sm whitespace-nowrap">Have a discount code?</Label>
                  <input
                    id="plan-discount-code"
                    className="h-9 flex-1 rounded-md border bg-background px-3 text-sm"
                    placeholder="e.g. LAUNCH20"
                    value={discountCodeInput}
                    onChange={(e) => setDiscountCodeInput(e.target.value.toUpperCase())}
                    disabled={discountCodeBusy}
                    aria-label="Discount code"
                  />
                  <Button variant="outline" size="sm" onClick={handleDiscountCodeApply} disabled={discountCodeBusy || !discountCodeInput.trim()}>
                    {discountCodeBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Apply"}
                  </Button>
                  {discountCodeApplied && (
                    <p className="text-xs text-emerald-700">{discountCodeApplied.code}: {discountCodeApplied.summary} — on your next invoice.</p>
                  )}
                </div>
              )}

              {/* Wraps at narrow widths (it ran past the card at 360). Cancel is secondary and only offered for a
                  subscription that exists and is not already ending. */}
              <div className="flex flex-wrap gap-3 pt-2">
                {choosePlanButton("Change plan")}
                {canCancel && (
                  <Button variant="outline" onClick={startCancelFlow} className="min-h-touch">
                    Cancel subscription
                  </Button>
                )}
              </div>
              {paymentNote}
            </>
          )}
        </CardContent>
      </Card>

      {/* Cancellation flow — save-offer first (when configured), then confirm */}
      <Dialog open={cancelOpen} onOpenChange={(open) => { if (!busy) setCancelOpen(open) }}>
        <DialogContent className="max-w-md">
          {cancelStep === "loading" && (
            <>
              <DialogHeader>
                <DialogTitle>One moment…</DialogTitle>
                <DialogDescription>Checking your account before cancelling.</DialogDescription>
              </DialogHeader>
              <div className="flex justify-center py-6">
                <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
              </div>
            </>
          )}

          {cancelStep === "offer" && saveOffer && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <BadgePercent className="h-5 w-5 text-emerald-600" />
                  {saveOffer.headline}
                </DialogTitle>
                <DialogDescription>
                  Accept the offer below and keep your AI team working — or continue to cancellation.
                </DialogDescription>
              </DialogHeader>
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-4 space-y-1">
                <p className="text-lg font-semibold text-emerald-800">{saveOffer.summary}</p>
                {saveOffer.currentMonthlyCents > 0 && (
                  <p className="text-sm text-emerald-800">
                    {fmtCents(saveOffer.discountedMonthlyCents)}/month instead of {fmtCents(saveOffer.currentMonthlyCents)}
                    {saveOffer.appliesForMonths != null
                      ? ` for ${saveOffer.appliesForMonths} month${saveOffer.appliesForMonths === 1 ? "" : "s"}`
                      : " for as long as you stay"}
                    {" — "}saving {fmtCents(saveOffer.savingsPerMonthCents)}/month.
                  </p>
                )}
                <p className="text-xs text-emerald-700">Applied to your subscription — the discount appears on your Stripe invoice.</p>
              </div>
              <div className="flex flex-col gap-2 pt-2">
                <Button onClick={handleAcceptOffer} disabled={busy} className="bg-emerald-600 hover:bg-emerald-700">
                  {busy ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}
                  Accept offer &amp; stay
                </Button>
                <Button variant="ghost" className="text-red-600" disabled={busy} onClick={() => setCancelStep("confirm")}>
                  No thanks — continue to cancel
                </Button>
              </div>
            </>
          )}

          {cancelStep === "confirm" && (
            <>
              <DialogHeader>
                <DialogTitle>Cancel Subscription?</DialogTitle>
                <DialogDescription asChild>
                  <div className="space-y-2">
                    <p>Are you sure you want to cancel your subscription? This will:</p>
                    <ul className="list-disc list-inside space-y-1 text-sm">
                      <li>Remove access to premium features at period end</li>
                      <li>Limit your agent count to the free tier</li>
                      <li>Disable AI-powered features</li>
                      <li>Archive data beyond retention limits</li>
                    </ul>
                    <p className="font-medium pt-2">
                      Your subscription will remain active until {renewalDate}.
                    </p>
                  </div>
                </DialogDescription>
              </DialogHeader>
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="outline" disabled={busy} onClick={() => setCancelOpen(false)}>
                  Keep Subscription
                </Button>
                <Button
                  onClick={handleCancelSubscription}
                  disabled={busy}
                  className="bg-red-600 hover:bg-red-700"
                >
                  {busy ? "Cancelling…" : "Yes, Cancel"}
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      <UpgradeModal
        open={upgradeModalOpen}
        onOpenChange={setUpgradeModalOpen}
        tiers={tiers}
        currentTierId={tier?.id}
        brokerageId={brokerageId}
        isAnnual={isAnnual}
      />
    </>
  )
}
