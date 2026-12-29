"use client"

// app/components/calculators/LoanAssumptionsFields.tsx — the buyer's OWN loan figures (wave 156, lane 156H, round 2).
// One small form shared by every portal / public payment card that used to fill these from AFFORDABILITY_DEFAULTS. Blank stays
// blank: lib/calculators/buyer-payment.ts buyerPaymentFor answers "Enter a value" for whatever is missing.

import { useState } from "react"
import type { LoanAssumptionInputs } from "@/lib/calculators/buyer-payment"

const FIELDS: Array<{ key: keyof LoanAssumptionInputs; label: string; placeholder: string }> = [
  { key: "downPaymentPct", label: "Down payment (%)", placeholder: "your plan" },
  // Lane FQ3: "your lender's quote" was cut to "your lender's quo" in the two-column grid at 360 and 390.
  { key: "ratePct", label: "Interest rate (%)", placeholder: "lender's rate" },
  { key: "termYears", label: "Loan term (years)", placeholder: "e.g. 30" },
  { key: "propertyTaxRatePct", label: "Property-tax rate (%/yr)", placeholder: "your county's" },
  { key: "annualInsurance", label: "Insurance ($/yr)", placeholder: "from a quote" },
  { key: "hoaMonthly", label: "HOA ($/mo, optional)", placeholder: "0 if none" },
]

/**
 * The engine's input keys for a buyer payment (lib/calculators/engine.ts buyer_payment, reached through buyerPaymentFor),
 * each mapped to the field of THIS form the buyer types it into. buyerPaymentFor turns the buyer's down-payment PERCENT into
 * dollars before the engine sees it, so the engine's own label for that input is "Down payment ($)" — beside a field
 * labelled "Down payment (%)". A hint under this form names this form's fields, never the engine's.
 */
const ENGINE_KEY_TO_FIELD: Record<string, keyof LoanAssumptionInputs> = {
  downPayment: "downPaymentPct", downPaymentPct: "downPaymentPct",
  ratePct: "ratePct", termYears: "termYears",
  property_tax: "propertyTaxRatePct", propertyTaxRatePct: "propertyTaxRatePct", annualPropertyTax: "propertyTaxRatePct",
  annualInsurance: "annualInsurance", hoaMonthly: "hoaMonthly",
}

/**
 * PURE. One plain sentence for what this form still needs before a payment can be shown, in the form's OWN labels (units
 * included), or null when nothing is missing. WAVE 159 round QZ (lane FE, measured on the running app): the compare card
 * printed "To compare monthly payments: Enter a value: Down payment ($); Enter a value: …" — "Enter a value" five times, and
 * a dollar unit under a percent field. A need the form has no field for (a refusal on the price) keeps the engine's words.
 */
export function loanAssumptionsHint(
  outcome: { ok: boolean; missing?: Array<{ key: string; message: string }>; refused?: Array<{ key: string; label: string; reason: string }> },
  purpose = "see each home's monthly payment",
): string | null {
  if (outcome.ok) return null
  const labelOf = (key: string) => {
    const field = ENGINE_KEY_TO_FIELD[key]
    return field ? FIELDS.find((f) => f.key === field)?.label ?? null : null
  }
  const toFill: string[] = []
  const other: string[] = []
  for (const m of outcome.missing ?? []) {
    const label = labelOf(m.key)
    if (label) { if (!toFill.includes(label)) toFill.push(label) } else other.push(m.message)
  }
  const fixes = (outcome.refused ?? []).map((r) => `${labelOf(r.key) ?? r.label} ${r.reason}`)
  const parts: string[] = []
  if (toFill.length) {
    const list = toFill.length === 1 ? toFill[0] : `${toFill.slice(0, -1).join(", ")} and ${toFill[toFill.length - 1]}`
    parts.push(`Fill in ${list} above to ${purpose}.`)
  }
  for (const f of fixes) parts.push(`${f}.`)
  for (const o of other) parts.push(o.endsWith(".") ? o : `${o}.`)
  return parts.length ? parts.join(" ") : null
}

export function useLoanAssumptions(initial: LoanAssumptionInputs = {}) {
  const [values, setValues] = useState<LoanAssumptionInputs>(initial)
  return { values, set: (k: keyof LoanAssumptionInputs, v: string) => setValues((p) => ({ ...p, [k]: v })) }
}

export function LoanAssumptionsFields({ values, set, hideTax, idPrefix }: { values: LoanAssumptionInputs; set: (k: keyof LoanAssumptionInputs, v: string) => void; hideTax?: boolean; idPrefix: string }) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {FIELDS.filter((f) => !(hideTax && f.key === "propertyTaxRatePct")).map((f) => (
        // READABLE (wave 159 round QZ, lane XF): the field wore the card's hairline border (--border, ~1.2:1 on white) and the
        // browser's half-opacity placeholder, so on a listing page the six boxes and their hints read as faint outlines. The
        // field now wears THE INPUT's border and placeholder, as app/components/ui/input.tsx does; the label is the foreground.
        <label key={f.key} htmlFor={`${idPrefix}-${f.key}`} className="space-y-1 text-xs">
          <span className="block font-medium text-foreground/80">{f.label}</span>
          <input id={`${idPrefix}-${f.key}`} inputMode="decimal" className="h-11 sm:h-9 w-full rounded-md border border-input bg-background px-2 py-1 text-sm shadow-xs placeholder:text-muted-foreground" placeholder={f.placeholder}
            value={values[f.key] == null ? "" : String(values[f.key])} onChange={(e) => set(f.key, e.target.value)} />
        </label>
      ))}
    </div>
  )
}
