"use client"

/** The agent records a fact about the seller's marriage or title (wave 160, pilot A). Used by the send screen and the held offer. */
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { attestSpouseJoinderAction } from "@/app/actions/listings-kernel"
import { SPOUSE_JOINDER_FACTS, SPOUSAL_JOINDER_STATES } from "@/lib/compliance/signature-completeness"

const FIELD = "w-full min-h-11 rounded-md border bg-background p-2 text-sm"

export function SpouseJoinderAttest({ listingId, stateCode, onDone }: { listingId: string; stateCode: string; onDone?: () => void }) {
  const rule = SPOUSAL_JOINDER_STATES[stateCode.trim().toUpperCase()]
  // dower states take no fact that removes dower; the two marital statuses stay
  const facts = Object.entries(SPOUSE_JOINDER_FACTS).filter(([key, f]) => !rule || key === "married" || f.triggers.includes(rule.trigger))
  const [fact, setFact] = useState("")
  const [statedBy, setStatedBy] = useState("")
  const [spouseName, setSpouseName] = useState("")
  const [spouseEmail, setSpouseEmail] = useState("")
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  async function record() {
    setBusy(true)
    const r = await attestSpouseJoinderAction({ listingId, fact, statedBy, spouseName, spouseEmail })
    setBusy(false)
    if (!r.success) setFailed(r.error ?? "That was not recorded.")
    else if (onDone) onDone()
    else window.location.reload()
  }
  return (
    <div className="mb-4 space-y-2 rounded-lg border p-3">
      <label className="block text-sm font-medium" htmlFor="spouse-joinder-fact">What the seller told you</label>
      <select id="spouse-joinder-fact" className={FIELD} value={fact} onChange={(e) => setFact(e.target.value)}>
        <option value="">Choose the fact</option>
        {facts.map(([key, f]) => <option key={key} value={key}>{f.label}</option>)}
      </select>
      {fact === "married" && (
        <>
          <input aria-label="Spouse's full name" placeholder="Spouse's full name" className={FIELD} value={spouseName} onChange={(e) => setSpouseName(e.target.value)} />
          <input aria-label="Spouse's email" type="email" placeholder="Spouse's email" className={FIELD} value={spouseEmail} onChange={(e) => setSpouseEmail(e.target.value)} />
        </>
      )}
      <input aria-label="Who stated this fact" placeholder="Who stated it (blank means the seller)" className={FIELD} value={statedBy} onChange={(e) => setStatedBy(e.target.value)} />
      {rule && !rule.verified && <p className="text-xs">Rule not yet confirmed by counsel.</p>}
      <Button variant="outline" className="min-h-11" disabled={!fact || busy} onClick={record}>Record what the seller told me</Button>
      {failed && <p className="text-xs text-destructive">{failed}</p>}
    </div>
  )
}
