"use client"

// CompareHomesCard — side-by-side comparison of a buyer's saved finalists, in OUR app (so they
// don't leak to Zillow to decide). Each home lined up by monthly payment + $/sqft + space + match,
// with the BEST in each row flagged as a strength (them-first — never a "worst"). "Get my agent's
// take" is the only thing that pings the agent — using the tool itself is quiet (signal, not noise).

import { useMemo, useRef, useState, useTransition, type CSSProperties, type ReactNode } from "react"
import { Scale, CheckCircle2, Users } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { useToast } from "@/hooks/use-toast"
import { compareHomes, type ComparisonHomeInput } from "@/lib/buyer-offers/home-comparison"
// Wave 156 (156H round 2): payments are compared only on the buyer's OWN loan figures (no default rate).
import { LoanAssumptionsFields, loanAssumptionsHint, useLoanAssumptions } from "@/app/components/calculators/LoanAssumptionsFields"
import { buyerPaymentFor } from "@/lib/calculators/buyer-payment"
import { requestComparisonReview } from "@/app/actions/buyer-offer-tools"
// Wave 159 round QZ (lane FQ3): each home's fit is judged against the buyer's OWN budget and areas — the same criteria the
// page's "Target budget" card prints (portal-facts.ts buyerCriteria / homeFitForBuyer).
import { homeFitForBuyer, type BuyerCriteria } from "@/app/components/features/portal/portal-facts"

const money = (n: number) => `$${Math.round(n).toLocaleString()}`

interface SavedHome {
  id: string
  property_address?: string | null
  list_price?: number | null
  bedrooms?: number | null
  bathrooms?: number | null
  sqft?: number | null
  ai_match_score?: number | null
  city?: string | null
  /** The buyer passed on this home ("Too far from work") — it is not a finalist. */
  dismissed?: boolean | null
  /** What the board says about it (lib/portal/saved-homes.ts savedHomeMarketState — lane XB). */
  market?: { status: string; words: string; underContract: boolean } | null
}

