"use client"

import { useState, useTransition } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Label } from "@/components/ui/label"
import { connectPhoneAction, disconnectPhoneAction, type PhonePlatform } from "@/app/actions/phone-connect"

const PLATFORMS: Array<{ key: PhonePlatform; label: string; sidLabel: string }> = [
  { key: "twilio", label: "Twilio", sidLabel: "Account SID" },
  { key: "telnyx", label: "Telnyx", sidLabel: "API Key" },
  { key: "bandwidth", label: "Bandwidth", sidLabel: "Account ID" },
]

export function PhoneConnectForm({ connected }: { connected: Array<{ platform: string; fromNumber: string | null }> }) {
  const [platform, setPlatform] = useState<PhonePlatform>("twilio")
  const [sid, setSid] = useState("")
  const [token, setToken] = useState("")
  const [from, setFrom] = useState("")
  const [msg, setMsg] = useState<string | null>(null)
  const [pending, start] = useTransition()

  const current = PLATFORMS.find((p) => p.key === platform)!
  const connectedFor = connected.find((c) => c.platform === platform)

  function connect() {
    setMsg(null)
    start(async () => {
      const res = await connectPhoneAction({ platform, accountSid: sid, authToken: token, fromNumber: from })
      setMsg(res.ok ? `Connected ${current.label}. Calls and texts now use this line.` : `Not connected: ${res.error}`)
    })
  }
  function disconnect() {
    start(async () => {
      const res = await disconnectPhoneAction(platform)
      setMsg(res.ok ? `Disconnected ${current.label}.` : `Not disconnected: ${res.error}`)
    })
  }

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm flex items-center gap-2">
          Calls and texts
          {connectedFor && <Badge variant="default">Connected · {connectedFor.fromNumber ?? current.label}</Badge>}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        <p className="text-xs text-muted-foreground">Used for the AI assistant&apos;s calls and texts. Every call and text still passes the consent and quiet-hours checks.</p>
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
          <Label htmlFor="pc-from" className="text-xs">Number to call and text from</Label>
          <Input id="pc-from" placeholder="+15551234567" value={from} onChange={(e) => setFrom(e.target.value)} inputMode="tel" />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={pending} onClick={connect}>{connectedFor ? "Update" : "Connect"}</Button>
          {connectedFor && <Button size="sm" variant="outline" disabled={pending} onClick={disconnect}>Disconnect</Button>}
        </div>
        {msg && <div className="text-sm text-muted-foreground">{msg}</div>}
      </CardContent>
    </Card>
  )
}
