"use client"

import { useState, useTransition } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Separator } from "@/components/ui/separator"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog"
import { toast } from "sonner"
import { saveNetSheet } from "@/app/actions/seller-cma"
import {
  shareNetSheetToPortal,
  generateNetSheetExplanation,
  saveNetSheetEmailDraft,
} from "@/app/actions/cma-presentation/net-sheet-calculator"
import type { NetSheetPageData } from "@/app/actions/seller-cma"
// Pure, client-safe: the same 50-state + DC convention table the offers net sheet
// and the seller portal already use. Title fees and transfer/doc-stamp taxes were
// simply never mounted here — this sheet fell back to a blind 2% of price.
import { deriveNetSheetClosingCostSection } from "@/lib/offers/seller-closing-costs"
import { REGIONAL_CONVENTION_CITATION } from "@/lib/offers/regional-closing-costs"
// WAVE 158 (158F follow-up) — ONE PRODUCER. TOMBSTONE: this tab priced its sheet through sellerNetScenario with a ±5% "Quick Sale" /
// "Premium" multiplier, the regional band's MIDPOINT as the closing cost, a draft agreement's rate as the agreed commission, and
// `Number(payoff) || 0`. SURVIVOR: lib/offers/net-sheet-calc.ts:892 buildSellerNetOptions + its vocabulary (SettlementFigure,
// settlementFigureText, sellerProceedsLabel via proceedsLabel, sellerNetPricePoints, REGIONAL_BAND_REFERENCE_NOTE).
import {
  buildSellerNetOptions, resolveSellerCommissionTerm, signedCommissionFromAgreement, sellerNetPricePoints, settlementFigureText,
  REGIONAL_BAND_REFERENCE_NOTE, SETTLEMENT_NOT_PROVIDED, type SettlementKnownInput, type SellerNetLineKey,
  estimatePanelRows, recordedBalanceLabel,
} from "@/lib/offers/net-sheet-calc"
// WAVE 159 (lane 159C): the county / city is CHOSEN from the rule table's own list (never guessed from a ZIP or a mailing city).
import { ESTIMATE_PLACES } from "@/lib/calculators/rate-sources"

interface Listing {
  id: string
  address: string | null
  list_price: number | null
  seller_contact_id?: string | null
  /** Drives the regional closing-cost band (title, transfer/doc stamps). */
  state?: string | null
  city?: string | null
}

interface Props {
  listing: Listing
  data: NetSheetPageData
  agentFirstName?: string
}

const fmt = (n: number) => `$${Math.round(n).toLocaleString()}`

