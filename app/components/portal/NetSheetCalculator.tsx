"use client"

// app/components/portal/NetSheetCalculator.tsx — the seller's net proceeds in the portal.
// WAVE 156 (lane 156H, round 4): TOMBSTONE — this component's own arithmetic stood here with a 6% commission default (a slider pinned
// to 4–7%), a flat 2% closing-cost fallback, and prorations added straight into the net.
// WAVE 158 (158F follow-up) — ONE PRODUCER. TOMBSTONE: runCalculator("seller_net_sheet") fed with the regional band's MIDPOINT as
// the closing cost, a mortgage payoff the page hardcoded to 0, and unlabelled "5% below / over ask" multipliers. SURVIVOR:
// lib/offers/net-sheet-calc.ts:892 buildSellerNetOptions and its vocabulary — the commission is the figure the seller types (labelled
// an example, not an agreed rate), the closing cost is the seller's quote (the band is a cited REFERENCE range, never added), a
// blank payoff is NOT PROVIDED and the total says BEFORE it (sellerProceedsLabel), and the quick prices are labelled
// illustrations of the list price (sellerNetPricePoints).

import { useState, useMemo } from "react"
import { useParams } from "next/navigation"
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Slider } from "@/components/ui/slider"
import { Button } from "@/components/ui/button"
import { Separator } from "@/components/ui/separator"
import { Download, Loader2 } from "lucide-react"
import { deriveNetSheetClosingCostSection } from "@/lib/offers/seller-closing-costs"
import { REGIONAL_CONVENTION_CITATION } from "@/lib/offers/regional-closing-costs"
import {
  buildSellerNetOptions, resolveSellerCommissionTerm, sellerNetPricePoints, settlementFigureText,
  REGIONAL_BAND_REFERENCE_NOTE, SETTLEMENT_NOT_PROVIDED, type SellerNetOption, type SettlementKnownInput, type SellerNetLineKey,
  estimatePanelRows, type SellerNetEstimateFacts, payoffFigureFromInput, recordedBalanceLabel,
} from "@/lib/offers/net-sheet-calc"
// WAVE 159 (lane 159C): the county / city is CHOSEN from the rule table's own list (never guessed from a ZIP).
import { ESTIMATE_PLACES } from "@/lib/calculators/rate-sources"
import { generateNetSheetPdf } from "@/app/actions/kernel-bridges"

interface NetSheetProps {
  offerPrice: number
  listPrice: number
  /** WAVE 159 (lane 159C): a RECORDED / estimated mortgage balance when one is on file. It is shown LABELLED beside the payoff
   *  (recordedBalanceLabel) and is never prefilled into, or priced as, the payoff — only the lender's payoff statement is a payoff. */
  currentMortgageBalance?: number | null
  propertyAddress: string
  /** The property's state ("TX" / "Texas") — selects a cited transfer-tax statute and the regional reference range. */
  state?: string | null
}

const SLIDER_RANGE_PCT = 15
const atPct = (base: number, pct: number) => Math.round((base * (100 + pct)) / 100)

