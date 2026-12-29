"use client"

// Phone test — gated on business registration (wave 81D). Shows, per lane the
// tenant's numbers need (10DLC for local, toll-free verification for 8xx), the
// carrier's own status, and lets a broker ring their own phone only once every
// lane is registered. A refusal names the reason; nothing is faked.

import { useEffect, useState } from "react"
import { Card, CardContent, CardHeader, CardDescription } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { PhoneCall } from "lucide-react"
import { getPhoneTestReadinessAction, placePhoneTestCallAction } from "@/app/actions/phone-test-call"

type Readiness = { ready: boolean; lanes: Array<{ lane: string; registered: boolean; statusLine: string }>; reason: string | null; outstanding?: string[]; numbers: string[] }

/** What the test still waits for, as ONE list (wave 159 round QZ, lane WE). The card said it "says what is still outstanding"
 *  and, with no number, listed only the number — not the registration approval the test also waits for. The list is the
 *  readiness rule's own (lib/voice/a2p-registration.ts assessPhoneTestReadiness `outstanding`); with none (a read that failed,
 *  or a state the rule did not word) the rule's reason is said instead, never nothing. Exported so it can be rendered alone. */
/** @proofSeam scripts/wave159-we-guard.ts (V6) renders it alone over the readiness rule's own output; production caller: PhoneTestCard (this file). */
export function PhoneTestOutstanding({ readiness }: { readiness: Readiness }) {
  const items = readiness.outstanding ?? []
  if (readiness.ready) return null
  if (items.length === 0) return readiness.reason ? <div className="text-sm text-amber-800" data-testid="phone-test-reason">{readiness.reason}</div> : null
  return (
    <div className="text-sm text-amber-900" data-testid="phone-test-outstanding">
      <p className="font-medium">Still needed before the test call:</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-5">{items.map((s) => <li key={s}>{s}</li>)}</ul>
    </div>
  )
}

export function PhoneTestCard() {
  const [readiness, setReadiness] = useState<Readiness | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [toNumber, setToNumber] = useState("")
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)

  const load = () => {
    getPhoneTestReadinessAction().then((r) => {
      if (r.ok) { setReadiness(r.readiness); setLoadError(null) } else setLoadError(r.error)
    }).catch((e) => setLoadError(e instanceof Error ? e.message : "Could not read registration status"))
  }
  useEffect(() => { load() }, [])

  const test = async () => {
    setBusy(true); setNote(null)
    const r = await placePhoneTestCallAction({ toNumber })
    if (r.ok) setNote(`Ringing ${toNumber} from ${r.fromNumber}.`)
    else { setNote(r.error); if (r.readiness) setReadiness((prev) => prev ? { ...prev, ...r.readiness! } : prev) }
    setBusy(false)
    load()
  }

  return (
    <Card>
      {/* No card title (lane SD): the step heading above it ("3 · Make a test call") is the title. */}
      <CardHeader>
        {/* Lane WG: "until then this card says what is still outstanding" described the screen to the person reading it; the list
            below says it. 14px, a darker grey. */}
        <CardDescription className="flex items-start gap-2 text-sm text-slate-700">
          <PhoneCall className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span>Rings your own phone from your business number. It opens once business texting registration is approved by the phone carriers.</span>
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {loadError && <div className="text-xs text-red-600">{loadError}</div>}
        {readiness && (
          <div className="space-y-1">
            {readiness.lanes.length === 0 && <PhoneTestOutstanding readiness={readiness} />}
            {readiness.lanes.map((l) => (
              <div key={l.lane} className="flex items-start gap-2 text-xs">
                <span className={`shrink-0 rounded px-2 py-0.5 ${l.registered ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>{l.lane === "10dlc" ? "Local numbers" : "Toll-free"}</span>
                <span className="text-muted-foreground">{l.statusLine}</span>
              </div>
            ))}
            {readiness.numbers.length > 0 && <div className="text-xs text-muted-foreground">Active numbers: {readiness.numbers.join(", ")}</div>}
          </div>
        )}
        <div className="flex flex-wrap gap-2 items-end">
          <div className="w-full space-y-1 sm:w-64">
            <Label htmlFor="phone-test-to" className="text-xs">Your mobile number</Label>
            <Input id="phone-test-to" inputMode="tel" placeholder="+1 512 555 0100" value={toNumber} onChange={(e) => setToNumber(e.target.value)} disabled={busy} />
          </div>
          <Button size="sm" onClick={test} disabled={busy || !readiness?.ready || toNumber.replace(/\D/g, "").length < 10}>
            {busy ? "Dialing…" : "Ring my phone"}
          </Button>
          {/* The reason is printed once: above when no lane is listed yet, here when lanes are listed but not all registered. */}
          {readiness && !readiness.ready && readiness.lanes.length > 0 && <span className="text-xs text-amber-700">{readiness.reason}</span>}
        </div>
        {note && <div className="text-xs text-muted-foreground">{note}</div>}
      </CardContent>
    </Card>
  )
}
