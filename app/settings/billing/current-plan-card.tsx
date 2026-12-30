"use client"

import { useState, type ReactNode } from "react"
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
import Link from "next/link"
import { revenueSeatWords } from "@/lib/kernel/tier-role-matrix"
import { UpgradeModal, ONLINE_PAYMENT_READY } from "./upgrade-modal"
import { isStripeBillingLive } from "@/lib/billing/stripe-status"
import { isCustomPricedTier, planPriceWords, formatPlanCents, subscriptionStatusWords, NO_PRICE_ON_RECORD } from "@/lib/billing/plan-catalog"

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
  /** The monthly price ON RECORD (monthlyPriceOnRecord — the rule the platform console asks too); null = none set. */
  monthlyPriceCents?: number | null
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
  /** The payment-portal button (ManageBillingButton), rendered by the card only where the portal can open (portalCanOpen). */
  manageBilling?: ReactNode
  /** The page drew no usage card (it would only repeat the seat sentence): the card carries the "every metric" link. */
  usageLink?: boolean
}

/** PURE — may the card offer the payment portal? (wave 159 round QZ, lane TD) Only where it can open: online payment is switched on
 *  (the publishable key, ONLINE_PAYMENT_READY) AND the subscription is Stripe-linked (createBrokerageBillingPortalAction opens the
 *  portal for the subscription's stripe_customer_id). "Manage billing" sat in the header directly above "Online payment isn't
 *  switched on for your account yet" — a door the screen itself said was shut. */
/** @proofSeam scripts/wave159-td-guard.ts drives it on fixture plans; production caller: CurrentPlanCard (this file). */
export function portalCanOpen(onlinePaymentReady: boolean, subscription: { stripe_customer_id?: string | null } | null | undefined): boolean {
  return onlinePaymentReady && Boolean(String(subscription?.stripe_customer_id ?? "").trim())
}

const longDate = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })

const fmtCents = (c: number) =>
  `$${(c / 100).toLocaleString("en-US", { maximumFractionDigits: c % 100 === 0 ? 0 : 2 })}`

