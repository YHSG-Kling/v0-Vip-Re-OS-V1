"use client"

// "Recalculate score" for ONE past client (wave 157, lane 157O.3 — owner D26: the engagement-score scheduler is a real product
// door). It calls app/actions/lifetime-customer-touchpoints.ts calculateEngagementScore — the session-gated door (the contact
// proven in the session tenant, one receipt per press) over the ONE scorer the nightly scheduler also runs
// (lib/sphere/client-engagement-score.ts). The refusal is shown in plain words and the button stays for a retry.
import { useState, useTransition } from "react"
import { RefreshCw, Loader2 } from "lucide-react"
import { calculateEngagementScore } from "@/app/actions/lifetime-customer-touchpoints"

export function RecalculateEngagementButton({ contactId, onScored }: { contactId: string; onScored: (score: { engagementScore: number; referralPotentialScore: number }) => void }) {
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)

  return (
    <span className="inline-flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        aria-label="Recalculate engagement score"
        title="Recalculate engagement score"
        disabled={pending}
        className="text-muted-foreground hover:text-foreground disabled:opacity-50"
        onClick={() => {
          setError(null)
          startTransition(async () => {
            const r = await calculateEngagementScore(contactId)
            if (!r.success) { setError(r.error); return }
            onScored({ engagementScore: r.engagementScore, referralPotentialScore: r.referralPotentialScore })
          })
        }}
      >
        {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
      </button>
      {error ? <span className="text-[10px] text-destructive">{error}</span> : null}
    </span>
  )
}
