"use client"

// THE DEAL DETAIL EDITOR (wave 157, lane 157O.3 — owner D26 "finish the deal detail editor as a real product door"). The UI half
// of app/actions/transactions.ts updateTransaction, which was the only door that corrects a deal's own descriptive details and had
// no caller. Only the fields that door admits are offered (property address / city / state / zip, client name); status, closing
// date, commission, contract date and the agent each keep their own governed door and are never sent from here. The server
// decides who may edit (the deal desk, the session's tenant) and leaves the receipt (transaction.details.update) and the timeline
// entry; this control only sends what CHANGED, shows the server's refusal verbatim, and keeps the draft so the person can retry.
import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { updateTransaction } from "@/app/actions/transactions"

type Details = {
  property_address: string
  property_city: string | null
  property_state: string | null
  property_zip: string | null
  client_name: string | null
}
const FIELDS: Array<[keyof Details, string]> = [
  ["property_address", "Property address"],
  ["property_city", "City"],
  ["property_state", "State"],
  ["property_zip", "ZIP"],
  ["client_name", "Client name"],
]

export function DealDetailsEditor({ transactionId, details }: { transactionId: string; details: Details }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)

  const start = () => {
    setDraft(Object.fromEntries(FIELDS.map(([k]) => [k, (details[k] ?? "") as string])))
    setError(null)
    setSaved(null)
    setOpen(true)
  }

  const save = () => {
    const changes: Record<string, string> = {}
    for (const [k] of FIELDS) {
      const next = (draft[k] ?? "").trim()
      if (next !== ((details[k] ?? "") as string).trim()) changes[k] = next
    }
    if (Object.keys(changes).length === 0) { setOpen(false); return }
    if (changes.property_address === "") { setError("The property address cannot be empty."); return }
    setError(null)
    startTransition(async () => {
      const result = await updateTransaction(transactionId, changes as Parameters<typeof updateTransaction>[1])
      if (!result?.success) {
        setError(result?.error ?? "The deal details were not saved.")
        return
      }
      setSaved(`Saved: ${Object.keys(changes).map((k) => FIELDS.find(([f]) => f === k)?.[1] ?? k).join(", ")}.`)
      setOpen(false)
      router.refresh()
    })
  }

  if (!open) {
    return (
      <span className="inline-flex items-center gap-2">
        <button type="button" onClick={start} className="text-xs underline text-muted-foreground">Edit deal details</button>
        {saved ? <span className="text-xs text-green-700">{saved}</span> : null}
      </span>
    )
  }

  return (
    <div className="mt-2 space-y-2 rounded-md border p-3 text-xs">
      <div className="grid grid-cols-2 gap-2">
        {FIELDS.map(([k, label]) => (
          <label key={k} className="flex flex-col gap-0.5">
            <span className="text-muted-foreground">{label}</span>
            <input value={draft[k] ?? ""} onChange={(e) => setDraft((d) => ({ ...d, [k]: e.target.value }))} className="rounded border px-1.5 py-0.5" />
          </label>
        ))}
      </div>
      <p className="text-muted-foreground">Status, closing date, commission and the agent change through their own controls on this page.</p>
      <div className="flex items-center gap-2">
        <button type="button" disabled={pending} onClick={save} className="rounded bg-primary px-2 py-1 text-primary-foreground disabled:opacity-50">
          {pending ? "Saving…" : "Save details"}
        </button>
        <button type="button" disabled={pending} onClick={() => setOpen(false)} className="underline text-muted-foreground">Cancel</button>
      </div>
      {error ? <p className="text-destructive">{error}</p> : null}
    </div>
  )
}
