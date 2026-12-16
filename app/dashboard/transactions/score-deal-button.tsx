"use client"

/**
 * "Score now" beside a deal the health scan has not reached yet (wave 159 round QZ, lane FL — the reviewer's "Not scored
 * yet with no way to score it"). It is the SAME door the deal page's Rescan button uses —
 * app/actions/deal-health-actions.ts rescanDealHealthAction, which takes the caller from the session, requires that they
 * can work the deal, reads the deal pinned to their tenant and runs lib/deal-health/health-scorer.ts calculateDealHealth —
 * so no second scorer and no second gate. A refusal is said in words under the button, never swallowed.
 */

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { rescanDealHealthAction } from "@/app/actions/deal-health-actions"

export function ScoreDealButton({ transactionId }: { transactionId: string }) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [refusal, setRefusal] = useState<string | null>(null)

  function score() {
    setRefusal(null)
    startTransition(async () => {
      try {
        const r = await rescanDealHealthAction({ transactionId })
        if (!r.success) {
          setRefusal(r.error ?? "This deal couldn't be scored just now.")
          return
        }
        router.refresh()
      } catch {
        setRefusal("This deal couldn't be scored just now.")
      }
    })
  }

  return (
    <div className="flex flex-col items-start gap-1" data-score-deal>
      <span className="text-xs text-muted-foreground">Not scored yet</span>
      <Button type="button" size="sm" variant="outline" className="min-h-touch px-3 text-xs" onClick={score} disabled={isPending}>
        {isPending ? <Loader2 className="h-3 w-3 mr-1 animate-spin" /> : null}
        {isPending ? "Scoring…" : "Score now"}
      </Button>
      {refusal && (
        <span role="status" className="text-xs text-muted-foreground">
          {refusal}
        </span>
      )}
    </div>
  )
}
