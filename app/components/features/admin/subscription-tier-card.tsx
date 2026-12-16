// app/components/features/admin/subscription-tier-card.tsx
// Subscription tier display card with override controls

"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { Card, CardContent, CardHeader, CardTitle } from "@/app/components/ui/card"
import { Button } from "@/app/components/ui/button"
import { Badge } from "@/app/components/ui/badge"
import { AlertCircle } from "lucide-react"
import { SUBSCRIPTION_STATUS_WORDS, planPriceWords, NO_PRICE_ON_RECORD, isCustomPricedTier } from "@/lib/billing/plan-catalog"
import { revenueSeatWords } from "@/lib/kernel/tier-role-matrix"

/**
 * STATUS IS THE STORED VOCABULARY, NOT A THIRD SPELLING (§6).
 *
 * This union used to be `"active" | "trial" | "cancelled"`. `subscriptions.status`
 * is CHECK-constrained to active | past_due | cancelled | trialing | paused — so
 * "trial" was a spelling no row can hold, and past_due / paused had nowhere to
 * land at all. `"none"` is added for the real and currently universal case: a
 * brokerage with NO subscription row (live: `subscriptions` holds zero rows).
 */
export type SubscriptionCardStatus =
  | "active" | "trialing" | "past_due" | "cancelled" | "paused" | "none"

interface SubscriptionTierCardProps {
  brokerageId: string
  tierName: string
  status: SubscriptionCardStatus
  /** optional by design: a caller-supplied override. When omitted, the card runs its OWN
   *  refresh via router.refresh() below — needed because this card's one caller
   *  (app/dashboard/admin/billing/page.tsx) is a server component, and a server component
   *  cannot pass a function prop across the RSC boundary to a client component. */
  onUpdate?: () => void
  /** WAVE 159 round QZ (lane FJ): may this viewer change the status here? The status door behind the buttons
   *  (/api/admin/billing/subscriptions/[brokerageId]) is superadmin-only, so a tenant admin was shown a solid red
   *  "Cancel Subscription" — the most prominent control on their page — that could only fail. Off for them: they manage
   *  their own subscription on /settings/billing (cancel there runs the save-offer flow first). */
  platformControls?: boolean
  /** WAVE 159 round QZ (lane FQ7): the plan's facts as the ONE billing reader reports them (app/actions/billing.ts
   *  getBillingAdminAction) — renewal, revenue seats and the price on record. The card was "Subscription plan · Multi-Location
   *  · Active", the 4th card on the page, with no price and no renewal date. Omitted (a platform viewer inspecting another
   *  tenant) = the lines are not shown, never guessed. */
  facts?: {
    tierKey: string | null
    renewsOn: string | null
    cancelAt: string | null
    seatsInUse: number | null
    seatLimit: number | null
    monthlyPriceCents: number | null
  } | null
}

// TOMBSTONE (wave 159 round QZ, lane FQ7): this card carried its own STATUS_WORDS map — the same six words as
// SUBSCRIPTION_STATUS_WORDS in lib/billing/plan-catalog.ts, which every billing surface now reads (CLAUDE.md §6). The survivor is
// that map; this card reads it.
const STATUS_WORDS: Readonly<Record<SubscriptionCardStatus, string>> = SUBSCRIPTION_STATUS_WORDS

const longDate = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })

export function SubscriptionTierCard({
  brokerageId,
  tierName,
  status,
  onUpdate,
  platformControls = false,
  facts = null,
}: SubscriptionTierCardProps) {
  const router = useRouter()
  const [isUpdating, setIsUpdating] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleStatusChange = async (newStatus: "active" | "cancelled") => {
    setIsUpdating(true)
    setError(null)

    try {
      const response = await fetch(
        `/api/admin/billing/subscriptions/${brokerageId}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            newStatus,
            cancellationReason: newStatus === "cancelled" ? "admin_action" : undefined,
          }),
        }
      )

      if (!response.ok) {
        const data = await response.json()
        throw new Error(data.error || "Failed to update subscription")
      }

      if (onUpdate) onUpdate()
      else router.refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error")
    } finally {
      setIsUpdating(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle>{platformControls ? "Subscription plan" : "Your plan"}</CardTitle>
          <Badge
            variant={
              status === "active"
                ? "default"
                : status === "trialing" || status === "none"
                  ? "secondary"
                  : "destructive"
            }
          >
            {STATUS_WORDS[status]}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-lg font-semibold">{tierName}</p>
        {facts && (() => {
          const price = planPriceWords(facts.monthlyPriceCents, { customPriced: isCustomPricedTier(facts.tierKey) })
          return (
            <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-muted-foreground">{facts.cancelAt ? "Ends" : status === "trialing" ? "Trial ends" : "Renews"}</dt>
                <dd className="font-medium">{facts.cancelAt ? longDate(facts.cancelAt) : facts.renewsOn ? longDate(facts.renewsOn) : "No renewal date on record"}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Revenue seats</dt>
                <dd className="font-medium">{revenueSeatWords(Boolean(facts.tierKey), facts.seatLimit, facts.seatsInUse)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Price</dt>
                <dd className="font-medium">
                  {price === NO_PRICE_ON_RECORD
                    ? <>{NO_PRICE_ON_RECORD} — <Link href="/support" className="underline underline-offset-2">contact support</Link></>
                    : price}
                </dd>
              </div>
            </dl>
          )
        })()}
        {status === "none" && (
          <p className="text-sm text-muted-foreground">
            No subscription is on record for this brokerage yet, so nothing is being billed. The plan shown is the one set on
            the account.
          </p>
        )}

        {error && (
          <div className="flex items-center gap-2 p-3 bg-red-50 text-red-700 rounded">
            <AlertCircle className="w-4 h-4" />
            <span className="text-sm">{error}</span>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          {/* ONE billing button on the page: "Manage billing" in the header (the payment portal). This was a second, near-synonymous
              "Manage subscription" button (wave 159 round QZ, lane FQ7 — the reviewer could not tell them apart). It is now a plain
              link saying where it goes: the plan, its invoices and changing it live on the Billing settings page. */}
          {!platformControls && status !== "none" && (
            <Link href="/settings/billing" className="inline-flex min-h-touch items-center text-sm font-medium text-primary underline underline-offset-2">
              Plan details, invoices and plan changes
            </Link>
          )}
          {platformControls && status === "active" && (
            <Button
              variant="outline"
              onClick={() => handleStatusChange("cancelled")}
              disabled={isUpdating}
              size="sm"
              className="min-h-touch"
            >
              {isUpdating ? "Cancelling…" : "Cancel subscription"}
            </Button>
          )}
          {platformControls && status === "cancelled" && (
            <Button
              onClick={() => handleStatusChange("active")}
              disabled={isUpdating}
              size="sm"
            >
              {isUpdating ? "Reactivating..." : "Reactivate"}
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
