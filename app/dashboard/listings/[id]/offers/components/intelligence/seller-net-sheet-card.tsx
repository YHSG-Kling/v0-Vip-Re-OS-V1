"use client"

import { useState, useTransition } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Calculator, Loader2, AlertCircle } from "lucide-react"
import { generateSellerNetSheet } from "@/app/actions/ai-listing-presentation"
import type { SellerNetOptions } from "@/lib/offers/net-sheet-calc"

// WAVE 158 (lane 158F): this card prints the ONE calculator's typed result (lib/offers/net-sheet-calc.ts buildSellerNetOptions).
// TOMBSTONE: it used to render a model-written sheet, default the state to "FL", send the listing's CITY as its county, pre-fill the
// commission from the page and suggest "6" — every one an invented input. Now: the state is the listing's or nothing; the commission is
// the executed agreement (read by the action) or an example the person types; a missing input prints "not provided", never $0.

interface SellerNetSheetCardProps {
  offer: {
    id: string
    offer_price: number
    offer_number: string | null
  }
  listing: {
    id: string
    state: string | null
    agent_id: string | null
  }
  agentId: string
  /** A payoff figure already on file for this listing (dollars) — prefilled, editable. */
  mortgagePayoff?: number
  /** Ignored since wave 158: a commission is never prefilled — the action reads the executed agreement itself. */
  commissionRate?: number
  county?: string
}

export function SellerNetSheetCard({
  offer,
  listing,
  agentId,
  mortgagePayoff: initialMortgage,
  county: initialCounty = "",
}: SellerNetSheetCardProps) {
  const [isPending, startTransition] = useTransition()
  const [result, setResult] = useState<SellerNetOptions | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [showForm, setShowForm] = useState(false)

  const [mortgagePayoff, setMortgagePayoff] = useState(initialMortgage != null && initialMortgage > 0 ? String(initialMortgage) : "")
  const [commissionRate, setCommissionRate] = useState("")
  const [county, setCounty] = useState(initialCounty)

  const state = listing.state ?? null
  const canGenerate = offer.offer_price > 0

  function handleGenerate() {
    startTransition(async () => {
      const payoff = mortgagePayoff.trim() === "" ? null : parseFloat(mortgagePayoff)
      const pct = commissionRate.trim() === "" ? null : parseFloat(commissionRate)
      const res = await generateSellerNetSheet({
        agentId,
        listingId: listing.id,
        salePrice: offer.offer_price,
        mortgagePayoff: payoff != null && Number.isFinite(payoff) ? payoff : null,
        commissionRate: pct != null && Number.isFinite(pct) ? pct : null,
        state,
        county: county.trim() || null,
      })
      if (res.success && "netSheet" in res && res.netSheet) {
        setResult(res.netSheet as SellerNetOptions)
        setError(null)
        setShowForm(false)
      } else {
        setError(("error" in res && res.error) || "The net sheet could not be prepared.")
      }
    })
  }

  if (!canGenerate) {
    return (
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-semibold flex items-center gap-2">
            <Calculator className="h-4 w-4 text-indigo-600" />
            Seller Net Sheet
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="p-3 bg-amber-50 rounded-lg flex items-start gap-2">
            <AlertCircle className="h-4 w-4 text-amber-600 mt-0.5 shrink-0" />
            <p className="text-xs text-amber-700">This offer has no price yet, so there is nothing to calculate.</p>
          </div>
        </CardContent>
      </Card>
    )
  }

  const option = result?.options[0] ?? null

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between">
          <CardTitle className="text-sm font-semibold flex items-center gap-2">
            <Calculator className="h-4 w-4 text-indigo-600" />
            Seller Net Sheet
          </CardTitle>
          {option && (
            <Badge variant="outline" className="text-xs">
              {option.partial ? "Partial — inputs missing" : "All lines provided"}
            </Badge>
          )}
        </div>
      </CardHeader>
      <CardContent>
        {!result && !showForm && (
          <div className="space-y-3">
            <p className="text-xs text-muted-foreground">
              Estimate what the seller keeps from this ${offer.offer_price.toLocaleString()} offer. Lines you have not provided stay marked
              &ldquo;not provided&rdquo; — they are never counted as $0.
            </p>
            <Button size="sm" onClick={() => setShowForm(true)} className="w-full">
              <Calculator className="h-3.5 w-3.5 mr-1.5" />
              Calculate Net Proceeds
            </Button>
          </div>
        )}

        {showForm && !result && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs">Mortgage payoff ($, from the payoff statement)</Label>
                <Input type="number" placeholder="leave blank if not known" value={mortgagePayoff} onChange={(e) => setMortgagePayoff(e.target.value)} className="h-8 text-sm" />
              </div>
              <div>
                <Label className="text-xs">Example commission (%) — optional</Label>
                <Input type="number" placeholder="only if you want an example" value={commissionRate} onChange={(e) => setCommissionRate(e.target.value)} className="h-8 text-sm" />
              </div>
            </div>
            <p className="text-[11px] text-muted-foreground">
              A signed listing agreement on this listing sets the commission. A figure you type here is shown only as your example, never as the agreed rate.
            </p>
            <div>
              <Label className="text-xs">County (optional)</Label>
              <Input placeholder="the property's county" value={county} onChange={(e) => setCounty(e.target.value)} className="h-8 text-sm" />
            </div>
            {error && <p className="text-xs text-red-700">{error}</p>}
            <div className="flex gap-2">
              <Button size="sm" onClick={handleGenerate} disabled={isPending} className="flex-1">
                {isPending ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <Calculator className="h-3.5 w-3.5 mr-1.5" />}
                Prepare Net Sheet
              </Button>
              <Button size="sm" variant="outline" onClick={() => setShowForm(false)}>
                Cancel
              </Button>
            </div>
          </div>
        )}

        {result && option && (
          <div className="space-y-4">
            <div className="p-4 bg-muted/40 rounded-lg">
              <p className="text-xs text-muted-foreground">{option.proceedsLabel}</p>
              <p className="text-2xl font-bold">${option.proceedsBeforeMissing.toLocaleString()}</p>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex justify-between py-1 border-b">
                <span className="text-muted-foreground">Offer price</span>
                <span className="font-medium">${option.price.toLocaleString()}</span>
              </div>
              {option.lines.map((l) => (
                <div key={l.key} className="flex justify-between gap-3 py-1 border-b">
                  <span className="text-muted-foreground" title={l.figure.status === "provided" ? l.figure.label : l.figure.ask}>
                    {l.figure.status === "provided" ? l.figure.label : l.label}
                  </span>
                  <span className={l.figure.status === "provided" ? "font-medium text-red-600 shrink-0" : "text-muted-foreground shrink-0"}>
                    {l.figure.status === "provided" ? `-$${l.figure.amount.toLocaleString()}` : "not provided"}
                  </span>
                </div>
              ))}
            </div>

            {result.refusals.length > 0 && (
              <ul className="text-xs text-amber-700 list-disc pl-4 space-y-1">
                {result.refusals.map((r) => <li key={r}>{r}</li>)}
              </ul>
            )}
            <div className="p-3 bg-muted/40 rounded-lg space-y-1">
              <p className="text-xs font-medium">Still needed</p>
              <ul className="text-xs text-muted-foreground list-disc pl-4 space-y-1">
                {result.requiredInputs.map((r) => <li key={r}>{r}</li>)}
              </ul>
              <p className="text-[11px] text-muted-foreground">{result.disclaimer}</p>
            </div>

            <Button size="sm" variant="outline" onClick={() => { setResult(null); setShowForm(true) }} className="w-full text-xs">
              Recalculate with Different Values
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
