"use client"

// The cancel door for the owner of record who does not hold a finance seat (wave 160 LP2). Same server action as the plan card
// (app/actions/billing.ts cancelSubscription), which re-checks the reach; nothing here decides who may cancel.
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { cancelSubscription } from "@/app/actions/billing"

export function OwnerCancelCard({ subscription, readFailed }: { subscription: { id: string; cancel_at: string | null; current_period_end: string | null } | null; readFailed: boolean }) {
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  const ends = subscription?.current_period_end ? new Date(subscription.current_period_end).toLocaleDateString() : "the end of the paid period"
  const cancel = async () => {
    if (!subscription || !window.confirm(`Cancel the subscription? It stays active until ${ends} and does not renew.`)) return
    setBusy(true)
    try {
      await cancelSubscription(subscription.id)
      setDone(`Cancellation scheduled. The subscription remains active until ${ends}.`)
    } catch (e) {
      setDone(e instanceof Error ? e.message : "Cancellation failed. Please try again.")
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="mx-auto max-w-xl space-y-3 p-6">
      <h1 className="text-2xl font-bold">Subscription</h1>
      {readFailed ? <p className="text-sm">Your subscription could not be read just now.</p>
        : !subscription ? <p className="text-sm">There is no online subscription to cancel.</p>
        : subscription.cancel_at ? <p className="text-sm">Cancellation is scheduled. The subscription remains active until {ends}.</p>
        : done ? <p className="text-sm">{done}</p>
        : <><p className="text-sm">Your subscription renews automatically on {ends}.</p>
            <Button variant="outline" disabled={busy} onClick={cancel}>Cancel subscription</Button></>}
    </div>
  )
}
