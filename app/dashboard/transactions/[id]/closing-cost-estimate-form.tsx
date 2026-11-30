"use client"

// The deal page's DETERMINISTIC closing-cost estimate control (wave 157, lane 157O.3) — the UI half of
// app/actions/transactions/closing-cost-estimate.ts saveClosingCostEstimateAction, the survivor of the retired model-authored
// generateCostBreakdown. Every figure here is the person's own (from their quotes / Loan Estimate) or the deal's recorded
// price; a blank line is "not included", never a default. The server's refusal is shown verbatim, and the entered figures stay
// in the form so the person can fix the one that is missing and save again (recovery is a re-run: it replaces only the open
// estimate lines, never an actual already recorded).
import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { saveClosingCostEstimateAction } from "@/app/actions/transactions/closing-cost-estimate"

const LINES = [
  ["lenderFees", "Lender fees"],
  ["titleInsurance", "Title insurance"],
  ["settlementFees", "Escrow / settlement / attorney"],
  ["recordingFees", "Recording fees"],
  ["prepaidsEscrows", "Prepaids & escrows"],
  ["inspections", "Inspections & appraisal"],
  ["otherCosts", "Other costs"],
  ["transferTaxAmount", "Transfer tax (your figure)"],
] as const

export function ClosingCostEstimateForm({ transactionId, defaultSide, recordedPrice }: { transactionId: string; defaultSide: "buyer" | "seller"; recordedPrice: number | null }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [open, setOpen] = useState(false)
  const [side, setSide] = useState<"buyer" | "seller">(defaultSide)
  const [scenarioPrice, setScenarioPrice] = useState("")
  const [values, setValues] = useState<Record<string, string>>({})
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const num = (s: string | undefined) => {
    const t = (s ?? "").trim()
    if (t === "") return null
    const n = Number(t)
    return Number.isFinite(n) && n >= 0 ? n : NaN
  }

  const save = () => {
    setMessage(null)
    setError(null)
    const payload: Record<string, number | null> = {}
    for (const [k] of LINES) {
      const n = num(values[k])
      if (Number.isNaN(n)) { setError("Every figure must be a number of 0 or more."); return }
      payload[k] = n
    }
    const sp = num(scenarioPrice)
    if (Number.isNaN(sp)) { setError("The scenario price must be a number."); return }
    startTransition(async () => {
      const r = await saveClosingCostEstimateAction({ transactionId, side, scenarioPrice: sp, ...payload })
      if (!r.ok) { setError(r.error); return }
      setMessage(`Estimate saved — ${r.written} line${r.written === 1 ? "" : "s"}, $${r.total.toLocaleString(undefined, { maximumFractionDigits: 0 })} (${r.priceBasis === "scenario" ? "scenario price" : "the deal's recorded price"}).`)
      router.refresh()
    })
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="text-xs underline text-muted-foreground">
        Estimate closing costs from your quotes
      </button>
    )
  }

  return (
    <div className="space-y-2 rounded-md border p-3 text-xs">
      <p className="text-muted-foreground">
        Enter the figures you have from quotes or the Loan Estimate. Blank lines are left out — nothing is assumed.
        {recordedPrice ? ` The deal's recorded price ($${recordedPrice.toLocaleString()}) is used unless you enter a scenario price.` : " This deal has no recorded price — enter a scenario price."}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1">
          Side
          <select value={side} onChange={(e) => setSide(e.target.value as "buyer" | "seller")} className="rounded border px-1 py-0.5">
            <option value="buyer">buyer</option>
            <option value="seller">seller</option>
          </select>
        </label>
        <label className="flex items-center gap-1">
          Scenario price
          <input type="number" min={0} value={scenarioPrice} onChange={(e) => setScenarioPrice(e.target.value)} className="w-28 rounded border px-1 py-0.5" placeholder="optional" />
        </label>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {LINES.map(([k, label]) => (
          <label key={k} className="flex items-center justify-between gap-2">
            <span>{label}</span>
            <input type="number" min={0} value={values[k] ?? ""} onChange={(e) => setValues((v) => ({ ...v, [k]: e.target.value }))} className="w-24 rounded border px-1 py-0.5" />
          </label>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <button type="button" disabled={pending} onClick={save} className="rounded bg-primary px-2 py-1 text-primary-foreground disabled:opacity-50">
          {pending ? "Saving…" : "Save estimate"}
        </button>
        <button type="button" disabled={pending} onClick={() => setOpen(false)} className="underline text-muted-foreground">Close</button>
      </div>
      {message ? <p className="text-green-700">{message}</p> : null}
      {error ? <p className="text-destructive">{error}</p> : null}
    </div>
  )
}