export function NetSheetCalculator({ offerPrice, listPrice, currentMortgageBalance = null, propertyAddress, state = null }: NetSheetProps) {
  const [price, setPrice] = useState(offerPrice)
  const [commissionPct, setCommissionPct] = useState("")
  const [closingCosts, setClosingCosts] = useState("")
  // TOMBSTONE (wave 159, lane 159C): the payoff input was PREFILLED from currentMortgageBalance, so a balance went out as the payoff.
  // SURVIVOR: the input starts blank (payoff statement needed); the balance is shown labelled below it (recordedBalanceLabel) and is
  // handed to the one producer as recordedBalance (lib/offers/net-sheet-calc.ts), which names it and never prices it.
  const [payoff, setPayoff] = useState("")
  const recordedBalance = typeof currentMortgageBalance === "number" && Number.isFinite(currentMortgageBalance) && currentMortgageBalance > 0 ? currentMortgageBalance : null
  const [liens, setLiens] = useState("")
  const [hoaFees, setHoaFees] = useState("")
  const [prorationCredit, setProrationCredit] = useState("")
  const [prorationOwed, setProrationOwed] = useState("")
  // WAVE 159 (lane 159C) — the estimate's facts: county / city, the expected closing dates, the tax bill, the property type.
  const [placeValue, setPlaceValue] = useState("")
  const [closeFrom, setCloseFrom] = useState("")
  const [closeTo, setCloseTo] = useState("")
  const [annualTax, setAnnualTax] = useState("")
  const [propertyType, setPropertyType] = useState("")

  // The regional band: a cited REFERENCE range only — it is never added into the proceeds.
  const closingCostSection = useMemo(() => deriveNetSheetClosingCostSection(price, state), [price, state])

  const numOrNull = (v: string) => { const t = v.trim().replace(/[$,\s]/g, ""); return t === "" || !Number.isFinite(Number(t)) ? null : Number(t) }
  const commission = resolveSellerCommissionTerm({ enteredPct: numOrNull(commissionPct) })
  const known = useMemo(() => {
    const k: Partial<Record<Exclude<SellerNetLineKey, "commission">, SettlementKnownInput>> = {}
    const put = (key: Exclude<SellerNetLineKey, "commission">, v: string, name: string) => { const n = numOrNull(v); if (n != null) k[key] = { amount: n, source: { kind: "user_entered", name } } }
    put("closingCosts", closingCosts, "Title / settlement quote you entered")
    const po = payoffFigureFromInput(payoff)
    if (po != null) k.mortgagePayoff = { amount: po, source: { kind: "user_entered", name: "Mortgage payoff you entered (lender's payoff statement)" } }
    put("otherLiens", liens, "Liens / judgments you entered")
    put("hoa", hoaFees, "HOA dues / transfer fees you entered")
    put("propertyTaxes", prorationOwed, "Prorated tax you owe, as you entered it")
    put("creditsToSeller", prorationCredit, "Proration credit to you, as you entered it")
    return k
  }, [closingCosts, payoff, liens, hoaFees, prorationOwed, prorationCredit])

  /** THE ONE producer, at any price. Nothing blank is defaulted. */
  const optionAt = (p: number, label: string, source: string): SellerNetOption | null =>
    p > 0 ? buildSellerNetOptions({ prices: [{ pricePoint: "target", price: p, source, label }], state, commission, known }).options[0] ?? null : null
  const stateCode = String(state ?? "").trim().toUpperCase()
  const placeOptions = ESTIMATE_PLACES.filter((pl) => pl.state === stateCode)
  const place = placeOptions.find((pl) => pl.value === placeValue) ?? null
  const taxBill = numOrNull(annualTax)
  const estimateFacts: SellerNetEstimateFacts = {
    asOf: new Date().toISOString().slice(0, 10), municipality: place?.municipality ?? null, propertyType: propertyType || null,
    closingWindow: closeFrom && closeTo ? { earliest: closeFrom, latest: closeTo, source: "the closing dates you entered" } : null,
    annualPropertyTax: taxBill != null && taxBill > 0 ? { amount: taxBill, source: "the annual property tax you entered" } : null,
    recordedBalance: recordedBalance != null ? { amount: recordedBalance, source: "the balance on file" } : null,
  }
  const sheet = useMemo(() => buildSellerNetOptions({ prices: price > 0 ? [{ pricePoint: "target", price, source: "the price you chose", label: "Selected price" }] : [], state, county: place?.county ?? null, commission, known, estimate: estimateFacts }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [price, commissionPct, known, state, placeValue, closeFrom, closeTo, annualTax, propertyType])
  const option = sheet.options[0] ?? null
  const panel = option?.estimate ? estimatePanelRows(option.estimate, "seller") : null
  // Quick prices: labelled illustrations of the LIST price (no CMA range reaches this card).
  const quick = sellerNetPricePoints({ typedPrice: listPrice, typedName: "the list price" })

  const formatCurrency = (amount: number) =>
    new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(amount)
  const lineOf = (o: SellerNetOption | null, k: SellerNetLineKey) => o?.lines.find((l) => l.key === k)
  const amountOf = (o: SellerNetOption | null, k: SellerNetLineKey) => { const f = lineOf(o, k)?.figure; return f && f.status === "provided" ? f.amount : null }

  // ── DOWNLOAD NET SHEET PDF ─────────────────────────────────────────────────
  // generateNetSheetPdf (app/actions/kernel-bridges) is the server seam: the spec + producer are server-only modules a client
  // component cannot import. The contact comes from the route (/portal/[contactId]/offers) and is re-authorized server-side.
  const routeParams = useParams<{ contactId: string | string[] }>()
  const contactId = Array.isArray(routeParams?.contactId) ? routeParams.contactId[0] : routeParams?.contactId
  const [pdfPending, setPdfPending] = useState(false)
  const [pdfError, setPdfError] = useState<string | null>(null)
  const [pdfUrl, setPdfUrl] = useState<string | null>(null)

  /** One PDF scenario built from EXACTLY the producer's option — a missing figure travels as null and prints "not provided". */
  const scenarioForPdf = (o: SellerNetOption) => {
    const otherKeys: SellerNetLineKey[] = ["otherLiens", "hoa", "propertyTaxes", "transferTax"]
    const other = otherKeys.reduce((a, k) => a + (amountOf(o, k) ?? 0), 0) - (amountOf(o, "creditsToSeller") ?? 0)
    return {
      label: o.priceLabel,
      salePrice: o.price,
      commission: amountOf(o, "commission"),
      closingCosts: amountOf(o, "closingCosts"),
      mortgagePayoff: amountOf(o, "mortgagePayoff"),
      other: other !== 0 ? other : null,
      netProceeds: o.proceedsBeforeMissing,
      proceedsLabel: o.proceedsLabel,
      notProvided: o.missing,
    }
  }

  const handleDownloadPdf = async () => {
    if (!option) { setPdfError("Choose a sale price above $0 first."); return }
    if (!contactId) {
      setPdfError("No contact id in this page's address — reload from your portal home.")
      return
    }
    setPdfPending(true)
    setPdfError(null)
    setPdfUrl(null)
    try {
      const all = [option, ...quick.map((q) => optionAt(q.price, q.label, q.source))].filter((o): o is SellerNetOption => !!o)
      const result = await generateNetSheetPdf({
        contactId, propertyAddress, scenarios: all.map(scenarioForPdf),
        // WAVE 159 (lane 159C): the estimate's FACTS — the server recomputes and prints it; no figure travels from here.
        estimate: { price, state, place: place?.value ?? null, propertyType: propertyType || null, closingWindow: closeFrom && closeTo ? { earliest: closeFrom, latest: closeTo } : null, annualPropertyTax: taxBill, commissionPct: numOrNull(commissionPct), payoff: payoffFigureFromInput(payoff), recordedBalance, closingCostsQuote: numOrNull(closingCosts) },
      })
      // The action returns { success, error } and never throws — a refusal has to read as a refusal.
      if (!result.success || !result.pdfUrl) {
        setPdfError(result.error ?? "The net sheet PDF could not be generated.")
        return
      }
      setPdfUrl(result.pdfUrl)
      window.open(result.pdfUrl, "_blank", "noopener,noreferrer")
    } catch {
      setPdfError("The net sheet PDF could not be generated. Please try again.")
    } finally {
      setPdfPending(false)
    }
  }

  const figureRow = (k: SellerNetLineKey) => {
    const l = lineOf(option, k)
    if (!l) return null
    return l.figure.status === "provided"
      ? <span className={`${l.credit ? "text-green-700" : "text-red-600"} text-right block text-sm`}>{l.credit ? "+" : "-"}{formatCurrency(l.figure.amount)}</span>
      : <span className="text-muted-foreground text-right block text-sm">{SETTLEMENT_NOT_PROVIDED}</span>
  }

  return (
    <Card className="w-full">
      <CardHeader>
        <CardTitle>Your Net Proceeds Calculator</CardTitle>
        <p className="text-sm text-muted-foreground">Built only from the figures you enter — anything not entered is shown as not provided</p>
      </CardHeader>
      <CardContent className="space-y-6">
        {/* Sale Price */}
        <div className="space-y-2">
          <div className="flex justify-between items-center">
            <Label>Sale Price</Label>
            <span className="text-2xl font-bold text-green-600">{formatCurrency(price)}</span>
          </div>
          <Slider
            value={[price]}
            onValueChange={(value) => setPrice(value[0])}
            min={atPct(listPrice, -SLIDER_RANGE_PCT)}
            max={atPct(listPrice, SLIDER_RANGE_PCT)}
            step={1000}
            className="w-full"
          />
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>{formatCurrency(atPct(listPrice, -SLIDER_RANGE_PCT))}</span>
            <span>List: {formatCurrency(listPrice)}</span>
            <span>{formatCurrency(atPct(listPrice, SLIDER_RANGE_PCT))}</span>
          </div>
        </div>

        <Separator />

        {/* Deductions */}
        <div className="space-y-4">
          <h3 className="font-semibold">Deductions</h3>

          {/* Commission — the figure the seller types; never assumed */}
          <div className="space-y-1">
            <div className="flex justify-between items-center">
              <Label htmlFor="commissionPct">Commission % (from your listing agreement)</Label>
              <Input id="commissionPct" inputMode="decimal" value={commissionPct} onChange={(e) => setCommissionPct(e.target.value)} className="w-32 text-right" placeholder="enter %" />
            </div>
            {figureRow("commission")}
            {commission.basis !== "not_provided" && <p className="text-[11px] text-muted-foreground text-right">{commission.label}</p>}
          </div>

          {/* Closing Costs — the seller's quote only; the regional range is a reference */}
          <div className="space-y-1">
            <div className="flex justify-between items-center">
              <Label htmlFor="closingCosts">Title / settlement quote</Label>
              <Input id="closingCosts" inputMode="decimal" value={closingCosts} placeholder="enter $" onChange={(e) => setClosingCosts(e.target.value)} className="w-32 text-right" />
            </div>
            {figureRow("closingCosts") ?? <span className="text-muted-foreground text-right block text-sm">{SETTLEMENT_NOT_PROVIDED}</span>}
            {closingCostSection && (
              <div className="rounded-md border bg-muted/40 p-3 space-y-1">
                <p className="text-xs font-semibold">
                  Reference range · {closingCostSection.regionLabel}
                </p>
                {closingCostSection.lines.map((l) => (
                  <div key={l.label} className="flex items-baseline justify-between gap-3 text-xs text-muted-foreground">
                    <span>{l.label}</span>
                    <span className="tabular-nums whitespace-nowrap">
                      {formatCurrency(l.low)}{l.high !== l.low ? `–${formatCurrency(l.high)}` : ""}
                    </span>
                  </div>
                ))}
                <p className="text-[11px] text-muted-foreground leading-snug">
                  {REGIONAL_BAND_REFERENCE_NOTE} Source: {REGIONAL_CONVENTION_CITATION}. The settlement statement is the authority.
                </p>
              </div>
            )}
          </div>

          {/* Transfer tax — a cited statute for the property's state, else not provided */}
          <div className="flex justify-between items-center">
            <Label>Transfer / deed tax</Label>
            <div>{figureRow("transferTax")}</div>
          </div>

          {/* Mortgage Payoff — blank is NOT PROVIDED, never $0 */}
          <div className="space-y-1">
            <div className="flex justify-between items-center">
              <Label htmlFor="payoff">Mortgage payoff (lender's payoff statement — blank if not in hand, 0 if no mortgage)</Label>
              <Input id="payoff" inputMode="decimal" value={payoff} onChange={(e) => setPayoff(e.target.value)} className="w-32 text-right" placeholder="enter $" />
            </div>
            {figureRow("mortgagePayoff")}
            {recordedBalance != null && <p className="text-xs text-muted-foreground" data-recorded-balance>{recordedBalanceLabel(recordedBalance)}</p>}
          </div>

          <div className="space-y-1">
            <div className="flex justify-between items-center">
              <Label htmlFor="liens">Liens / Judgments (if any)</Label>
              <Input id="liens" inputMode="decimal" value={liens} onChange={(e) => setLiens(e.target.value)} className="w-32 text-right" placeholder="enter $" />
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex justify-between items-center">
              <Label htmlFor="hoaFees">HOA Dues / Transfer Fees (owed at closing — 0 if none)</Label>
              <Input id="hoaFees" inputMode="decimal" value={hoaFees} onChange={(e) => setHoaFees(e.target.value)} className="w-32 text-right" placeholder="enter $" />
            </div>
            {figureRow("hoa")}
          </div>

          {/* Prorations */}
          <div className="space-y-1">
            <div className="flex justify-between items-center">
              <Label htmlFor="prorationCredit">Proration CREDIT to you (taxes / HOA the buyer reimburses)</Label>
              <Input id="prorationCredit" inputMode="decimal" value={prorationCredit} onChange={(e) => setProrationCredit(e.target.value)} className="w-32 text-right" placeholder="enter $" />
            </div>
            {figureRow("creditsToSeller")}
            <div className="flex justify-between items-center">
              <Label htmlFor="prorationOwed">Prorated tax YOU owe at closing (0 if none)</Label>
              <Input id="prorationOwed" inputMode="decimal" value={prorationOwed} onChange={(e) => setProrationOwed(e.target.value)} className="w-32 text-right" placeholder="enter $" />
            </div>
            {figureRow("propertyTaxes")}
          </div>
        </div>

        <Separator />

        {/* WAVE 159 (lane 159C): the estimate's facts and THE ONE ESTIMATE's own words. */}
        <div className="space-y-3">
          <h3 className="font-semibold">Estimated closing costs for your county</h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="estPlace">County or city (local rules)</Label>
              <select id="estPlace" value={placeValue} onChange={(e) => setPlaceValue(e.target.value)} className="h-9 w-full rounded-md border bg-background px-2 text-sm">
                <option value="">Choose…</option>
                {placeOptions.map((pl) => <option key={pl.value} value={pl.value}>{pl.value}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="estType">Property type</Label>
              <select id="estType" value={propertyType} onChange={(e) => setPropertyType(e.target.value)} className="h-9 w-full rounded-md border bg-background px-2 text-sm">
                <option value="">Choose…</option>
                {[["single_family", "Single family"], ["condo", "Condo"], ["townhouse", "Townhouse"], ["multi_family", "Multi family"], ["vacant_land", "Vacant land"], ["other", "Other"]].map(([v, t]) => <option key={v} value={v}>{t}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="estFrom">Earliest expected closing</Label>
              <Input id="estFrom" type="date" value={closeFrom} onChange={(e) => setCloseFrom(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="estTo">Latest expected closing</Label>
              <Input id="estTo" type="date" value={closeTo} onChange={(e) => setCloseTo(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="estTax">Annual property tax (from your tax bill)</Label>
              <Input id="estTax" inputMode="decimal" value={annualTax} onChange={(e) => setAnnualTax(e.target.value)} placeholder="enter $" />
            </div>
          </div>
          {panel && (
            <div className="space-y-1 rounded-md border p-3 text-xs" data-estimate-panel>
              <p className="text-sm font-medium">{panel.heading}</p>
              <p className="text-muted-foreground">{panel.phaseText}. {panel.windowText}.</p>
              <p className={panel.review.state === "NEEDS_AGENT_REVIEW" ? "font-medium text-amber-900" : "text-muted-foreground"}>{panel.review.label}</p>
              {panel.rows.map((r, i) => (
                <div key={`${r.label}-${i}`} className="border-b py-1 last:border-0">
                  <div className="flex items-baseline justify-between gap-3"><span>{r.label}</span><span className="tabular-nums whitespace-nowrap">{r.amount}</span></div>
                  <p className="text-muted-foreground">{r.paidBy} · {r.basis} · {r.confidence} · {r.source}</p>
                  {r.badge && <p className="text-amber-900">{r.badge}</p>}
                </div>
              ))}
              <p><span className="font-medium">{panel.totalLabel}:</span> {panel.total}</p>
              {panel.proceedsLabel && <p><span className="font-medium">{panel.proceedsLabel}:</span> {panel.proceeds}</p>}
              <p className="text-muted-foreground">{panel.rangeExplanation}</p>
              <p className="text-muted-foreground">{panel.disclaimer}</p>
            </div>
          )}
        </div>

        <Separator />

        {/* Proceeds — always printed WITH the producer's qualifier */}
        <div className="bg-gradient-to-r from-green-50 to-emerald-50 p-6 rounded-lg border-2 border-green-200">
          <div className="flex justify-between items-center">
            <div>
              <p className="text-sm text-muted-foreground mb-1">Estimated proceeds</p>
              <p className="text-4xl font-bold text-green-700">{option ? formatCurrency(option.proceedsBeforeMissing) : "—"}</p>
            </div>
            <div className="text-right">
              <p className="text-xs text-muted-foreground">One time, at closing</p>
            </div>
          </div>
          {option && <p className={`mt-2 text-xs ${option.partial ? "text-amber-900" : "text-muted-foreground"}`}>{option.proceedsLabel}</p>}
          {option?.partial && (
            <ul className="mt-2 list-disc pl-5 text-xs text-amber-900">
              {option.lines.filter((l) => l.figure.status === "not_provided").map((l) => <li key={l.key}>{l.label}: {settlementFigureText(l.figure)} — {l.figure.status === "not_provided" ? l.figure.ask : ""}</li>)}
            </ul>
          )}
          {sheet.refusals.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-xs text-amber-900">
              {sheet.refusals.map((r) => <li key={r}>{r}</li>)}
            </ul>
          )}
        </div>

        {/* Quick prices — illustrations of the list price, labelled so */}
        <div className="space-y-3">
          <h4 className="font-semibold text-sm">Quick prices (illustrations of the list price)</h4>
          <div className="grid grid-cols-3 gap-2">
            {quick.map((q) => {
              const o = optionAt(q.price, q.label, q.source)
              return (
                <Button key={q.label} variant="outline" size="sm" onClick={() => setPrice(q.price)} className="flex flex-col h-auto py-2">
                  <span className="font-semibold text-xs whitespace-normal">{q.label}</span>
                  <span className="text-xs text-muted-foreground mt-1">
                    {o ? `${o.partial ? "Before missing items" : "Proceeds"}: ${formatCurrency(o.proceedsBeforeMissing)}` : "—"}
                  </span>
                </Button>
              )
            })}
          </div>
        </div>

        {/* Download PDF — renders the priced options above as a branded PDF */}
        <div className="space-y-2">
          <Button className="w-full" variant="default" onClick={handleDownloadPdf} disabled={pdfPending}>
            {pdfPending ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                Preparing your net sheet…
              </>
            ) : (
              <>
                <Download className="h-4 w-4 mr-2" />
                Download Net Sheet PDF
              </>
            )}
          </Button>
          {pdfError && <p className="text-sm text-red-600 text-center">{pdfError}</p>}
          {pdfUrl && !pdfError && (
            <p className="text-sm text-green-700 text-center">
              Net sheet ready —{" "}
              <a href={pdfUrl} target="_blank" rel="noopener noreferrer" className="underline font-medium">
                open the PDF
              </a>{" "}
              if it did not open automatically. A copy is saved to your file.
            </p>
          )}
        </div>

        {/* Disclaimer */}
        <p className="text-xs text-muted-foreground text-center">{sheet.disclaimer}</p>
      </CardContent>
    </Card>
  )
}
