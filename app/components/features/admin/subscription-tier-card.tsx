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
}

const STATUS_WORDS: Record<SubscriptionCardStatus, string> = {
  active: "Active", trialing: "On trial", past_due: "Payment past due", cancelled: "Cancelled", paused: "Paused", none: "No subscription",
}

export function SubscriptionTierCard({
  brokerageId,
  tierName,
  status,
  onUpdate,
  platformControls = false,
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
          <CardTitle>Subscription plan</CardTitle>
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
          {!platformControls && status !== "none" && (
            <Button asChild variant="outline" size="sm" className="min-h-touch">
              <Link href="/settings/billing">Manage subscription</Link>
            </Button>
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
