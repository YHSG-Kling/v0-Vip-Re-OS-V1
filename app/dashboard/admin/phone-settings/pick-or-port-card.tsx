"use client"

/**
 * PICK OR PORT (wave 83D — owner: "the person picks a number or ports and auto
 * business listing approval.").
 *
 * One choice, two paths, one outcome:
 *   PICK — a new LOCAL number near the office. The picker already exists (the
 *          number search in phone-settings-client.tsx, wave 82D); it now opens
 *          INLINE here as `pickPanel` (wave 159 round QZ, lane SD). The step had
 *          two number cards — this one and a separate "Add a Number" card — and
 *          three controls for one action (Pick a local number, "Go to the number
 *          search below", Find local numbers). TOMBSTONE: the scroll-to button
 *          and the second card are gone; SURVIVOR: this card, whose Pick path is
 *          the search itself. The search code is still the client's (its state
 *          and purchase flow are unchanged); no second picker was drawn.
 *   PORT — keep the number clients already call. Twilio's Porting API files the
 *          request; Twilio e-mails the Letter of Authorization to the person
 *          who signs; an hourly check follows the port and connects the number
 *          to the AI line the moment it completes.
 * Either way, business registration (A2P 10DLC) files itself once the business
 * profile is complete, and the phone test unlocks on carrier approval.
 * Every refusal from the server is shown as written — never "done" when it wasn't.
 */

import { useEffect, useState, useTransition, type ReactNode } from "react"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { MapPin, Loader2, AlertTriangle, CheckCircle2 } from "lucide-react"
import { getPortInStatusAction, submitPortInAction, checkPortabilityAction, type PortInStatusView } from "@/app/actions/phone-port-in"
import type { PortInRegistrationPrefill } from "@/lib/voice/number-port-in"

export interface PickOrPortAgentOption { agentId: string; name: string }

const PHASE_TONE: Record<string, string> = {
  completed: "border-green-200 bg-green-50 text-green-700",
  landing: "border-green-200 bg-green-50 text-green-700",
  action_required: "border-red-200 bg-red-50 text-red-700",
  canceled: "border-muted text-muted-foreground",
  waiting_for_signature: "border-amber-200 bg-amber-50 text-amber-800",
}

