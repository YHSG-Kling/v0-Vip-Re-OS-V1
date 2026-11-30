"use client"

// WAVE 157 (lane 157M.3, owner rulings 5 + 7). The tenant's RECORDED pre-listing presell approval mode and the optional postal kit,
// set where the brokerage already decides that outbound messages wait for an approver (beside the held-message window panel). The
// server actions (app/actions/command-center.ts get/setPrelistingPresellPolicyAction) enforce the same seats this panel shows: an
// approver seat changes the release modes, a seat that may commit the brokerage's spend changes the postal kit. The panel renders
// nothing for a seat the action refuses, and greys out the part the server says this seat may not change.

import { useEffect, useState, useTransition } from "react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Video } from "lucide-react"
import { getPrelistingPresellPolicyAction, setPrelistingPresellPolicyAction } from "@/app/actions/command-center"

type Loaded = Extract<Awaited<ReturnType<typeof getPrelistingPresellPolicyAction>>, { ok: true }>

const BASE: Array<{ v: "human_release" | "autonomous"; label: string; text: string }> = [
  { v: "human_release", label: "A person releases it (default)", text: "Nothing reaches the seller until someone on your team releases the programme once. You get a task that gets louder as the first touch nears." },
  { v: "autonomous", label: "Released automatically", text: "The written parts and plain branded cards go on schedule once the automatic checks pass (consent, no price, fair housing). Videos with the agent's face or voice still follow the setting below." },
]
const LIKENESS: Array<{ v: "human_release" | "autonomous_with_consent"; label: string; text: string }> = [
  { v: "human_release", label: "A person approves each one (default)", text: "Each video that uses the agent's cloned face or voice is approved on its own before it can be sent." },
  { v: "autonomous_with_consent", label: "Allowed under the agent's recorded voice consent", text: "A cloned-likeness video may go without a separate approval, because the agent recorded their consent before it was made." },
]
const UNAPPROVED: Array<{ v: "send_alternate" | "hold_touch"; label: string; text: string }> = [
  { v: "send_alternate", label: "Send the part without it (default)", text: "The part goes on time with a branded card or as text, and you are told which. The video is never sent unapproved." },
  { v: "hold_touch", label: "Wait a few hours for the approval", text: "The part waits up to 3 hours for the approval (never past the day before the meeting), then goes without the video." },
]

export function PrelistingPresellPanel() {
  const [p, setP] = useState<Loaded | null>(null)
  const [base, setBase] = useState<Loaded["policy"]["baseProgramme"]>("human_release")
  const [like, setLike] = useState<Loaded["policy"]["likeness"]>("human_release")
  const [un, setUn] = useState<Loaded["policy"]["unapprovedArtifact"]>("send_alternate")
  const [kitOn, setKitOn] = useState(false)
  const [cap, setCap] = useState("")
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, startTransition] = useTransition()

  const load = async () => {
    const r = await getPrelistingPresellPolicyAction()
    if (!r.ok) { setP(null); return }
    setP(r); setBase(r.policy.baseProgramme); setLike(r.policy.likeness); setUn(r.policy.unapprovedArtifact)
    setKitOn(r.policy.postalKit.enabled); setCap(r.policy.postalKit.maxUsdPerKit === null ? "" : String(r.policy.postalKit.maxUsdPerKit))
  }
  useEffect(() => { void load() }, [])
  if (!p) return null

  const save = () => startTransition(async () => {
    setMsg(null)
    const r = await setPrelistingPresellPolicyAction({
      baseProgramme: base, likeness: like, unapprovedArtifact: un,
      postalKit: p.canEditPostalKit ? { enabled: kitOn, maxUsdPerKit: cap.trim() === "" ? null : Number(cap) } : null,
    })
    setMsg(r.ok ? { ok: true, text: "Saved — the next pre-listing touches follow these settings." } : { ok: false, text: r.error })
    await load()
  })

  const radio = <T extends string,>(name: string, opts: Array<{ v: T; label: string; text: string }>, val: T, set: (v: T) => void) => (
    <div className="space-y-2">
      {opts.map((o) => (
        <label key={o.v} className="flex gap-2 text-sm">
          <input type="radio" name={name} checked={val === o.v} onChange={() => set(o.v)} />
          <span><span className="font-medium">{o.label}.</span> <span className="text-muted-foreground">{o.text}</span></span>
        </label>
      ))}
    </div>
  )

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base"><Video className="h-4 w-4" /> Pre-listing presell approvals</CardTitle>
        <CardDescription>
          Before a listing appointment the seller receives a short series of emails and videos. The default keeps a person in charge:
          someone releases the programme, and every video that uses the agent's cloned face or voice is approved on its own, because
          those speak as the agent. Admins and brokers can change the approval settings; only a seat that may commit the brokerage's
          spend can change the postal kit.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div><p className="text-sm font-semibold mb-1">The programme</p>{radio("presell-base", BASE, base, setBase)}</div>
        <div><p className="text-sm font-semibold mb-1">Videos with the agent's face or voice</p>{radio("presell-likeness", LIKENESS, like, setLike)}</div>
        <div><p className="text-sm font-semibold mb-1">When a video is not approved in time</p>{radio("presell-unapproved", UNAPPROVED, un, setUn)}</div>
        <div className="border-t pt-3 space-y-2">
          <p className="text-sm font-semibold">Postal kit (optional, off by default)</p>
          <p className="text-xs text-muted-foreground">A printed letter and postcard mailed to the seller before the meeting. Each kit costs about ${p.kitCostUsd.toFixed(2)} in postage and printing. Nothing is mailed unless it is on here with a per-kit cap at least that high.</p>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" disabled={!p.canEditPostalKit} checked={kitOn} onChange={(e) => setKitOn(e.target.checked)} /> Mail a pre-listing kit</label>
          <div className="space-y-1">
            <Label htmlFor="presell-kit-cap">Per-kit spending cap (US dollars)</Label>
            <Input id="presell-kit-cap" type="number" min={0} step="0.01" disabled={!p.canEditPostalKit} value={cap} onChange={(e) => setCap(e.target.value)} className="w-32" />
          </div>
          {!p.canEditPostalKit && <p className="text-xs text-muted-foreground">Your seat can't change spending; ask a broker or owner.</p>}
          <div className="text-xs text-muted-foreground">Still needed before a kit can go:<ul className="list-disc pl-4">{p.kitStillNeeded.map((s) => <li key={s}>{s}</li>)}</ul></div>
        </div>
        <div className="flex items-center gap-3">
          <Button size="sm" disabled={pending} onClick={save}>{pending ? "Saving…" : "Save"}</Button>
          <p className="text-xs text-muted-foreground">
            Policy version {p.version === null ? "unknown (could not be read)" : p.version === 0 ? "0 (the default, never changed)" : p.version}
            {p.source === "default_unreadable" ? " · the saved setting could not be read, so the default applies" : ""}
          </p>
        </div>
        {msg && <p className={`text-xs ${msg.ok ? "text-green-700" : "text-red-600"}`}>{msg.text}</p>}
      </CardContent>
    </Card>
  )
}
