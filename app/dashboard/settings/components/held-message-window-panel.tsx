"use client"

// WAVE 157 (lane 157R.2 round 2, owner ruling D08 — "30 days is the initial policy default, configurable under restrictions").
// The REVIEW WINDOW of a held outbound message, set where the brokerage already decides that outbound messages wait for an approver
// (Settings → the AI-ISA "require admin approval before send" card sits directly above). One number, 7–90 days. The server action
// (app/actions/command-center.ts setHeldSendExpiryDaysAction) enforces the same approver gate and the same range, and versions the
// policy; this panel renders nothing for a seat the action refuses.

import { useEffect, useState, useTransition } from "react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Clock } from "lucide-react"
import { getHeldSendExpiryPolicyAction, setHeldSendExpiryDaysAction } from "@/app/actions/command-center"

type Policy = Extract<Awaited<ReturnType<typeof getHeldSendExpiryPolicyAction>>, { ok: true }>

export function HeldMessageWindowPanel() {
  const [policy, setPolicy] = useState<Policy | null>(null)
  const [days, setDays] = useState("")
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, startTransition] = useTransition()

  const load = async () => {
    const r = await getHeldSendExpiryPolicyAction()
    if (r.ok) { setPolicy(r); setDays(String(r.days)) } else setPolicy(null)
  }
  useEffect(() => { void load() }, [])

  if (!policy) return null
  const save = () => startTransition(async () => {
    setMsg(null)
    const r = await setHeldSendExpiryDaysAction({ days: Number(days) })
    setMsg(r.ok ? { ok: true, text: `Saved — held messages now expire after ${r.days} days.` } : { ok: false, text: r.error })
    await load()
  })
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base"><Clock className="h-4 w-4" /> Held message review window</CardTitle>
        <CardDescription>
          When a message is held for an approver and nobody approves or declines it within this many days, it expires: it is never
          sent, the expiry is recorded, and it stays in the approval queue so someone can re-draft it against the current conversation
          or dismiss it. Default {policy.defaultDays} days; any whole number from {policy.min} to {policy.max}.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-end gap-3">
          <div className="space-y-1">
            <Label htmlFor="held-window-days">Days before an unreviewed held message expires</Label>
            <Input id="held-window-days" type="number" min={policy.min} max={policy.max} step={1} value={days} onChange={(e) => setDays(e.target.value)} className="w-32" />
          </div>
          <Button size="sm" disabled={pending || Number(days) === policy.days} onClick={save}>{pending ? "Saving…" : "Save"}</Button>
        </div>
        <p className="text-xs text-muted-foreground">
          Current: {policy.days} days · policy version {policy.version === null ? "unknown (could not be read)" : policy.version === 0 ? "0 (the default, never changed)" : policy.version}
          {policy.source === "default_unreadable" ? " · the saved setting could not be read, so the default applies" : policy.source === "clamped" ? " · the saved value was outside 7–90 and is held to the nearest limit" : ""}
        </p>
        {msg && <p className={`text-xs ${msg.ok ? "text-green-700" : "text-red-600"}`}>{msg.text}</p>}
      </CardContent>
    </Card>
  )
}