export function NetSheetTab({ listing, data, agentFirstName = "Your agent" }: Props) {
  const { latestNetSheet, agreement, recommendedPrice } = data

  const prefillPrice =
    recommendedPrice ??
    latestNetSheet?.sale_price ??
    listing.list_price ??
    0

  const [salePrice, setSalePrice] = useState(String(prefillPrice))
  const typedPrice = Number(salePrice) || 0
  // Only an EXECUTED agreement is a signed term (owner ruling: "commission rate should only be for an example").
  const signed = signedCommissionFromAgreement(agreement as never, typedPrice)
  const isFlatFee = !!signed && signed.flatAmount != null
  const flatAmount = Number(signed?.flatAmount ?? 0)

  // With no signed agreement the rates are an EXAMPLE the agent types — prefilled only from a sheet the agent saved, never
  // from a draft agreement or a house default.
  const blankOr = (v: number | null | undefined) => (v == null ? "" : String(v))
  const [listingRate, setListingRate] = useState(blankOr(latestNetSheet?.listing_commission_rate))
  const [buyerRate, setBuyerRate] = useState(blankOr(latestNetSheet?.buyer_commission_rate))
  const [closingCosts, setClosingCosts] = useState(blankOr(latestNetSheet?.closing_costs))
  // A payoff nobody provided is NOT zero: blank stays "not provided" and every total says it is BEFORE it.
  // WAVE 159 (lane 159C, acceptance 61). TOMBSTONE: this prefilled the payoff from `mortgage_payoff_amount ?? mortgage_balance` — a
  // RECORDED BALANCE priced as the payoff. SURVIVOR: the payoff prefills only from a payoff the agent saved; the recorded balance travels
  // to lib/offers/net-sheet-calc.ts estimateClosingCosts as `recordedBalance`, printed beside the "Payoff statement needed" badge as a
  // balance, never as the payoff.
  const [mortgagePayoff, setMortgagePayoff] = useState(blankOr(latestNetSheet?.mortgage_payoff_amount))
  const recordedBalance = typeof latestNetSheet?.mortgage_balance === "number" && Number.isFinite(latestNetSheet.mortgage_balance) ? latestNetSheet.mortgage_balance : null
  const [propertyTaxes, setPropertyTaxes] = useState(blankOr(latestNetSheet?.property_taxes))
  const [hoaFees, setHoaFees] = useState(blankOr(latestNetSheet?.hoa_fees))
  const [repairCredits, setRepairCredits] = useState(blankOr(latestNetSheet?.repair_credits))
  const [sellerConcessions, setSellerConcessions] = useState(blankOr(latestNetSheet?.seller_concessions))
  // Saved sheet wins (the agent may have overridden it), else the EXECUTED agreement's fee.
  const [transactionFee, setTransactionFee] = useState(blankOr(latestNetSheet?.transaction_fee ?? (agreement?.fully_executed_at ? agreement?.seller_transaction_fee : null)))

  // WAVE 159 (lane 159C) — the ESTIMATED closing cost's facts: the county / city, the expected closing dates, the tax bill and the
  // property type. Blank dates → the producer assumes a window from today and says so.
  const [placeValue, setPlaceValue] = useState("")
  const [closeFrom, setCloseFrom] = useState("")
  const [closeTo, setCloseTo] = useState("")
  const [annualTax, setAnnualTax] = useState("")
  const [propertyType, setPropertyType] = useState("")

  const [activeView, setActiveView] = useState(0)
  const [savedMsg, setSavedMsg] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  // Portal share state
  const [sharingToPortal, setSharingToPortal] = useState(false)

  // AI explanation state
  const [generatingExplanation, setGeneratingExplanation] = useState(false)
  const [aiExplanationText, setAiExplanationText] = useState<string | null>(null)
  const [explanationModalOpen, setExplanationModalOpen] = useState(false)
  const [savingDraft, setSavingDraft] = useState(false)

  // THE PRICE-POINT RULE: the CMA's own low / recommended / high where the range exists, else labelled illustrations of the
  // typed price. The typed price is always the first view.
  const points = sellerNetPricePoints({ cma: data.cmaRange ?? null, typedPrice })
  const views = typedPrice > 0
    ? [{ pricePoint: "target" as const, price: typedPrice, source: "the price you entered", label: "The price you entered" },
       ...points.filter((pt) => !(pt.basis === "typed_illustration" && pt.pricePoint === "target"))]
    : []
  const view = views[Math.min(activeView, Math.max(0, views.length - 1))]
  const price = view?.price ?? 0

  // The regional band is a REFERENCE RANGE shown with its citation — it is never added into the proceeds.
  const closingSection = deriveNetSheetClosingCostSection(price, listing.state ?? null)
  const numOrNull = (v: string) => (v.trim() === "" || !Number.isFinite(Number(v)) ? null : Number(v))
  const you = (name: string): SettlementKnownInput["source"] => ({ kind: "user_entered", name })
  const known: Partial<Record<Exclude<SellerNetLineKey, "commission">, SettlementKnownInput>> = {}
  const put = (k: Exclude<SellerNetLineKey, "commission">, v: string, name: string) => { const n = numOrNull(v); if (n != null) known[k] = { amount: n, source: you(name) } }
  put("closingCosts", closingCosts, "Title / settlement quote you entered")
  put("mortgagePayoff", mortgagePayoff, "Mortgage payoff you entered")
  put("propertyTaxes", propertyTaxes, "Property-tax proration you entered")
  put("hoa", hoaFees, "HOA dues you entered")
  put("repairCredits", repairCredits, "Repair credits you entered")
  put("sellerCredits", sellerConcessions, "Seller concessions you entered")
  // Agreed flat brokerage transaction fee charged to the SELLER (m286). NOT the agent-side transaction fee.
  put("transactionFee", transactionFee, "Brokerage transaction fee")
  const buyerPct = numOrNull(buyerRate)
  const commission = resolveSellerCommissionTerm({ signed, enteredPct: signed ? null : numOrNull(listingRate), enteredBy: agentFirstName })
  const stateCode = String(listing.state ?? "").trim().toUpperCase()
  const placeOptions = ESTIMATE_PLACES.filter((pl) => pl.state === stateCode)
  const place = placeOptions.find((pl) => pl.value === placeValue) ?? null
  const taxBill = numOrNull(annualTax)
  // The buyer-broker example is a PERCENT of the viewed price — handed to the one producer as that price's dollar figure.
  const sheet = view
    ? buildSellerNetOptions({
        prices: [{ pricePoint: view.pricePoint, price: view.price, source: view.source, label: view.label }], state: listing.state ?? null, county: place?.county ?? null, commission,
        known: buyerPct != null && buyerPct > 0
          ? { ...known, buyerBrokerComp: { amount: Math.round(view.price * buyerPct) / 100, source: you(`Buyer-broker compensation — ${buyerPct}%, an example ${agentFirstName} entered, not an agreed rate`) } }
          : known,
        // WAVE 159 (lane 159C): the estimate rides beside the figures above (the date is read here, at the edge).
        estimate: {
          asOf: new Date().toISOString().slice(0, 10), municipality: place?.municipality ?? null, propertyType: propertyType || null,
          closingWindow: closeFrom && closeTo ? { earliest: closeFrom, latest: closeTo, source: "the closing dates entered" } : null,
          annualPropertyTax: taxBill != null && taxBill > 0 ? { amount: taxBill, source: "the annual property tax entered (tax bill)" } : null,
          recordedBalance: recordedBalance != null ? { amount: recordedBalance, source: "the mortgage balance recorded on the saved net sheet" } : null,
        },
      })
    : null
  const panel = sheet?.options[0]?.estimate ? estimatePanelRows(sheet.options[0].estimate, "seller") : null
  const option = sheet?.options[0] ?? null
  const refusals = sheet?.refusals ?? []
  const ready = !!option
  const figureOf = (k: SellerNetLineKey) => { const f = option?.lines.find((l) => l.key === k)?.figure; return f && f.status === "provided" ? f.amount : null }
  const commissionAmount = figureOf("commission")
  const buyerCommissionAmount = figureOf("buyerBrokerComp")

  const isExpired =
    latestNetSheet?.expires_at
      ? new Date(latestNetSheet.expires_at) < new Date()
      : false

  // Current net sheet snapshot for portal/AI actions — a figure nobody provided travels as null, and the total carries its label.
  const currentNetSheet = {
    estimatedSalePrice: price,
    mortgagePayoff: figureOf("mortgagePayoff"),
    agentCommission: commissionAmount == null ? null : commissionAmount + (buyerCommissionAmount ?? 0),
    closingCosts: figureOf("closingCosts"),
    transactionFee: figureOf("transactionFee"),
    estimatedNet: option?.proceedsBeforeMissing ?? 0,
    proceedsLabel: option?.proceedsLabel ?? "",
    notProvided: option?.missing ?? [],
  }

  function handleSave() {
    startTransition(async () => {
      setSavedMsg(null)
      const result = await saveNetSheet({
        listingId: listing.id,
        contactId: listing.seller_contact_id ?? "",
        salePrice: Number(salePrice),
        // Blank stays blank (undefined) — the server stores a missing figure as NULL, never 0. The server re-reads the
        // executed agreement itself; these rates are the agent's example only when none is signed.
        listingCommissionRate: numOrNull(listingRate) ?? undefined,
        buyerCommissionRate: numOrNull(buyerRate) ?? undefined,
        closingCosts: numOrNull(closingCosts) ?? undefined,
        mortgagePayoffAmount: numOrNull(mortgagePayoff) ?? undefined,
        propertyTaxes: numOrNull(propertyTaxes) ?? undefined,
        hoaFees: numOrNull(hoaFees) ?? undefined,
        repairCredits: numOrNull(repairCredits) ?? undefined,
        sellerConcessions: numOrNull(sellerConcessions) ?? undefined,
        transactionFee: numOrNull(transactionFee) ?? undefined,
        // WAVE 159 (lane 159C): the estimate's facts — the server recomputes the estimate with the one producer and saves its summary.
        mortgageBalance: recordedBalance ?? undefined,
        estimatePlace: place?.value ?? undefined, propertyType: propertyType || undefined,
        closingWindowStart: closeFrom || undefined, closingWindowEnd: closeTo || undefined, annualPropertyTax: taxBill ?? undefined,
      })
      setSavedMsg(result.success ? "Net sheet saved." : result.error ?? "Save failed.")
    })
  }

  async function handleShareToPortal() {
    if (!listing.seller_contact_id) {
      toast.error("No seller contact linked to this listing")
      return
    }
    setSharingToPortal(true)
    try {
      const result = await shareNetSheetToPortal({
        listingId: listing.id,
        contactId: listing.seller_contact_id,
        netSheetData: currentNetSheet,
      })
      if (result.success) {
        toast.success("Net sheet shared to seller portal")
      } else {
        toast.error(`Could not share: ${result.error}`)
      }
    } finally {
      setSharingToPortal(false)
    }
  }

  async function handleGenerateExplanation() {
    setGeneratingExplanation(true)
    try {
      // WAVE 159 (lane 159F3, R2E-09): the door is reach-gated on this listing and answers in words — a refusal is shown as said.
      const explained = await generateNetSheetExplanation({
        listingId: listing.id,
        netSheetData: currentNetSheet,
      })
      if (!explained.success || !explained.text) {
        toast.error(explained.error ?? "Failed to generate explanation")
        return
      }
      setAiExplanationText(explained.text)
      setExplanationModalOpen(true)
    } catch {
      toast.error("Failed to generate explanation")
    } finally {
      setGeneratingExplanation(false)
    }
  }

  async function handleCopyExplanation() {
    if (!aiExplanationText) return
    await navigator.clipboard.writeText(aiExplanationText)
    toast.success("Copied to clipboard")
  }

  async function handleSendExplanationToPortal() {
    if (!aiExplanationText || !listing.seller_contact_id) {
      toast.error("No seller contact linked to this listing")
      return
    }
    setSharingToPortal(true)
    try {
      const result = await shareNetSheetToPortal({
        listingId: listing.id,
        contactId: listing.seller_contact_id,
        netSheetData: {
          ...currentNetSheet,
          notes: aiExplanationText,
        },
      })
      if (result.success) {
        toast.success("Explanation shared to seller portal")
        setExplanationModalOpen(false)
      } else {
        toast.error(`Could not share: ${result.error}`)
      }
    } finally {
      setSharingToPortal(false)
    }
  }

  async function handleIncludeInEmailDraft() {
    if (!aiExplanationText) return
    if (!listing.seller_contact_id) {
      // No contact — just copy to clipboard as fallback
      await navigator.clipboard.writeText(aiExplanationText)
      toast.success("Copied — paste into a new email")
      return
    }
    setSavingDraft(true)
    try {
      const result = await saveNetSheetEmailDraft({
        contactId: listing.seller_contact_id,
        listingId: listing.id,
        draftBody: aiExplanationText,
      })
      if (result.success) {
        toast.success("Draft saved to your inbox")
        setExplanationModalOpen(false)
      } else {
        toast.error(`Could not save draft: ${result.error}`)
      }
    } finally {
      setSavingDraft(false)
    }
  }

  return (
    <div className="p-6 space-y-6 pb-20">
      {/* Price points — the CMA's own low / recommended / high, or labelled illustrations of the typed price */}
      <div className="flex flex-wrap gap-2">
        {views.map((v, i) => (
          <button
            key={`${v.label}-${i}`}
            onClick={() => setActiveView(i)}
            className={`px-4 py-1.5 rounded-full text-sm font-medium border transition-colors ${
              activeView === i
                ? "bg-primary text-primary-foreground border-primary"
                : "bg-background text-muted-foreground border-border hover:border-primary"
            }`}
          >
            {v.label}
          </button>
        ))}
      </div>

      {/* Commission pre-fill notice — fires for a flat fee and a total-only rate too,
          not just an explicit listing-side rate. */}
      {signed ? (
        <div className="flex items-center gap-2 text-xs text-blue-700 bg-blue-50 rounded px-3 py-2 border border-blue-200">
          {isFlatFee
            ? `Flat fee of ${fmt(flatAmount)} per the signed Listing Agreement`
            : `Commission from the signed Listing Agreement: ${signed.label}`}
          {agreement?.has_commission_adjustment && (
            <Badge className="bg-amber-100 text-amber-800 border-amber-300 ml-1">
              Adjustment applies
            </Badge>
          )}
        </div>
      ) : (
        <div className="text-xs text-amber-800 bg-amber-50 rounded px-3 py-2 border border-amber-200">
          No signed listing agreement is on file — any commission rate entered below is an example, not an agreed rate.
        </div>
      )}

      {isExpired && (
        <div className="text-xs text-red-700 bg-red-50 rounded px-3 py-2 border border-red-200">
          This net sheet expired on {new Date(latestNetSheet!.expires_at!).toLocaleDateString()}.
          Update values and save to renew.
        </div>
      )}

      <div className="grid lg:grid-cols-2 gap-6">
        {/* Input form */}
        <Card>
          <CardHeader className="py-3 px-4">
            <CardTitle className="text-sm font-medium">Inputs</CardTitle>
          </CardHeader>
          <CardContent className="px-4 pb-4 space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs text-muted-foreground">Sale Price</Label>
                <Input
                  type="number"
                  value={salePrice}
                  onChange={(e) => setSalePrice(e.target.value)}
                  className="mt-1 h-8 text-sm"
                />
              </div>
              <div>
                <Label className="text-xs text-muted-foreground">Mortgage Payoff</Label>
                <Input
                  type="number"
                  placeholder="lender payoff statement (0 if none)"
                  value={mortgagePayoff}
                  onChange={(e) => setMortgagePayoff(e.target.value)}
                  className="mt-1 h-8 text-sm"
                />
                {recordedBalance != null && mortgagePayoff.trim() === "" && (
                  <p className="mt-1 text-[11px] text-amber-700">{recordedBalanceLabel(recordedBalance)}</p>
                )}
              </div>
              {/* Percentage inputs are meaningless under a flat fee — editing them
                  would not move the number. Show the agreed amount instead. */}
              {signed ? (
                <div className="sm:col-span-2">
                  <Label className="text-xs text-muted-foreground">Commission (signed listing agreement)</Label>
                  <div className="mt-1 h-8 text-sm flex items-center font-medium">{isFlatFee ? fmt(flatAmount) : signed.label}</div>
                </div>
              ) : (
                <>
                  <div>
                    <Label className="text-xs text-muted-foreground">Listing Commission % (example)</Label>
                    <Input
                      type="number"
                      step="0.1"
                      value={listingRate}
                      onChange={(e) => setListingRate(e.target.value)}
                      className="mt-1 h-8 text-sm"
                    />
                  </div>
                  <div>
                    <Label className="text-xs text-muted-foreground">Buyer Commission % (example)</Label>
                    <Input
                      type="number"
                      step="0.1"
                      value={buyerRate}
                      onChange={(e) => setBuyerRate(e.target.value)}
                      className="mt-1 h-8 text-sm"
                    />
                  </div>
                </>
              )}
              <div>
                <Label className="text-xs text-muted-foreground">Title / Settlement Quote</Label>
                <Input
                  type="number"
                  placeholder="Enter the title / settlement quote"
                  value={closingCosts}
                  onChange={(e) => setClosingCosts(e.target.value)}
                  className="mt-1 h-8 text-sm"
                />
              </div>
              <div>
                <Label className="text-xs text-muted-foreground">Property Taxes</Label>
                <Input
                  type="number"
                  value={propertyTaxes}
                  onChange={(e) => setPropertyTaxes(e.target.value)}
                  className="mt-1 h-8 text-sm"
                />
              </div>
              <div>
                <Label className="text-xs text-muted-foreground">HOA Fees</Label>
                <Input
                  type="number"
                  value={hoaFees}
                  onChange={(e) => setHoaFees(e.target.value)}
                  className="mt-1 h-8 text-sm"
                />
              </div>
              <div>
                <Label className="text-xs text-muted-foreground">Repair Credits</Label>
                <Input
                  type="number"
                  value={repairCredits}
                  onChange={(e) => setRepairCredits(e.target.value)}
                  className="mt-1 h-8 text-sm"
                />
              </div>
              <div>
                <Label className="text-xs text-muted-foreground">Transaction Fee (flat)</Label>
                <Input
                  type="number"
                  step="1"
                  value={transactionFee}
                  onChange={(e) => setTransactionFee(e.target.value)}
                  className="mt-1 h-8 text-sm"
                />
              </div>
              <div>
                <Label className="text-xs text-muted-foreground">Seller Concessions</Label>
                <Input
                  type="number"
                  value={sellerConcessions}
                  onChange={(e) => setSellerConcessions(e.target.value)}
                  className="mt-1 h-8 text-sm"
                />
              </div>
              {/* WAVE 159 (lane 159C): the facts the estimated closing cost reads. */}
              <div>
                <Label className="text-xs text-muted-foreground">County or city (local rules)</Label>
                <select value={placeValue} onChange={(e) => setPlaceValue(e.target.value)} className="mt-1 h-8 w-full rounded-md border bg-background px-2 text-sm">
                  <option value="">Choose…</option>
                  {placeOptions.map((pl) => <option key={pl.value} value={pl.value}>{pl.value}</option>)}
                </select>
              </div>
              <div>
                <Label className="text-xs text-muted-foreground">Property type</Label>
                <select value={propertyType} onChange={(e) => setPropertyType(e.target.value)} className="mt-1 h-8 w-full rounded-md border bg-background px-2 text-sm">
                  <option value="">Choose…</option>
                  {[["single_family", "Single family"], ["condo", "Condo"], ["townhouse", "Townhouse"], ["multi_family", "Multi family"], ["vacant_land", "Vacant land"], ["other", "Other"]].map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                </select>
              </div>
              <div>
                <Label className="text-xs text-muted-foreground">Earliest expected closing</Label>
                <Input type="date" value={closeFrom} onChange={(e) => setCloseFrom(e.target.value)} className="mt-1 h-8 text-sm" />
              </div>
              <div>
                <Label className="text-xs text-muted-foreground">Latest expected closing</Label>
                <Input type="date" value={closeTo} onChange={(e) => setCloseTo(e.target.value)} className="mt-1 h-8 text-sm" />
              </div>
              <div>
                <Label className="text-xs text-muted-foreground">Annual property tax (tax bill)</Label>
                <Input type="number" value={annualTax} onChange={(e) => setAnnualTax(e.target.value)} className="mt-1 h-8 text-sm" />
              </div>
            </div>

            {/* Action buttons */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button size="sm" onClick={handleSave} disabled={isPending || !ready}>
                {isPending ? "Saving..." : "Save Net Sheet"}
              </Button>

              <Button
                size="sm"
                variant="outline"
                onClick={handleShareToPortal}
                disabled={sharingToPortal || !listing.seller_contact_id || !ready}
                title={!listing.seller_contact_id ? "No seller contact linked to this listing" : undefined}
              >
                {sharingToPortal ? "Sharing..." : "Share to Portal"}
              </Button>

              <Button
                size="sm"
                variant="outline"
                onClick={handleGenerateExplanation}
                disabled={generatingExplanation || !ready}
              >
                {generatingExplanation ? "Generating..." : "AI Explanation"}
              </Button>

              {savedMsg && (
                <span className="text-xs text-muted-foreground">{savedMsg}</span>
              )}
            </div>

            {!listing.seller_contact_id && (
              <p className="text-xs text-amber-700">
                Link a seller contact to this listing to enable portal sharing.
              </p>
            )}
          </CardContent>
        </Card>

        {/* Results breakdown */}
        <Card>
          <CardHeader className="py-3 px-4">
            <CardTitle className="text-sm font-medium">
              Breakdown
              {view && (
                <span className="ml-2 text-xs text-muted-foreground font-normal">{view.label}</span>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="px-4 pb-4 space-y-2 text-sm">
            <Row label="Sale Price" value={fmt(price)} highlight />
            <Separator />
            {option?.lines.map((l) => (
              <Row
                key={l.key}
                label={l.figure.status === "provided" ? l.figure.label : l.label}
                value={l.figure.status === "provided" ? `${l.credit ? "+" : "-"}${fmt(l.figure.amount)}` : SETTLEMENT_NOT_PROVIDED}
                negative={l.figure.status === "provided" && !l.credit}
              />
            ))}
            {closingSection && (
              <div className="ml-3 pl-3 border-l border-muted space-y-1">
                <p className="text-[11px] uppercase tracking-wide text-muted-foreground">
                  {closingSection.regionLabel} — customary seller share (reference range)
                </p>
                {closingSection.lines.map((l) => (
                  <div key={l.label} className="flex items-baseline justify-between gap-3 text-xs">
                    <span className="text-muted-foreground">{l.label}</span>
                    <span className="tabular-nums whitespace-nowrap">
                      {fmt(l.low)}{l.high !== l.low ? `–${fmt(l.high)}` : ""}
                    </span>
                  </div>
                ))}
                <p className="text-[11px] leading-snug text-muted-foreground">
                  {REGIONAL_BAND_REFERENCE_NOTE} Source: {REGIONAL_CONVENTION_CITATION} — the settlement statement is the authority.
                </p>
              </div>
            )}
            <Separator />
            <div className="flex justify-between font-semibold text-base pt-1">
              <span>Estimated proceeds</span>
              <span className={!option ? "text-muted-foreground" : option.proceedsBeforeMissing >= 0 ? "text-green-700" : "text-red-700"}>
                {!option ? "—" : fmt(option.proceedsBeforeMissing)}
              </span>
            </div>
            {option && <p className={`text-xs ${option.partial ? "text-amber-700" : "text-muted-foreground"}`}>{option.proceedsLabel}</p>}
            {refusals.length > 0 && (
              <ul className="text-xs text-amber-700 space-y-0.5">
                {refusals.map((m) => <li key={m}>{m}</li>)}
              </ul>
            )}
            {option?.partial && (
              <ul className="text-xs text-muted-foreground space-y-0.5">
                {option.lines.filter((l) => l.figure.status === "not_provided").map((l) => <li key={l.key}>{l.label}: {settlementFigureText(l.figure)} — {l.figure.status === "not_provided" ? l.figure.ask : ""}</li>)}
              </ul>
            )}
            {/* WAVE 159 (lane 159C): THE ONE ESTIMATE's own words — a range per line, who pays by county custom, the source, a badge. */}
            {panel && (
              <div className="mt-3 space-y-1 rounded-md border p-3 text-xs" data-estimate-panel>
                <p className="text-sm font-medium">{panel.heading}</p>
                <p className="text-muted-foreground">{panel.phaseText}. {panel.windowText}.</p>
                <p className={panel.review.state === "NEEDS_AGENT_REVIEW" ? "font-medium text-amber-700" : "text-muted-foreground"}>{panel.review.label}{panel.review.reasons.length ? `: ${panel.review.reasons.join("; ")}` : ""}</p>
                {panel.rows.map((r, i) => (
                  <div key={`${r.label}-${i}`} className="border-b py-1 last:border-0">
                    <div className="flex items-baseline justify-between gap-3"><span>{r.label}</span><span className="tabular-nums whitespace-nowrap">{r.amount}</span></div>
                    <p className="text-muted-foreground">{r.paidBy} · {r.basis} · {r.confidence} · {r.source}</p>
                    {r.badge && <p className="text-amber-700">{r.badge}</p>}
                  </div>
                ))}
                <p><span className="font-medium">{panel.totalLabel}:</span> {panel.total}</p>
                {panel.proceedsLabel && <p><span className="font-medium">{panel.proceedsLabel}:</span> {panel.proceeds}</p>}
                <p className="text-muted-foreground">{panel.rangeExplanation}</p>
                <p className="text-muted-foreground">{panel.disclaimer}</p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* AI Explanation Modal */}
      <Dialog open={explanationModalOpen} onOpenChange={setExplanationModalOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-base">AI-Generated Net Sheet Explanation</DialogTitle>
          </DialogHeader>

          {aiExplanationText && (
            <div className="rounded-md border bg-muted/30 p-4 text-sm leading-relaxed text-foreground">
              {aiExplanationText}
            </div>
          )}

          <DialogFooter className="flex flex-wrap gap-2 sm:justify-start">
            <Button size="sm" variant="outline" onClick={handleCopyExplanation}>
              Copy to Clipboard
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={handleSendExplanationToPortal}
              disabled={sharingToPortal || !listing.seller_contact_id}
              title={!listing.seller_contact_id ? "No seller contact linked" : undefined}
            >
              {sharingToPortal ? "Sending..." : "Send to Portal"}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={handleIncludeInEmailDraft}
              disabled={savingDraft}
            >
              {savingDraft ? "Saving..." : "Include in Email Draft"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function Row({
  label,
  value,
  highlight,
  negative,
}: {
  label: string
  value: string
  highlight?: boolean
  negative?: boolean
}) {
  return (
    <div className="flex justify-between">
      <span className={highlight ? "font-medium text-foreground" : "text-muted-foreground"}>
        {label}
      </span>
      <span className={negative ? "text-red-600" : highlight ? "font-medium text-foreground" : "text-foreground"}>
        {value}
      </span>
    </div>
  )
}
