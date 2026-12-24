"use client"

/**
 * WAVE 157 (lane 157R.1, owner ruling D10 round 2): the buyer — a PARTY to their buyer agreement — can ask to cancel it from the
 * portal. This records a REQUEST (who, when, their reason) and notifies their agent and the brokerage; the agreement itself ends
 * only through the agreement's own terms and the agent / brokerage's cancellation. The buyer always sees that a request is pending.
 */

import { useEffect, useState, useTransition } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/app/components/ui/card"
import { Button } from "@/app/components/ui/button"
import { requestBuyerAgreementCancellationAction, getMyBuyerAgreementCancellationRequestAction } from "@/app/actions/buyer-broker-agreements"

export function BuyerAgreementCancelRequestCard({ contactId, agreementId, agentName }: { contactId: string; agreementId: string; agentName: string | null }) {
  const [pendingSince, setPendingSince] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState("")
  const [message, setMessage] = useState<string | null>(null)
  const [busy, start] = useTransition()

  useEffect(() => {
    getMyBuyerAgreementCancellationRequestAction({ contactId, agreementId }).then((r) => {
      if (r.ok && r.request) setPendingSince(r.request.requestedAt)
    })
  }, [contactId, agreementId])

  if (pendingSince) {
    return (
      <Card className="border-amber-200 bg-amber-50" data-testid="bba-cancel-request-pending">
        <CardContent className="p-4 text-sm">
          You asked to cancel your buyer agreement on {new Date(pendingSince).toLocaleDateString()}. {agentName ?? "Your agent"} and the
          brokerage have been notified; the agreement stays in effect until they complete the cancellation under its terms.
        </CardContent>
      </Card>
    )
  }

  return (
    <Card data-testid="bba-cancel-request">
      <CardHeader><CardTitle className="text-base">Your buyer agreement</CardTitle></CardHeader>
      <CardContent className="space-y-3 text-sm">
        {!open ? (
          <Button type="button" variant="outline" onClick={() => setOpen(true)}>Ask to cancel this agreement</Button>
        ) : (
          <>
            <p>Tell {agentName ?? "your agent"} why. Your request is sent to them and the brokerage; the agreement ends under its own terms, not by this button alone.</p>
            <textarea className="w-full rounded-md border p-2" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
            <Button
              type="button"
              disabled={busy || reason.trim().length < 5}
              onClick={() => start(async () => {
                const r = await requestBuyerAgreementCancellationAction({ contactId, agreementId, reason })
                if (r.ok) setPendingSince(new Date().toISOString())
                else setMessage(r.error)
              })}
            >
              Send my request
            </Button>
          </>
        )}
        {message && <p className="text-amber-800">{message}</p>}
      </CardContent>
    </Card>
  )
}
