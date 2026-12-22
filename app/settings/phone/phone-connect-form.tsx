"use client"

import { useState, useTransition } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Label } from "@/components/ui/label"
import { connectPhoneAction, disconnectPhoneAction, type PhonePlatform } from "@/app/actions/phone-connect"

// TOMBSTONE (wave 159 round QZ, lane VT): the TWILIO option of this form is DELETED — it was the second Twilio credential
// form. SURVIVOR: TwilioByoCard (app/dashboard/admin/phone-settings/twilio-byo-card.tsx:37), whose row the phone path reads
// (lib/voice/twilio-tenancy.ts:64 resolveTenantTwilioCreds — every call, inbound text, number purchase and binding). The full
// reasoning is on the action's tombstone (app/actions/phone-connect.ts:21). Telnyx and Bandwidth stay: no other form takes them.
// A Twilio row saved here earlier is still listed below, and can be disconnected, never re-entered.
const PLATFORMS: Array<{ key: PhonePlatform; label: string; sidLabel: string }> = [
  { key: "telnyx", label: "Telnyx", sidLabel: "API Key" },
  { key: "bandwidth", label: "Bandwidth", sidLabel: "Account ID" },
]

export function PhoneConnectForm({ connected, scope }: { connected: Array<{ platform: string; fromNumber: string | null }>; scope?: "agent" | "brokerage" }) {
  const [platform, setPlatform] = useState<PhonePlatform>("telnyx")
  const [sid, setSid] = useState("")
  const [token, setToken] = useState("")
  const [from, setFrom] = useState("")
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()

  const current = PLATFORMS.find((p) => p.key === platform)!
  const connectedFor = connected.find((c) => c.platform === platform)
  const olderTwilio = connected.find((c) => c.platform === "twilio")

  function connect() {
    setMsg(null)
    start(async () => {
      const res = await connectPhoneAction({ platform, accountSid: sid, authToken: token, fromNumber: from })
      setMsg(res.ok ? `Connected ${current.label}. Texts now go out on this line.` : `Not connected: ${res.error}`)
    })
  }
  function disconnect(which: PhonePlatform = platform) {
    const label = which === "twilio" ? "Twilio" : current.label
    start(async () => {
      const res = await disconnectPhoneAction(which)
      setMsg(res.ok ? `Disconnected ${label}.` : `Not disconnected: ${res.error}`)
    })
  }

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm flex items-center gap-2">
          Texts
          {connectedFor && <Badge variant="default">Connected · {connectedFor.fromNumber ?? current.label}</Badge>}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        <p className="text-xs text-muted-foreground">Used for the AI assistant&apos;s texts. Every text still passes the consent and quiet-hours checks.</p>
        <p className="text-xs text-muted-foreground">
          Twilio connects in one place:{" "}
          {scope === "brokerage"
            ? <a href="/dashboard/admin/phone-settings" className="font-medium underline underline-offset-2">Phone &amp; ISA Voice → Advanced → Bring your own Twilio</a>
            : <>Phone &amp; ISA Voice, set up by a brokerage admin</>}
          .
        </p>
        {olderTwilio && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded border p-2 text-xs">
            <span>An older Twilio connection is saved here{olderTwilio.fromNumber ? ` (texts from ${olderTwilio.fromNumber})` : ""}. It can be disconnected, not changed.</span>
            <Button size="sm" variant="outline" disabled={pending} onClick={() => disconnect("twilio")}>Disconnect Twilio</Button>
          </div>
        )}
        <div className="space-y-1">
          <Label htmlFor="pc-provider" className="text-xs">Phone provider</Label>
          <select
            id="pc-provider"
            className="w-full border rounded-md px-2 py-1.5 text-sm bg-background"
            value={platform}
            onChange={(e) => setPlatform(e.target.value as PhonePlatform)}
          >
            {PLATFORMS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="pc-sid" className="text-xs">{current.label} {current.sidLabel}</Label>
          <Input id="pc-sid" value={sid} onChange={(e) => setSid(e.target.value)} autoComplete="off" />
        </div>
        <div className="space-y-1">
          <Label htmlFor="pc-token" className="text-xs">{current.label} auth token</Label>
          <Input id="pc-token" type="password" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" />
        </div>
        <div className="space-y-1">
          <Label htmlFor="pc-from" className="text-xs">Number to text from</Label>
          <Input id="pc-from" placeholder="+15551234567" value={from} onChange={(e) => setFrom(e.target.value)} inputMode="tel" />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={pending} onClick={connect}>{connectedFor ? "Update" : "Connect"}</Button>
          {connectedFor && <Button size="sm" variant="outline" disabled={pending} onClick={() => disconnect()}>Disconnect</Button>}
        </div>
        {msg && <div className="text-sm text-muted-foreground">{msg}</div>}
      </CardContent>
    </Card>
  )
}