export function CurrentPlanCard({ subscription, tier, tiers, brokerageId, plan = null, planError = null, manageBilling = null, usageLink = false }: CurrentPlanCardProps) {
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
  // WAVE 159 round QZ (lane FQ7) — THE PRICE IN THE ONE SET OF WORDS (lib/billing/plan-catalog.ts planPriceWords). This card
  // said "Custom pricing" for a tenant the platform console said had "No price on record": two spellings of one fact. The
  // amount is the billing reader's monthlyPriceOnRecord (the same rule the console asks), else the catalogue row's; no amount
  // is SAID ("No price on record — contact support"), never printed as $0 and never dressed as a negotiated price.
  const monthlyCents: number | null = plan?.monthlyPriceCents ?? (tier?.monthly_price_cents != null ? Number(tier.monthly_price_cents) : null)
  const monthlyWords = planPriceWords(monthlyCents, { customPriced })
  const priceMissing = monthlyWords === NO_PRICE_ON_RECORD
  const annualCents: number | null = !customPriced && !priceMissing && tier?.annual_price_cents ? Number(tier.annual_price_cents) : null
  const shownPrice = isAnnual && annualCents ? `${formatPlanCents(annualCents)}/year` : monthlyWords
  // Revenue seats as the seat ledger counts them (resolveSeatUsage — the count Business administration shows), against the
  // plan's effective cap, in the ONE sentence (revenueSeatWords) the admin billing page prints too. NULL cap = unlimited;
  // no plan never borrows "Unlimited".
  const seatWords = revenueSeatWords(hasTier, plan?.seatLimit, plan?.seatsInUse ?? null)

  const annualSavings = annualCents && monthlyCents
    ? Math.round(100 - (annualCents / (monthlyCents * 12)) * 100)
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

  // The badge reads the ONE status vocabulary (subscriptionStatusWords) — "On trial", "Payment past due" — the words the
  // platform's directory and console print for the same subscription (wave 159 round QZ, lane FQ7).
  const STATUS_TONE: Record<string, string> = {
    active: "bg-green-100 text-green-800",
    trialing: "bg-blue-100 text-blue-800",
    past_due: "bg-red-100 text-red-800",
    paused: "bg-amber-100 text-amber-900",
    cancelled: "bg-gray-100 text-gray-800",
    canceled: "bg-gray-100 text-gray-800",
  }
  const getStatusBadge = (status: string | null) => {
    const tone = status ? STATUS_TONE[status] : undefined
    return tone
      ? <Badge className={tone}>{subscriptionStatusWords(status)}</Badge>
      : <Badge variant="outline">{subscriptionStatusWords(null)} on record</Badge>
  }

  // The one way to choose or change a plan. Disabled, with the reason beside it, where online checkout cannot run.
  // WAVE 159 round QZ (lane FQ7): where online checkout cannot run, a DISABLED button was the screen's main action — a door
  // that does nothing. The action is now the one that works: "Contact us to change your plan", to the support desk.
  const choosePlanButton = (label: string) => ONLINE_PAYMENT_READY ? (
    <Button onClick={() => setUpgradeModalOpen(true)} className="min-h-touch">
      {label}
    </Button>
  ) : (
    // Full width on a phone, and the label may wrap: at 360 px it ran past the card's right padding (lane SD).
    <Button asChild className="min-h-touch h-auto w-full whitespace-normal py-2 text-center sm:w-auto">
      <Link href="/support">Contact us to {label === "Choose a plan" ? "choose" : "change"} your plan</Link>
    </Button>
  )
  const paymentNote = !ONLINE_PAYMENT_READY && (
    <p className="text-xs text-muted-foreground" role="note">Online payment isn&apos;t switched on for your account yet, so a plan change goes through our support team.</p>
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
              {/* Below 640px the price sits under the plan name, left-aligned (wave 159 round QZ, lane TD): right-aligned in the wrap
                  it broke into a ragged two-line block at 360/390. */}
              <div className="flex flex-col gap-3 rounded-lg bg-muted p-4 sm:flex-row sm:items-start sm:justify-between">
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
                  {usageLink && (
                    <Link href="/dashboard/settings/usage" className="mt-1 inline-block text-sm underline underline-offset-2" data-testid="plan-usage-link">
                      See every metric
                    </Link>
                  )}
                </div>
                <div className="sm:text-right">
                  {/* Plain words, not a second door (wave 159 round QZ, lane TD): "Contact us to change your plan" below is the one
                      action; a "contact support" link here was a competing one. */}
                  {priceMissing ? (
                    <p className="text-sm font-medium">{NO_PRICE_ON_RECORD} — contact support</p>
                  ) : (
                    <p className="text-xl font-semibold">{shownPrice}</p>
                  )}
                  {annualSavings > 0 && isAnnual && (
                    <p className="text-xs text-green-700">Save {annualSavings}% annually</p>
                  )}
                </div>
              </div>

              {annualCents != null && annualCents > 0 && (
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
                {portalCanOpen(ONLINE_PAYMENT_READY, subscription) ? manageBilling : null}
              </div>
              {paymentNote}
              {/* Cancel is the quiet way out, not a second main action beside Change plan (wave 159 round QZ, lane FQ7): a text
                  link under the card, still ≥44px to touch, still only over a subscription that exists and is not ending. */}
              {canCancel && (
                <Button variant="link" onClick={startCancelFlow} className="min-h-touch h-auto px-0 text-muted-foreground">
                  Cancel subscription
                </Button>
              )}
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
                  Accept the offer below and keep your AI team working — or decline it and cancel now.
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
                {/* Clearance memo string B-04 (02 §5): the button that FINISHES canceling stays beside the offer — one click
                    declines the offer and cancels, with no further screen. */}
                <Button variant="outline" className="border-red-300 text-red-700 hover:bg-red-50" disabled={busy} onClick={handleCancelSubscription}>
                  {busy ? "Cancelling…" : "Decline the offer and cancel subscription"}
                </Button>
                <p className="text-xs text-muted-foreground">
                  Canceling stops the next renewal. You keep access until {renewalDate}, and nothing is deleted.
                </p>
              </div>
            </>
          )}

          {cancelStep === "confirm" && (
            <>
              <DialogHeader>
                <DialogTitle>Cancel Subscription?</DialogTitle>
                <DialogDescription asChild>
                  <div className="space-y-2">
                    <p>Canceling stops the next renewal. Nothing more is charged for this subscription.</p>
                    <ul className="list-disc list-inside space-y-1 text-sm">
                      <li>Your account keeps full access until the end of the period you paid for.</li>
                      <li>After that, the Service stops for your account.</li>
                      <li>Nothing is deleted: your records are kept, and you can ask for an export at any time.</li>
                      <li>We confirm the cancellation by email.</li>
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
        changesLiveSubscription={isStripeBillingLive(subscription)}
      />
    </>
  )
}
