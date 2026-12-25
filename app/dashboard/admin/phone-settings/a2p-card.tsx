"use client"

// Carrier registration (A2P 10DLC) — the platform files brand + campaign with
// the carrier registry from the brokerage's Business registration BRANDING
// SETTING and resumes automatically through the async reviews. Unregistered
// business texting gets filtered by US carriers — this card is why tenant
// texts land.
//
// TOMBSTONE (wave 84D): the typed business-profile form that lived here (EIN,
// privacy / terms URLs and a retyped legal name / address / contact, saved by
// saveA2pBusinessProfileAction) is merged onto its survivor,
// app/components/settings/BusinessRegistrationCard.tsx on /settings/branding
// (owner: "add the registration info needed for registration in as a branding
// setting so that info is pulled for registration."). This card now READS what
// is missing from the same derivation the filing uses and links there.

import { useEffect, useState } from "react"
import Link from "next/link"
import { Card, CardContent, CardHeader, CardDescription } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { ShieldCheck } from "lucide-react"
import { getA2pStatusAction, runA2pRegistrationAction } from "@/app/actions/a2p-registration"

// Wave 140G: the tenant's ONE texting state (AVAILABLE / PENDING REGISTRATION /
// ACTION REQUIRED / RESTRICTED) is derived server-side from the stored carrier
// phase (lib/voice/carrier-registration-loop.ts) — this card only renders it.
type UiState = "AVAILABLE" | "PENDING_REGISTRATION" | "ACTION_REQUIRED" | "RESTRICTED"
const UI_STATE_CLASS: Record<UiState, string> = {
  AVAILABLE: "bg-emerald-100 text-emerald-800",
  PENDING_REGISTRATION: "bg-sky-100 text-sky-800",
  ACTION_REQUIRED: "bg-amber-100 text-amber-900",
  RESTRICTED: "bg-slate-200 text-slate-800",
}

export function A2pRegistrationCard() {
  const [statusLine, setStatusLine] = useState<string>("Loading…")
  const [profileSaved, setProfileSaved] = useState(false)
  const [blockers, setBlockers] = useState<string[]>([])
  const [settingsPath, setSettingsPath] = useState("/settings/branding#business-registration")
  const [ein, setEin] = useState<string>("")
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [uiState, setUiState] = useState<UiState | null>(null)
  const [uiLabel, setUiLabel] = useState<string>("")
  const [reason, setReason] = useState<string>("")
  const [halted, setHalted] = useState(false)

  useEffect(() => {
    getA2pStatusAction().then((r) => {
      if (r.ok) {
        setStatusLine(r.status.statusLine)
        setProfileSaved(r.status.profileSaved)
        setBlockers(r.status.blockers)
        setSettingsPath(r.status.settingsPath)
        // Masked server-side (redactDraftForClient) — never the full EIN.
        setEin(r.status.prefill.ein ?? "")
        setUiState(r.status.uiState)
        setUiLabel(r.status.uiLabel)
        setReason(r.status.reason)
        setHalted(r.status.halted)
      } else setStatusLine(r.error)
    })
  }, [])

  const run = async () => {
    setBusy(true); setNote(null)
    const r = await runA2pRegistrationAction()
    setStatusLine(r.statusLine || r.error || "")
    if (r.uiState) { setUiState(r.uiState); setUiLabel(r.uiLabel ?? r.uiState) }
    if (r.error) { setNote(r.error); setReason(r.error) } else { setHalted(false) }
    setBusy(false)
  }

  return (
    <Card>
      {/* No card title (wave 159 round QZ, lane SD): the step heading above it on Phone & ISA Voice ("2 · Business texting
          registration", phone-settings-client.tsx) is the title — the card printed the same words a second time. */}
      <CardHeader>
        <CardDescription className="text-xs flex items-start gap-2">
          <ShieldCheck className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          {/* Plain words (wave 159 round QZ, lane WE): "(A2P 10DLC)" in the sentence was the carriers' name for it; it stays as the
              tooltip, for a person who has to name it to a carrier. */}
          <span title="Carriers call this A2P 10DLC registration">
          US phone carriers filter out business texts from numbers that are not registered. Once you have a number and your
          business registration is complete, we file it with the carriers for you; an hourly check follows the
          carrier review and unlocks the test call when it is approved.</span>
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {uiState && (
          <div className="flex flex-wrap items-center gap-2">
            <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${UI_STATE_CLASS[uiState]}`}>{uiLabel || uiState}</span>
            {uiState === "ACTION_REQUIRED" && reason && <span className="text-xs text-amber-700">{reason}</span>}
            {uiState === "RESTRICTED" && <span className="text-xs text-muted-foreground">Texts can go out once a number is registered and approved.</span>}
          </div>
        )}
        <div className="text-sm">{statusLine}</div>
        {halted && (
          <div className="text-xs text-amber-700">Automatic filing is paused until this is corrected — it is not retried on its own. Run / resume retries once after the fix.</div>
        )}
        {blockers.length > 0 && (
          <div className="text-xs text-amber-800">
            <p className="font-medium">Before anything can be filed:</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">{blockers.map((b) => <li key={b}>{b}</li>)}</ul>
          </div>
        )}
        {profileSaved && ein && <div className="text-xs text-muted-foreground">Filing as EIN {ein}</div>}
        <div className="flex flex-wrap gap-2">
          {/* A border that reads as a control (lane WE): the outline variant's default border was too faint on white. */}
          <Button size="sm" variant="outline" className="border-slate-500" asChild>
            <Link href={settingsPath}>{profileSaved ? "Review business registration" : "Complete business registration"}</Link>
          </Button>
          <Button size="sm" onClick={run} disabled={busy || !profileSaved || blockers.length > 0}>Run / resume registration</Button>
        </div>
        {note && <div className="text-xs text-muted-foreground">{note}</div>}
      </CardContent>
    </Card>
  )
}
