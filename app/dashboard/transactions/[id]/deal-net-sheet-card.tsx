"use client"

// WAVE 157 (lane 157R.1, owner ruling D02): the seller net sheet ON THE DEAL, so the TC assigned to this deal can prepare it
// (the agent, the team lead and oversight can too). The deal id comes from this session-gated page; WHO may price it is decided
// by the action (calculateSellerNet → computeInternalSellerNet: an assigned TC is re-checked against the deal's assignment).
// The listing commission is the brokerage's term on file; when none is on file, the figure entered here is used and LABELLED a
// scenario input — never a default.

import { useState, useTransition } from "react"
import { calculateSellerNet } from "@/app/actions/calculators"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

type Result = Awaited<ReturnType<typeof calculateSellerNet>>
const fmt = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`

export function DealNetSheetCard(props: { transactionId: string; brokerageId: string; purchasePrice: number | null; propertyState: string | null }) {
  const [price, setPrice] = useState(props.purchasePrice ? String(props.purchasePrice) : "")
  const [payoff, setPayoff] = useState("")
  const [titleEscrow, setTitleEscrow] = useState("")
  const [transferTax, setTransferTax] = useState("")
  const [scenarioPct, setScenarioPct] = useState("")
  const [result, setResult] = useState<Result | null>(null)
  const [pending, start] = useTransition()

  const run = () => start(async () => {
    const r = await calculateSellerNet({
      homeValue: Number(price), mortgageBalance: payoff === "" ? 0 : Number(payoff), location: "", state: props.propertyState ?? "",
      brokerageId: props.brokerageId, transactionId: props.transactionId,
      titleEscrowFees: titleEscrow === "" ? undefined : Number(titleEscrow),
      transferTaxAmount: transferTax === "" ? undefined : Number(transferTax),
      listingCommissionPct: scenarioPct === "" ? undefined : Number(scenarioPct),
    })
    setResult(r)
  })

  return (
    <Card data-testid="deal-net-sheet">
      <CardHeader><CardTitle className="text-base">Seller net sheet</CardTitle></CardHeader>
      <CardContent className="space-y-3 text-sm">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="space-y-1"><Label>Sale price ($)</Label><Input type="number" value={price} onChange={(e) => setPrice(e.target.value)} /></div>
          <div className="space-y-1"><Label>Mortgage payoff ($)</Label><Input type="number" value={payoff} onChange={(e) => setPayoff(e.target.value)} /></div>
          <div className="space-y-1"><Label>Title, escrow and settlement ($ — from the quote)</Label><Input type="number" value={titleEscrow} onChange={(e) => setTitleEscrow(e.target.value)} /></div>
          <div className="space-y-1"><Label>Transfer tax ($ — blank uses a cited statute where one exists)</Label><Input type="number" value={transferTax} onChange={(e) => setTransferTax(e.target.value)} /></div>
          <div className="space-y-1"><Label>Listing commission — scenario % (used only if no commission term is on file)</Label><Input type="number" value={scenarioPct} placeholder="the term on file" onChange={(e) => setScenarioPct(e.target.value)} /></div>
        </div>
        <Button type="button" onClick={run} disabled={pending || !price}>{pending ? "Calculating…" : "Prepare net sheet"}</Button>
        {result && !result.success && <p className="text-amber-800">{result.error}</p>}
        {result && result.success && (
          <div className="space-y-1">
            {Object.entries(result.cost_breakdown).map(([k, v]) => <p key={k} className="flex justify-between"><span>{k}</span><span>{fmt(Number(v))}</span></p>)}
            <p className="flex justify-between font-semibold"><span>Estimated net to seller</span><span>{fmt(result.net_proceeds)}</span></p>
            {result.assumptions.map((a) => <p key={a.key} className="text-xs text-muted-foreground">{a.label}: {a.display} ({a.basis.replace(/_/g, " ")})</p>)}
            {result.notes.map((n) => <p key={n} className="text-xs">{n}</p>)}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