export function PickOrPortCard({ agents, pickPanel = null }: { agents: PickOrPortAgentOption[]; pickPanel?: ReactNode }) {
  const [mode, setMode] = useState<"pick" | "port">("pick")
  const [ports, setPorts] = useState<PortInStatusView[]>([])
  const [defaultDate, setDefaultDate] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [missing, setMissing] = useState<string[]>([])
  const [ok, setOk] = useState<string | null>(null)
  const [pinNumbers, setPinNumbers] = useState<string[]>([])
  // Wave 84D: LOA details pulled from Settings → Branding → Business
  // registration; the form shows them as defaults and the server fills any
  // left blank from the same record — the person types only what differs.
  const [prefill, setPrefill] = useState<Partial<PortInRegistrationPrefill>>({})
  const [isPending, startTransition] = useTransition()

  useEffect(() => {
    getPortInStatusAction().then((r) => {
      if (r.ok) { setPorts(r.ports); setDefaultDate(r.defaultTargetDate); setPrefill(r.prefill ?? {}); if (r.ports.length) setMode("port") }
    }).catch(() => {})
  }, [])

  function checkPortable(raw: string) {
    const phoneNumbers = raw.split(/[\s,;]+/).filter(Boolean)
    if (!phoneNumbers.length) return
    startTransition(async () => {
      const r = await checkPortabilityAction({ phoneNumbers }).catch(() => ({ ok: false as const, error: "Could not reach the server" }))
      if (!r.ok) { setError(r.error); return }
      setError(null)
      const blocked = r.verdicts.filter((v) => !v.portable)
      setMissing(blocked.map((v) => `${v.phoneNumber} cannot be ported${v.notPortableReason ? `: ${v.notPortableReason}` : ""}`))
      setPinNumbers(r.verdicts.filter((v) => v.pinAndAccountNumberRequired).map((v) => v.phoneNumber))
    })
  }

  function submit(form: HTMLFormElement) {
    setError(null); setOk(null); setMissing([])
    const fd = new FormData(form)
    startTransition(async () => {
      const r = await submitPortInAction(fd).catch(() => ({ ok: false as const, error: "Could not reach the server" }))
      if (!r.ok) { setError(r.error); setMissing((r as { missing?: string[] }).missing ?? []); return }
      setOk(`${r.port.headline} ${r.port.nextStep}`)
      setPorts((p) => [r.port, ...p.filter((x) => x.sid !== r.port.sid)])
      form.reset()
    })
  }

  return (
    <Card>
      {/* TOMBSTONE (wave 159 round QZ, lane WA): the card's own title ("Your business number — pick one or bring yours") and its
          paragraph repeated step 1's heading and hint, and the paragraph promised "we register your business with the carriers
          automatically" with no word of the business details the filing needs. SURVIVOR: step 1's heading and hint at
          app/dashboard/admin/phone-settings/phone-settings-client.tsx:443 (StepHeading n={1}), which says when registration files —
          the same rule as step 2's card. */}
      <CardContent className="space-y-3 text-sm">
        {/* A SEGMENTED CHOICE, NOT TWO BUTTONS (wave 159 round QZ, lane WE). The selected path was drawn as a filled primary
            Button — the same look as "Find local numbers" under it — so the card seemed to hold two primary actions. The two
            paths are now one two-part switch: the selected half is marked (aria-pressed, a white raised segment), and the only
            filled button in the panel is the action itself. Porting stays the second path.
            STACKED BELOW sm (lane WG): at 390 the two halves wrapped onto two cramped lines; each is now a full-width 44px row, and
            side by side from sm up. The unselected half is slate-800 on the tray, not a faded label. */}
        <div className="flex w-full flex-col gap-0.5 rounded-md border border-slate-400 bg-slate-100 p-0.5 sm:inline-flex sm:w-auto sm:flex-row" role="group" aria-label="How to get the number" data-testid="pick-or-port-switch">
          {(["pick", "port"] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              onClick={() => setMode(m)}
              className={`min-h-11 rounded px-4 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-vip-blue ${mode === m ? "bg-white text-vip-midnight shadow-sm ring-1 ring-vip-midnight" : "text-slate-800 hover:bg-white/60 hover:text-slate-900"}`}
            >
              {m === "pick" ? "Pick a local number" : "Port my number instead"}
            </button>
          ))}
        </div>

        {mode === "pick" && (
          <div className="rounded border p-3 space-y-3">
            {/* shrink-0: at 390 px the pin was squeezed to a dot beside the long sentence. */}
            <p className="flex items-start gap-1.5 text-sm text-slate-700"><MapPin className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
              <span>We search your own area code first, then the numbers nearest your office (by distance), then your city and state.
              Toll-free is optional and off by default.</span>
            </p>
            {pickPanel}
          </div>
        )}

        {mode === "port" && (
          <form key={JSON.stringify(prefill)} className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); submit(e.currentTarget) }}>
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="port-numbers" className="text-xs">Number(s) to port — local or mobile (toll-free ports go through Twilio support)</Label>
              <Input id="port-numbers" name="phoneNumbers" placeholder="+15125551234, +15125559876" onBlur={(e) => checkPortable(e.target.value)} autoComplete="off" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="port-customer" className="text-xs">Account holder (exactly as your carrier has it)</Label>
              <Input id="port-customer" name="customerName" autoComplete="organization" defaultValue={prefill.customerName ?? ""} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="port-type" className="text-xs">Account type</Label>
              <select id="port-type" name="customerType" className="w-full rounded border px-2 py-2 text-sm bg-background" defaultValue="Business">
                <option value="Business">Business</option>
                <option value="Individual">Individual</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="port-acct" className="text-xs">Carrier account number {pinNumbers.length ? "(required)" : "(if you have it)"}</Label>
              <Input id="port-acct" name="accountNumber" autoComplete="off" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="port-btn" className="text-xs">Account phone number (billing telephone)</Label>
              <Input id="port-btn" name="accountTelephoneNumber" autoComplete="off" />
            </div>
            {pinNumbers.map((n) => (
              <div key={n} className="space-y-1">
                <Label htmlFor={`pin-${n}`} className="text-xs">Port-out PIN for {n} (from your current carrier)</Label>
                <Input id={`pin-${n}`} name={`pin:${n}`} autoComplete="off" />
              </div>
            ))}
            <div className="space-y-1">
              <Label htmlFor="port-rep" className="text-xs">Who signs the authorization</Label>
              <Input id="port-rep" name="authorizedRepresentative" autoComplete="name" defaultValue={prefill.authorizedRepresentative ?? ""} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="port-rep-email" className="text-xs">Their e-mail (the LOA is sent here)</Label>
              <Input id="port-rep-email" name="authorizedRepresentativeEmail" type="email" autoComplete="email" defaultValue={prefill.authorizedRepresentativeEmail ?? ""} />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="port-street" className="text-xs">Service address (as on the carrier bill)</Label>
              <Input id="port-street" name="street" autoComplete="address-line1" defaultValue={prefill.street ?? ""} />
            </div>
            <Input name="street2" placeholder="Suite / floor (optional)" autoComplete="address-line2" defaultValue={prefill.street2 ?? ""} />
            <Input name="city" placeholder="City" autoComplete="address-level2" defaultValue={prefill.city ?? ""} />
            <Input name="state" placeholder="State" autoComplete="address-level1" defaultValue={prefill.state ?? ""} />
            <Input name="zip" placeholder="ZIP" autoComplete="postal-code" defaultValue={prefill.zip ?? ""} />
            {Object.keys(prefill).length > 0 && (
              <p className="sm:col-span-2 text-[11px] text-muted-foreground">Pre-filled from Settings → Branding → Business registration — change anything your carrier bill shows differently.</p>
            )}
            <div className="space-y-1">
              <Label htmlFor="port-date" className="text-xs">Target port date (at least 7 days out)</Label>
              <Input id="port-date" name="targetPortInDate" type="date" defaultValue={defaultDate} />
            </div>
            {agents.length > 0 && (
              <div className="space-y-1">
                <Label htmlFor="port-agent" className="text-xs">Lands on (optional)</Label>
                <select id="port-agent" name="agentId" className="w-full rounded border px-2 py-2 text-sm bg-background" defaultValue="">
                  <option value="">The brokerage (office line)</option>
                  {agents.map((a) => <option key={a.agentId} value={a.agentId}>{a.name}</option>)}
                </select>
              </div>
            )}
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="port-bill" className="text-xs">Recent phone bill (PDF or image, last 30 days, ≤10 MB)</Label>
              <Input id="port-bill" name="utilityBill" type="file" accept="application/pdf,image/*" />
            </div>
            <div className="sm:col-span-2">
              <Button size="sm" type="submit" disabled={isPending}>
                {isPending ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Filing…</> : "Request the port"}
              </Button>
            </div>
          </form>
        )}

        {(error || missing.length > 0) && (
          <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded p-2 space-y-1">
            {error && <p className="flex items-start gap-2"><AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />{error}</p>}
            {missing.length > 0 && <ul className="list-disc ml-5">{missing.map((m) => <li key={m}>{m}</li>)}</ul>}
          </div>
        )}
        {ok && <p className="flex items-start gap-2 text-xs text-green-700"><CheckCircle2 className="h-3.5 w-3.5 shrink-0 mt-0.5" />{ok}</p>}

        {ports.length > 0 && (
          <div className="divide-y rounded-md border">
            {ports.map((p) => (
              <div key={p.sid} className="p-2.5 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge variant="outline" className={PHASE_TONE[p.phase] ?? ""}>{p.phase.replace(/_/g, " ")}</Badge>
                  <span className="text-xs font-medium">{p.numbers.map((n) => n.phone).join(", ")}</span>
                  {p.targetDate && <span className="text-[10px] text-muted-foreground">target {p.targetDate}</span>}
                </div>
                <p className="text-xs">{p.headline}</p>
                <p className="text-xs text-muted-foreground">Next: {p.nextStep}</p>
                {p.signatureUrl && p.phase === "waiting_for_signature" && (
                  <a className="text-xs underline" href={p.signatureUrl} target="_blank" rel="noreferrer">Open the authorization to sign</a>
                )}
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
