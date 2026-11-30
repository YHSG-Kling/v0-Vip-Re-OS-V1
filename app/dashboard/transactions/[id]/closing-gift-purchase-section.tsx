"use client"

/**
 * app/dashboard/transactions/[id]/closing-gift-purchase-section.tsx — THE DOOR ON THE CLOSING-GIFT TASK (wave 157, 157N r2).
 * ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
 * No gift provider is connected, so an allowed closing gift becomes WORK: the deal's one closing-gift task names the client,
 * the account's vendor, the approved amount and the due date. This is where the person who bought it records the purchase —
 * vendor, actual cost, date, receipt — as an attestation of a purchase made OUTSIDE the platform. The server decides
 * (app/actions/closing-gift-policy.ts recordClosingGiftPurchaseAction → the deal desk → recordAttestedGiftPurchase): booked
 * once against the caps, or sent to the gift approver. Renders nothing unless this deal has a gift awaiting a purchase.
 */

import { useEffect, useState, useTransition } from "react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Gift } from "lucide-react"
import { toast } from "sonner"
import { getClosingGiftPurchaseStateAction, recordClosingGiftPurchaseAction } from "@/app/actions/closing-gift-policy"

type GiftState = { id: string; status: string | null; amountUsd: number | null; vendorName: string | null; actualCostUsd: number | null } | null

export function ClosingGiftPurchaseSection({ transactionId }: { transactionId: string }) {
  const [gift, setGift] = useState<GiftState>(null)
  const [isPending, startTransition] = useTransition()
  const [vendor, setVendor] = useState("")
  const [cost, setCost] = useState("")
  const [date, setDate] = useState("")
  const [receipt, setReceipt] = useState("")

  function load() {
    getClosingGiftPurchaseStateAction({ transactionId }).then((r) => {
      if (!r.ok) return
      setGift(r.gift)
      if (r.gift?.vendorName) setVendor((v) => v || (r.gift?.vendorName ?? ""))
    })
  }
  useEffect(load, [transactionId])

  if (!gift || !["awaiting_purchase", "purchase_awaiting_approval", "purchased_attested"].includes(String(gift.status))) return null

  function record() {
    startTransition(async () => {
      const res = await recordClosingGiftPurchaseAction({ transactionId, vendorName: vendor, actualCostUsd: Number(cost), purchasedOn: date, receiptRef: receipt })
      if (!res.ok) { toast.error(res.error); return }
      toast.success(res.detail)
      load()
    })
  }

  return (
    <Card id="closing-gift">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base"><Gift className="h-4 w-4" />Closing gift</CardTitle>
        <CardDescription>
          {gift.status === "purchased_attested"
            ? `Bought from ${gift.vendorName ?? "the vendor"} for $${Number(gift.actualCostUsd ?? 0).toFixed(2)} — recorded and booked.`
            : gift.status === "purchase_awaiting_approval"
              ? `Recorded at $${Number(gift.actualCostUsd ?? 0).toFixed(2)} — waiting for the account's gift approver (over the caps).`
              : `Buy it from ${gift.vendorName ?? "the account's vendor"} for up to $${Number(gift.amountUsd ?? 0).toFixed(2)}, then record the purchase here.`}
        </CardDescription>
      </CardHeader>
      {gift.status === "awaiting_purchase" && (
        <CardContent className="grid gap-3 md:grid-cols-2 text-sm">
          <div><Label>Vendor you bought from</Label><Input value={vendor} onChange={(e) => setVendor(e.target.value)} /></div>
          <div><Label>Actual cost ($)</Label><Input type="number" min="0" step="0.01" value={cost} onChange={(e) => setCost(e.target.value)} /></div>
          <div><Label>Purchase date</Label><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
          <div><Label>Receipt / order confirmation</Label><Input value={receipt} onChange={(e) => setReceipt(e.target.value)} placeholder="order number or receipt link" /></div>
          <div className="md:col-span-2"><Button onClick={record} disabled={isPending}>I bought it — record the purchase</Button></div>
        </CardContent>
      )}
    </Card>
  )
}