export function CompareHomesCard({ contactId, savedHomes, criteria = null }: { contactId: string; savedHomes: SavedHome[]; criteria?: BuyerCriteria | null }) {
  const { toast } = useToast()
  const [pending, start] = useTransition()
  // A home the buyer dismissed is not a finalist (lane FQ3: one sat FIRST in the row, pre-selected).
  const candidates = useMemo(
    () => (savedHomes ?? []).filter((h) => h.id && h.dismissed !== true && typeof h.list_price === "number" && (h.list_price ?? 0) > 0),
    [savedHomes],
  )
  const fitOf = (h: SavedHome) => homeFitForBuyer({ price: h.list_price, city: h.city, score: h.ai_match_score }, criteria)
  // Default to the first two finalists selected — those inside the buyer's own budget and areas first.
  const [selected, setSelected] = useState<string[]>(() =>
    [...candidates].sort((a, b) => Number(fitOf(b).withinCriteria) - Number(fitOf(a).withinCriteria)).slice(0, 2).map((h) => h.id))

  function toggle(id: string) {
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : prev.length >= 4 ? prev : [...prev, id],
    )
  }

  // A home outside the buyer's budget or areas carries NO fit score into the comparison, so it cannot be crowned "Best fit
  // for you" (lane FQ3: a $758,000 home won it over a $640,000 budget); its card says why instead.
  const fits = new Map(candidates.map((h) => [h.id, fitOf(h)]))
  const marketOf = new Map(candidates.map((h) => [h.id, h.market ?? null]))
  const inputs: ComparisonHomeInput[] = candidates
    .filter((h) => selected.includes(h.id))
    .map((h) => ({
      id: h.id, address: h.property_address ?? "Saved home", price: h.list_price as number,
      bedrooms: h.bedrooms ?? null, bathrooms: h.bathrooms ?? null, sqft: h.sqft ?? null, matchScore: fits.get(h.id)?.score ?? null,
    }))
  const loan = useLoanAssumptions()
  const comparison = useMemo(() => compareHomes(inputs, loan.values), [JSON.stringify(inputs), loan.values])
  // "Add loan figures" under Est. /mo unfolds the loan row below and puts the cursor in its first field.
  const loanRef = useRef<HTMLDetailsElement>(null)
  function openLoanFigures() {
    const d = loanRef.current
    if (!d) return
    d.open = true
    d.scrollIntoView({ block: "nearest", behavior: "smooth" })
    d.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true })
  }
  // WAVE 159 round QZ (lane FE, measured on the running app): the hint printed the ENGINE's input labels —
  // "To compare monthly payments: Enter a value: Down payment ($); Enter a value: …" — five times "Enter a value", and a
  // dollar unit under the field labelled "Down payment (%)". It now names the form's own fields, units and all.
  const firstPrice = comparison.homes[0]?.price ?? null
  const paymentHint = useMemo(
    () => (firstPrice != null && comparison.paymentNeeds.length > 0 ? loanAssumptionsHint(buyerPaymentFor(firstPrice, loan.values)) : null),
    [firstPrice, comparison.paymentNeeds.length, loan.values],
  )

  // After every hook (it used to return before useLoanAssumptions / useMemo, so the hook count changed with the props).
  if (candidates.length < 2) return null

  function getAgentTake() {
    const addresses = comparison.homes.map((h) => h.address)
    start(async () => {
      const r = await requestComparisonReview({ contactId, addresses })
      // "Your agent will weigh in" used to print whether or not the alert was delivered. r.success
      // now MEANS it landed; the refusal is the server's own sentence and names the next move.
      toast(r.success
        ? { title: "Your agent will weigh in", description: "They'll help you choose between your finalists." }
        : { title: "Your agent wasn't reached", description: r.error ?? "Pick at least two homes", variant: "destructive" })
    })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm font-semibold flex items-center gap-2">
          <Scale className="h-4 w-4 text-primary" /> Compare your finalists
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Pick 2–4 saved homes */}
        <div className="flex flex-wrap gap-2">
          {candidates.map((h) => {
            const on = selected.includes(h.id)
            return (
              <button
                key={h.id}
                onClick={() => toggle(h.id)}
                aria-pressed={on}
                className={`max-w-full break-words text-left text-xs rounded-full px-3 py-1 border transition ${on ? "bg-primary text-primary-foreground border-primary" : "bg-background text-muted-foreground border-input hover:border-primary/40"}`}
              >
                {h.property_address ?? "Saved home"}
              </button>
            )
          })}
        </div>
        {/* 12 px, not 11: it was the smallest text on the page (wave 159 round QZ, lane FR-D). */}
        <p className="text-xs text-muted-foreground">Pick 2–4 homes to line them up. Estimates only — your agent and lender confirm the real numbers.</p>

        {/* Side-by-side. One column below 400 px (at 360 two columns were ~150 px and "Price$389,000" ran together); from 400 px
            one column per home. Each home is its own size container, so a narrow card stacks label over value. */}
        <div
          className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-[repeat(var(--compare-cols),minmax(0,1fr))]"
          style={{ ["--compare-cols" as string]: String(Math.max(1, comparison.homes.length)) } as CSSProperties}
          data-compare-grid=""
        >
          {comparison.homes.map((h) => (
            <div key={h.id} className="@container min-w-0 rounded-lg border p-3 space-y-2">
              <p className="text-sm font-medium truncate" title={h.address}>{h.address}</p>
              <div className="space-y-1 text-xs">
                <Row label="Price" value={money(h.price)} />
                {/* No payment until the buyer gives their own loan figures (wave 156: none is assumed). The row said only "—",
                    with the way to fill it a folded row further down (round QZ, lane FR-D); it now opens that row. */}
                <Row label="Est. /mo" value={h.monthlyPayment != null ? money(h.monthlyPayment) : (
                  <button type="button" onClick={openLoanFigures} className="font-medium text-primary underline-offset-2 hover:underline" data-add-loan-figures="">
                    Add loan figures
                  </button>
                )} />
                <Row label="$/sq ft" value={h.pricePerSqft != null ? money(h.pricePerSqft) : "—"} />
                <Row label="Beds / baths" value={`${h.bedrooms ?? "—"} / ${h.bathrooms ?? "—"}`} />
                <Row label="Sq ft" value={h.sqft ? h.sqft.toLocaleString() : "—"} />
                {/* Every column carries the row (lane XB, F09: the $758,000 home's column had none, so its rows sat out of line with
                    its neighbour's). A home outside the buyer's criteria still shows NO score (lane FQ3) — the row says why. */}
                <Row label="Your fit" value={h.matchScore != null ? `${h.matchScore}/100` : fits.get(h.id)?.withinCriteria === false
                  ? <span className="whitespace-normal" data-compare-fit-outside="">Outside your budget or areas</span> : "—"} />
              </div>
              {/* What the board says, when it is not "still listed" (lane XB: two finalists were under contract and said nothing). */}
              {(() => {
                const m = marketOf.get(h.id)
                return m && m.status !== "active" && m.words !== "status not reported" ? (
                  <p className="rounded bg-slate-100 px-2 py-1 text-xs font-medium text-slate-800 whitespace-normal" data-compare-market={m.status}>
                    {m.words.charAt(0).toUpperCase() + m.words.slice(1)}
                  </p>
                ) : null
              })()}
              {(fits.get(h.id)?.notes ?? []).map((note) => (
                <p key={note} className="rounded bg-amber-50 px-2 py-1 text-xs font-medium text-amber-900 whitespace-normal" data-fit-note="">{note}</p>
              ))}
              {h.highlights.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-1">
                  {h.highlights.map((hl) => (
                    // The Badge primitive is nowrap + shrink-0: "Best value per sq ft" ran past the card edge at 360 / 390.
                    <Badge key={hl} className="bg-green-100 text-green-800 text-xs flex items-center gap-1 h-auto max-w-full shrink whitespace-normal text-left">
                      <CheckCircle2 className="h-3 w-3" />{hl}
                    </Badge>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>

        {/* The loan figures sit UNDER the homes, folded (lane FQ3: the page opened on six empty calculator fields above the
            homes they compare). Payments stay "—" until the buyer adds their own figures — none is assumed (wave 156). */}
        <details ref={loanRef} className="rounded-lg border p-3" data-compare-loan="">
          <summary className="cursor-pointer text-sm font-medium">Compare monthly payments — add your loan figures</summary>
          <div className="space-y-2 pt-3">
            <LoanAssumptionsFields values={loan.values} set={loan.set} idPrefix="compare" />
            {paymentHint && comparison.homes.length > 0 && (
              <p className="text-xs text-muted-foreground" data-compare-payment-hint="">{paymentHint}</p>
            )}
          </div>
        </details>

        {/* Outline (lane XB, F09 task note): a filled full-width bar here out-weighed every card's own action below it. */}
        <Button variant="outline" className="w-full" onClick={getAgentTake} disabled={pending || comparison.homes.length < 2}>
          <Users className="h-4 w-4 mr-1" />{pending ? "Sending…" : "Get my agent's take on these"}
        </Button>
      </CardContent>
    </Card>
  )
}

function Row({ label, value }: { label: string; value: ReactNode }) {
  // Label over value in a narrow card; side by side once the card is 11rem wide. The value never breaks ("3 /" then "3").
  return (
    <div className="flex flex-col @[11rem]:flex-row @[11rem]:items-center @[11rem]:justify-between @[11rem]:gap-2" data-compare-row="">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-medium whitespace-nowrap">{value}</span>
    </div>
  )
}
