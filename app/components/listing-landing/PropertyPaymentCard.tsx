"use client"

// Wave 82 lane A — the listing landing page's payment estimate, computed from THIS property's
// public facts (county tax bill, HOA dues) through app/actions/calculators.ts::
// calculatePropertyPayment. Runs on the visitor's click, never on page render, so a page view
// never spends a metered property-record read.
// Wave 156 (156H round 2): the visitor's OWN loan figures (no prefilled 20% / 6.5%), the ONE engine's result, its assumptions.

import { useState } from "react"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Calculator, Loader2 } from "lucide-react"
import { calculatePropertyPayment } from "@/app/actions/calculators"
import { LoanAssumptionsFields, loanAssumptionsHint, useLoanAssumptions } from "@/app/components/calculators/LoanAssumptionsFields"

type PaymentResult = Awaited<ReturnType<typeof calculatePropertyPayment>>

const usd = (n: number) => `$${Math.round(n).toLocaleString()}`

/** What the page read as ON FILE for this home before any click — the stored facts the card's own "Calculate" would find
 *  (app/listings/[listingId]/page.tsx paymentFactsOnFile, the same door with STORED_FACTS_ONLY). */
export interface PaymentFactsOnFile {
  listPrice: number | null
  annualPropertyTax: number | null
  propertyTaxYear: number | null
  hoaMonthly: number | null
}

/**
 * THE INTRO SAYS WHAT IS TRUE FOR THIS HOME (wave 159 round QZ, lane WB). It said the card used "its property-tax bill and HOA
 * dues where they are already on file; the loan figures are yours", then asked for a tax rate and HOA dues without saying
 * whether either was on file. The rule is the server's (app/actions/calculators.ts calculatePropertyPayment → buyerPaymentFor):
 * a tax bill on file REPLACES the rate (so the rate field is not asked for), HOA dues on file are used only while the HOA field
 * is left blank, and the loan figures and insurance are always the visitor's. Not read (null) → no claim either way.
 */
function introFor(f: PaymentFactsOnFile | null | undefined): string {
  if (!f) return "Enter your loan figures and insurance. When you calculate, this home's property-tax bill and HOA dues are used if they are on file; if not, the estimate asks for your county's tax rate."
  const tax = typeof f.annualPropertyTax === "number" && f.annualPropertyTax > 0 ? f.annualPropertyTax : null
  const hoa = typeof f.hoaMonthly === "number" && f.hoaMonthly > 0 ? f.hoaMonthly : null
  const used = [
    f.listPrice ? `this home's list price, ${usd(f.listPrice)}` : null,
    tax !== null ? `its ${f.propertyTaxYear ?? "latest"} county tax bill on file (${usd(tax)} a year)` : null,
    hoa !== null ? `its HOA dues on file (${usd(hoa)} a month) unless you enter your own` : null,
  ].filter((x): x is string => !!x)
  const lead = used.length ? `Uses ${used.length === 1 ? used[0] : `${used.slice(0, -1).join(", ")} and ${used[used.length - 1]}`}. ` : ""
  const missing = tax === null && hoa === null ? "No property-tax bill or HOA dues are on file for this home, so enter your county's tax rate and any HOA dues"
    : tax === null ? "No property-tax bill is on file for this home, so enter your county's tax rate"
    : hoa === null ? "No HOA dues are on file for this home, so enter any it has"
    : "Enter"
  return `${lead}${missing}${missing === "Enter" ? " your loan figures and insurance." : " with your loan figures and insurance."}`
}

export function PropertyPaymentCard({ listingSlug, onFile }: { listingSlug: string; onFile?: PaymentFactsOnFile | null }) {
  const loan = useLoanAssumptions()
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState<PaymentResult | null>(null)

  async function run() {
    setLoading(true)
    try {
      setResult(await calculatePropertyPayment({ listingSlug, loan: loan.values }))
    } finally {
      setLoading(false)
    }
  }

  const o = result && result.success ? result.outcome : null
  // A bill on file replaces the rate (buyerPaymentFor), so the rate field is not asked for; the intro has already said whether
  // a bill is on file, so the after-click line below repeats it only when the intro could not say.
  const taxOnFile = typeof onFile?.annualPropertyTax === "number" && onFile.annualPropertyTax > 0
  const introSaidNoBill = !!onFile && !taxOnFile
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Calculator className="h-5 w-5" /> Estimate your monthly payment</CardTitle>
        <CardDescription data-payment-on-file={onFile ? "read" : "unread"}>{introFor(onFile)}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <LoanAssumptionsFields values={loan.values} set={loan.set} idPrefix={`pp-${listingSlug}`} hideTax={taxOnFile} />
        <Button onClick={run} disabled={loading} variant="outline" className="w-full h-11 sm:h-9">
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Calculate"}
        </Button>
        {result && !result.success && <p className="text-sm text-destructive">{result.error}</p>}
        {/* WAVE 159 QZ (lane FL): the hint names THIS form's fields and units. calculatorNeeds printed the engine's
            "Enter a value: Down payment ($)" under the field labelled "Down payment (%)" — buyerPaymentFor turns the
            percent into dollars before the engine sees it. One wording with every other card that mounts this form. */}
        {result?.success && !result.facts?.annualPropertyTax && !introSaidNoBill && (
          <p className="text-sm text-muted-foreground">No property-tax bill is on file for this home, so enter a tax rate above (the county tax office publishes it).</p>
        )}
        {o && !o.ok && <p className="text-sm text-muted-foreground">{loanAssumptionsHint(o, "see this home's monthly payment")}</p>}
        {o && o.ok && (
          <div className="space-y-2 text-sm">
            <p className="text-2xl font-semibold">{usd(Number(o.outputs.monthlyTotal))}<span className="text-sm font-normal text-muted-foreground"> / month</span></p>
            <ul className="space-y-1 text-muted-foreground">
              {o.lines.filter((l) => l.amount > 0).map((l) => <li key={l.key}>{l.label}: {usd(l.amount)}</li>)}
            </ul>
            <ul className="space-y-1 text-xs text-muted-foreground">
              {o.assumptions.map((a) => <li key={a.key}>{a.label}: {a.display} ({a.basis.replace(/_/g, " ")}{a.source ? ` — ${a.source.citation}` : ""})</li>)}
            </ul>
            {o.notes.map((n) => <p key={n} className="text-xs text-muted-foreground">{n}</p>)}
            {o.disclaimers.map((d) => <p key={d} className="text-xs text-muted-foreground">{d}</p>)}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
