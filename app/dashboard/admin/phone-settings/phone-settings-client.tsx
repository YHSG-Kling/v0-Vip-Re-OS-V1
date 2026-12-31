"use client"

import { useState, useTransition, type ReactNode } from "react"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Switch } from "@/components/ui/switch"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Volume2, CheckCircle2, AlertCircle, Loader2, Plus, Search, Mic } from "lucide-react"
import { PhoneTestCard } from "./phone-test-card"
import { PickOrPortCard, type PickOrPortAgentOption } from "./pick-or-port-card"
import { VoiceRecorder } from "@/app/dashboard/settings/twin-studio/components/voice-recorder"
import { uploadBrokerageVoiceSample } from "@/app/actions/twin-studio-upload"
import { previewAssistantVoiceAction } from "@/app/actions/ai-identity"
import { numberOverageSentence } from "@/lib/billing/phone-plan"
import {
  updateBrokeragePhoneSettings,
  getPhoneAllowanceStatusAction,
  searchBrokerageNumbersAction,
  suggestLocalNumbersAction,
  purchaseBrokerageNumberAction,
  getIsaVoiceConsentStatus,
  type IsaVoiceConsentStatus,
  type BrokeragePhoneSettings,
  type PhoneAllowanceStatus,
  type NumberCandidateView,
} from "@/app/actions/phone-provisioning"
import type { GenericVoiceOption } from "@/lib/voice/voice-resolver"; import { paidDoorRefusalMessage } from "@/lib/vendor-governance/budget-eval"
import type { PresenceBuyTarget } from "@/lib/kernel/tenant-creation"
import { useEffect } from "react"
import Link from "next/link"
import { ShieldCheck } from "lucide-react"
import { getA2pStatusAction, runA2pRegistrationAction } from "@/app/actions/a2p-registration"

// TOMBSTONE: app/dashboard/admin/phone-settings/a2p-card.tsx merged here (its one importer); this file is the survivor.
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

function A2pRegistrationCard() {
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

  // SHOWN WHEN THERE IS SOMETHING TO RESUME OR RETRY (lane WG). The button was drawn in every state, and before a number or the
  // business details existed it sat greyed out with no reason beside it — under a sentence saying "we file it with the carriers
  // for you". runA2pRegistrationAction (app/actions/a2p-registration.ts) is the HUMAN resume: the same pass the hourly loop runs,
  // and the one door that lifts a halted filing once. So it is offered where a person's press changes something — the filing is
  // halted or needs action (tenantA2pUiState, lib/voice/carrier-registration-loop.ts: needs_input, rejected and halted are
  // ACTION_REQUIRED) — and only once it can run: the business details saved and nothing blocking (registrationBlockers, the
  // filing's own rule). While a number or a detail is missing the card lists exactly that instead; while the carriers review it,
  // or once it is approved, the hourly check is already doing the work.
  const canRun = (halted || uiState === "ACTION_REQUIRED") && profileSaved && blockers.length === 0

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
        <CardDescription className="flex items-start gap-2 text-sm text-slate-700">
          <ShieldCheck className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          {/* Plain words (wave 159 round QZ, lane WE): "(A2P 10DLC)" in the sentence was the carriers' name for it; it stays as the
              tooltip, for a person who has to name it to a carrier. */}
          <span title="Carriers call this A2P 10DLC registration">
          US phone carriers filter out business texts from numbers that are not registered. Once you have a number and your
          business details are complete, we file the registration with the carriers for you automatically; an hourly check follows the
          carrier review and unlocks the test call when it is approved.</span>
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {uiState && (
          <div className="flex flex-wrap items-center gap-2">
            <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${UI_STATE_CLASS[uiState]}`}>{uiLabel || uiState}</span>
            {uiState === "ACTION_REQUIRED" && reason && <span className="text-sm text-amber-800">{reason}</span>}
            {uiState === "RESTRICTED" && <span className="text-sm text-slate-600">Texts can go out once a number is registered and approved.</span>}
          </div>
        )}
        {/* Said once (lane WG): with no number the status line ("No phone number yet — pick a local number or move your existing one
            here.") repeated the first blocker below word for word. While anything blocks the filing, the blocker list is the one
            statement; the status line speaks when nothing does (and while loading, and when the read failed — blockers are [] then). */}
        {blockers.length === 0 && <div className="text-sm">{statusLine}</div>}
        {halted && (
          <div className="text-sm text-amber-800">Automatic filing is paused until this is corrected — it is not retried on its own. Run / resume retries once after the fix.</div>
        )}
        {blockers.length > 0 && (
          <div className="text-sm text-amber-900">
            <p className="font-medium">Before anything can be filed:</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">{blockers.map((b) => <li key={b}>{b}</li>)}</ul>
          </div>
        )}
        {profileSaved && ein && <div className="text-sm text-slate-600">Filing as EIN {ein}</div>}
        <div className="flex flex-wrap gap-2">
          {/* A border that reads as a control (lane WE): the outline variant's default border was too faint on white. */}
          <Button size="sm" variant="outline" className="border-slate-500" asChild>
            <Link href={settingsPath}>{profileSaved ? "Review business registration" : "Complete business registration"}</Link>
          </Button>
          {canRun && <Button size="sm" onClick={run} disabled={busy || !profileSaved || blockers.length > 0} data-testid="a2p-run">{busy ? "Checking with the carriers…" : "Run / resume registration"}</Button>}
        </div>
        {note && <div className="text-sm text-slate-600">{note}</div>}
      </CardContent>
    </Card>
  )
}


interface Props {
  initialSettings: BrokeragePhoneSettings
  genericVoices: GenericVoiceOption[]
  allowanceStatus: PhoneAllowanceStatus | null
  /** Wave 158 (158G): the ISA voice's real consent state + the wording and provider requirement, as plain data from the
   *  server page (no server-only module is imported here). null = the read failed — shown as "couldn't be checked". */
  isaVoiceConsent?: IsaVoiceConsentStatus | null
  /** Wave 159 round QZ (lane SD): step 1 is ONE card — the pick-or-port card, whose Pick path is this page's number search,
   *  rendered inline. The server page passes the roster the Port path needs ("Lands on"); it used to pass the whole card. */
  portInAgents?: PickOrPortAgentOption[]
  /** Wave 159 (lane R4): your own Twilio account and binding an owned number to an agent — shown under "Advanced". */
  advanced?: ReactNode
  /** Wave 159 round QZ (lane VB): whose number step 1 buys, when Website and telephone settings sent the finance seat here for an
   *  office, team or agent ("Add a number"). Decided on the server from the viewer's own board (presenceBuyTarget); null = the
   *  brokerage's own number. A refused link arrives as { ok: false } and is said, and the buy stays the brokerage's. */
  buyFor?: PresenceBuyTarget | null
  /** Wave 159 round QZ (lane WG): this month's usage and plan allowance — one collapsed "Usage this month", drawn by the server
   *  page (it reads the meters) and placed here, AFTER the four steps: above step 1 it pushed "Get your main number" two thirds
   *  down the first screen at 390. Folded, not deleted: every value it showed is inside. */
  usage?: ReactNode
}

/** The recorded consent's state, in words (never the stored token). */
const CONSENT_STATE_WORDS: Record<IsaVoiceConsentStatus["consentState"], string> = {
  live: "Consent is on record.", revoked: "Consent was withdrawn.", missing: "No consent is recorded.", expired: "The consent has expired.",
  unknown: "The consent record couldn't be read.", not_needed: "No consent is needed.",
}

/** A step's marker and heading. The brand's own pair (lane WG): the markers were blue-600 circles beside the navy and gold of
 *  Website and telephone settings, and read as another product — midnight with champagne text (champagne is a text colour only on
 *  midnight or marine: app/globals.css). The hint is 14px slate-700, not 12px light grey. */
function StepHeading({ n, title, hint }: { n: number; title: string; hint?: string }) {
  return (
    <div className="flex items-start gap-3">
      <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-vip-midnight text-xs font-semibold text-vip-champagne" aria-hidden="true" data-step-marker>{n}</span>
      <div>
        <h2 className="text-base font-semibold">{title}</h2>
        {hint && <p className="text-sm text-slate-700">{hint}</p>}
      </div>
    </div>
  )
}

/** The uses the ISA voice consent box grants by default — the phone use is the one this page exists for. */
const ISA_DEFAULT_USES = ["ai_isa_phone"]

export function PhoneSettingsClient({ initialSettings, genericVoices, allowanceStatus, isaVoiceConsent = null, portInAgents = [], advanced = null, buyFor = null, usage = null }: Props) {
  const buyingFor = buyFor && buyFor.ok ? buyFor : null
  const [settings, setSettings] = useState(initialSettings)
  const [consentStatus, setConsentStatus] = useState<IsaVoiceConsentStatus | null>(isaVoiceConsent)
  const [consentTicked, setConsentTicked] = useState(false)
  const [consentUses, setConsentUses] = useState<string[]>(ISA_DEFAULT_USES)
  const [previewLoading, setPreviewLoading] = useState<string | null>(null)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  // ── Add-a-Number state ──
  const [allowance, setAllowance] = useState<PhoneAllowanceStatus | null>(allowanceStatus)
  const [areaCode, setAreaCode] = useState("")
  // Wave 82D — a candidate may carry WHY it was suggested (your area code /
  // nearby / toll-free secondary) and the carrier-registration lane it kicks.
  const [candidates, setCandidates] = useState<Array<NumberCandidateView & { rungLabel?: string; tollFree?: boolean; registrationLane?: "10dlc" | "tollfree"; distanceMiles?: number | null }>>([])
  const [includeTollFree, setIncludeTollFree] = useState(false)
  const [exactAreaCodeOnly, setExactAreaCodeOnly] = useState(false)
  const [searchAnchor, setSearchAnchor] = useState<string | null>(null)
  const [searching, setSearching] = useState(false)
  const [buying, setBuying] = useState<string | null>(null)
  const [addNoteOk, setAddNoteOk] = useState<string | null>(null)
  const [addError, setAddError] = useState<string | null>(null)

  const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`

  // PRIMARY (wave 82D): local numbers nearest the brokerage — its own area
  // code first (the office phone on file, or the one typed), then nearby;
  // toll-free only when ticked (the secondary option).
  async function handleSuggestLocal() {
    setAddError(null); setAddNoteOk(null); setSearching(true); setCandidates([]); setSearchAnchor(null)
    try {
      const res = await suggestLocalNumbersAction({ areaCode: areaCode.trim() || undefined, includeTollFree, locationId: buyingFor?.searchNearLocationId ?? undefined })
      if (res.success) {
        setCandidates(res.candidates)
        setSearchAnchor(res.anchor || null)
        if (res.candidates.length === 0) setAddError("No local numbers are available near your office right now — try another area code, or tick toll-free.")
      } else {
        setAddError(
          res.notConfigured
            ? "Phone service isn't connected for your account yet. Once it is set up, you can search and buy numbers here."
            : res.error,
        )
      }
    } finally {
      setSearching(false)
    }
  }

  // EXACT area code only (no nearby fallback).
  async function handleSearchNumbers() {
    setAddError(null); setAddNoteOk(null); setSearching(true); setCandidates([]); setSearchAnchor(null)
    try {
      const res = await searchBrokerageNumbersAction({ areaCode: areaCode.trim() || undefined })
      if (res.success) {
        setCandidates(res.candidates)
        if (res.candidates.length === 0) setAddError("No numbers found for that area code — try another.")
      } else {
        setAddError(
          res.notConfigured
            ? "Phone service isn't connected for your account yet. Once it is set up, you can search and buy numbers here."
            : res.error,
        )
      }
    } finally {
      setSearching(false)
    }
  }

  async function handleBuyNumber(phoneNumber: string) {
    setAddError(null); setAddNoteOk(null); setBuying(phoneNumber)
    try {
      // The owner the number is FOR rides to the ONE purchase door, which checks it belongs to the session's brokerage (lane VB).
      const res = await purchaseBrokerageNumberAction({ phoneNumber, ...(buyingFor ? buyingFor.purchase : {}) })
      if (res.success) {
        setAddNoteOk(
          `${res.phoneNumber} added${buyingFor ? ` as ${buyingFor.name}'s number` : ""}${res.billing === "overage" ? ` (+${dollars(res.monthlyOverageCents)}/mo overage)` : " — included in your plan"}.${res.registration ? ` ${res.registration}` : ""}`,
        )
        setCandidates((cs) => cs.filter((c) => c.phoneNumber !== phoneNumber))
        const refreshed = await getPhoneAllowanceStatusAction()
        if (refreshed.success) setAllowance(refreshed.status)
      } else {
        setAddError(res.error)
      }
    } finally {
      setBuying(null)
    }
  }

  async function handleAutoProvisionToggle(value: boolean) {
    setError(null); setSaved(false)
    startTransition(async () => {
      const result = await updateBrokeragePhoneSettings({ autoProvisionPhoneNumbers: value })
      if (result.success) {
        setSettings({ ...settings, autoProvisionPhoneNumbers: value })
        setSaved(true)
        setTimeout(() => setSaved(false), 2500)
      } else {
        setError(result.error ?? "Save failed")
      }
    })
  }

  async function handleVoiceChoice(voiceId: string | null) {
    setError(null); setSaved(false)
    startTransition(async () => {
      const result = await updateBrokeragePhoneSettings({ defaultIsaVoiceId: voiceId })
      if (result.success) {
        setSettings({ ...settings, defaultIsaVoiceId: voiceId })
        // Wave 158 (158G): the consent card follows the voice actually saved — re-read from the server.
        const fresh = await getIsaVoiceConsentStatus().catch(() => null)
        setConsentStatus(fresh && fresh.ok ? fresh.status : null)
        setSaved(true)
        setTimeout(() => setSaved(false), 2500)
      } else {
        setError(result.error ?? "Save failed")
      }
    })
  }

  // ── Record a custom ISA voice (clone) ──
  const [recording, setRecording] = useState(false)
  const [cloning, setCloning] = useState(false)
  const [voiceError, setVoiceError] = useState<string | null>(null)
  const [voiceNote, setVoiceNote] = useState<string | null>(null)

  function blobToBase64(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onloadend = () => resolve(String(reader.result).split(",")[1] ?? "")
      reader.onerror = reject
      reader.readAsDataURL(blob)
    })
  }

  async function handleVoiceSample(blob: Blob, mimeType: string) {
    setVoiceError(null); setVoiceNote(null); setCloning(true)
    try {
      // 1. Upload the recorded sample to the Supabase voice bucket.
      const base64 = await blobToBase64(blob)
      const up = await uploadBrokerageVoiceSample({ base64, mimeType })
      if (!up.ok || !up.url) { setVoiceError(up.error ?? "Upload failed"); return }

      // 2. Clone via ElevenLabs and save it as the brokerage's default ISA voice.
      const res = await fetch("/api/elevenlabs/voice-clone", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // Wave 158 (158G): the consent the person gave in the box above rides WITH the sample — the wording version shown,
        // the confirmation, and the uses ticked (the phone use included). The route refuses a stale version before any spend.
        body: JSON.stringify({
          name: "Custom ISA Voice", sample_audio_urls: [up.url], isa_default: true,
          ...(consentStatus && consentTicked ? { voice_consent: { version: consentStatus.wording.version, confirmed: true, uses: consentUses } } : {}),
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.success) {
        setVoiceError(
          res.status === 503
            ? "Voice cloning is not switched on yet — ElevenLabs isn't configured for the platform; platform staff can turn it on, and no voice was cloned."
            // budgetExceeded (this month's vendor budget is spent) / capExceeded / the route's error — the ONE mapper.
            : data?.consentRequired ? "The voice consent could not be accepted — reload the page and try again. No voice was cloned." : paidDoorRefusalMessage({ budgetExceeded: data?.budgetExceeded, capExceeded: data?.capExceeded, error: data?.error }, "Voice clone failed", "the voice"),
          // (line-neutral with the three-line ternary it replaced; the capability-surface audit cites the 503 sentence above by line)
        )
        return
      }
      setSettings((s) => ({ ...s, defaultIsaVoiceId: data.elevenlabs_voice_id }))
      setRecording(false)
      setVoiceNote(data.voice_consent === "recorded" ? "Your recorded voice is now the default ISA voice. Its consent is recorded — the card above shows whether it may speak on calls." : "Your recorded voice is now the default ISA voice. No voice consent is on record for it yet, so calls use a standard AI voice until its owner confirms consent.")
      // Re-read the real state from the server (the same gate the call routes run) — never assume it.
      const fresh = await getIsaVoiceConsentStatus().catch(() => null)
      setConsentStatus(fresh && fresh.ok ? fresh.status : null)
    } finally {
      setCloning(false)
    }
  }

  async function previewVoice(voiceId: string) {
    // Wave 159 (lane R4): preview THIS voice through the canonical budget-gated door (the AI Identity picker's). The old
    // /api/internal/voice-tts call ignored the voice id and played the caller's own voice, so "Preview" played the wrong one.
    setPreviewLoading(voiceId); setPreviewError(null)
    try {
      const res = await previewAssistantVoiceAction(voiceId)
      if (res.success) await new Audio(res.audioDataUrl).play().catch(() => {})
      else setPreviewError(`The preview could not be played: ${res.error}`)
    } finally {
      setPreviewLoading(null)
    }
  }

  // Cloned voices may be recorded only once the spoken-consent step they need is switched on; until then (or while it
  // cannot be checked) every call uses a stock voice and the recorder is not offered.
  const clonesAllowed = !!consentStatus && consentStatus.provider.usable
  // WHEN THE CONSENT BOX SHOWS (wave 159 round QZ, lane YG — OI-P9-5): a cloned voice is selected, or this seat can record
  // one here, or the consent could not be checked (unknown is never "not needed"). A stock or standard voice with recording
  // shut needs no consent for anything this seat can do, and the box was only saying so.
  const consentNeeded = !consentStatus || consentStatus.voiceKind === "clone" || (clonesAllowed && settings.canChangeSettings)
  // WHO TURNS RECORDING ON (said at the recording row, only when the check ran): lib/did/contract.ts IVC_OWNER_DECISION — the
  // platform owner's code change after counsel's decision; "nothing in a tenant's settings can lift it".
  const recordingTurnedOnBy = consentStatus ? " The platform's owner turns it on, after counsel's decision, in a platform update. No setting here or in your brokerage does." : ""

  // The number search — Add a Number's body, unchanged, now the Pick path of the one step-1 card (lane SD). It keeps its anchor.
  const numberSearch = (
    <div id="pick-a-number" className="space-y-4">
      {buyingFor ? (
        <p className="rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900" data-testid="buy-for-owner">
          This number is for <span className="font-semibold">{buyingFor.name}</span> — it becomes {buyingFor.owner === "location" ? "that office's" : buyingFor.owner === "team" ? "that team's" : "that agent's"} line
          when you add it. <a href="/dashboard/admin/phone-settings#pick-a-number" className="font-medium underline underline-offset-2">Buy one for the brokerage instead</a>
        </p>
      ) : buyFor && !buyFor.ok ? (
        <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900" role="status" data-testid="buy-for-refused">{buyFor.error}</p>
      ) : null}
      {/* One sentence on both phone pages (wave 159 round QZ, lane TF): this said "beyond that they're metered overage" while
          Website and telephone settings said no price is set — numberOverageSentence words the plan's own rate for both. */}
      {/* Lane WE: the overage sentence is said where it decides the next number — at the plan's included count (nextBilling
          "overage", the door's own verdict) — not beside "0 of 100 included in use", where no price is read.
          Lane WG: SAID ONCE. While the next number is included, "Numbers inside your plan are included." said what the badges
          below already say ("N of M included in use", "Next number: included"); the line is drawn only where it decides
          something — the next number is beyond the plan — and with no reading of the allowance, where it is the one statement. */}
      {(!allowance || allowance.nextBilling === "overage") && (
        <p className="text-sm text-slate-700" data-testid="number-plan-line">
          Numbers inside your plan are included.{allowance && allowance.nextBilling === "overage" ? ` ${numberOverageSentence(allowance.overageNumberCents)}` : ""}
        </p>
      )}
      {allowance && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Badge variant="outline">
            {allowance.activeNumbers} of {allowance.includedNumbers} included in use
          </Badge>
          {allowance.maxNumbers !== null && (
            <Badge variant="outline">Plan cap: {allowance.maxNumbers}</Badge>
          )}
          <Badge
            variant="outline"
            className={
              allowance.nextBilling === "overage"
                ? "border-amber-200 bg-amber-50 text-amber-800"
                : "border-green-200 bg-green-50 text-green-700"
            }
          >
            {allowance.nextBilling === "overage"
              ? (allowance.nextMonthlyOverageCents === null
                  // The same fact as numberOverageSentence(null): with no overage price the purchase door refuses (lane TF).
                  ? "Next number: no price set — none can be bought"
                  : `Next number: +${dollars(allowance.nextMonthlyOverageCents)}/mo`)
              : "Next number: included"}
          </Badge>
        </div>
      )}

      {allowance && !allowance.canAddNumber ? (
        <p className="text-sm text-amber-700 flex items-center gap-2">
          <AlertCircle className="h-4 w-4" />
          {allowance.capReason ?? "Your plan's number limit has been reached."}
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-1.5">
              <Label htmlFor="areaCode" className="text-xs">Area code (optional)</Label>
              <Input
                id="areaCode"
                value={areaCode}
                onChange={(e) => setAreaCode(e.target.value.replace(/\D/g, "").slice(0, 3))}
                placeholder="e.g. 305"
                inputMode="numeric"
                className="w-32"
              />
            </div>
            {/* ONE search button (wave 159 round QZ, lane WA): "Exact area code only" was a second, grey-filled button that read as a
                disabled control rather than an option. It is now a checkbox beside the toll-free one, and this button runs the exact
                search (searchBrokerageNumbersAction, area code only) when it is ticked. */}
            <Button onClick={exactAreaCodeOnly ? handleSearchNumbers : handleSuggestLocal} disabled={searching || (exactAreaCodeOnly && areaCode.trim().length !== 3)} className="gap-1.5">
              {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
              Find local numbers
            </Button>
          </div>
          {/* ONE CHOICE, NOT TWO CHECKBOXES (wave 159 round QZ, lane WE). "Exact area code only — no nearby or toll-free numbers"
              and "Also show toll-free numbers" could both be ticked and contradict each other. The three searches the button can
              run are now one radio group: nearby local numbers (the default — suggestLocalNumbersAction, toll-free off), the same
              with toll-free numbers added (includeTollFree), or that area code only (searchBrokerageNumbersAction). The two
              state flags stay as they were; the group sets both, so no pair of them can disagree. */}
          {/* 44px rows (lane WG): each option is a whole-row target at 14px, not a 16px line of 12px grey text. */}
          <fieldset className="space-y-0.5" data-testid="number-search-kind">
            <legend className="text-sm font-medium text-foreground">Which numbers to show</legend>
            <label className="flex min-h-11 items-center gap-2 text-sm text-slate-700">
              <input type="radio" name="number-search-kind" className="h-4 w-4 shrink-0" checked={!exactAreaCodeOnly && !includeTollFree} onChange={() => { setExactAreaCodeOnly(false); setIncludeTollFree(false) }} />
              Local numbers (recommended — answered more often, and simpler to register for business texting)
            </label>
            <label className="flex min-h-11 items-center gap-2 text-sm text-slate-700">
              <input type="radio" name="number-search-kind" className="h-4 w-4 shrink-0" checked={!exactAreaCodeOnly && includeTollFree} onChange={() => { setExactAreaCodeOnly(false); setIncludeTollFree(true) }} />
              Local and toll-free numbers
            </label>
            <label className="flex min-h-11 items-center gap-2 text-sm text-slate-700">
              <input type="radio" name="number-search-kind" className="h-4 w-4 shrink-0" checked={exactAreaCodeOnly} onChange={() => { setExactAreaCodeOnly(true); setIncludeTollFree(false) }} data-testid="exact-area-code-only" />
              Exact area code only — no nearby or toll-free numbers
            </label>
          </fieldset>
          {exactAreaCodeOnly && areaCode.trim().length !== 3 && (
            <p className="text-sm text-slate-600">Type a three-digit area code to search only that area code.</p>
          )}
          {searchAnchor && <p className="text-sm text-slate-600">Searching near: {searchAnchor}</p>}

          {candidates.length > 0 && (
            <div className="divide-y rounded-md border">
              {candidates.map((c) => (
                <div key={c.phoneNumber} className="flex flex-wrap items-center justify-between gap-2 p-2.5 text-sm">
                  <div className="min-w-0">
                    <span className="font-medium">{c.phoneNumber}</span>
                    {(c.locality || c.region) && (
                      <span className="text-xs text-muted-foreground ml-2">
                        {[c.locality, c.region].filter(Boolean).join(", ")}
                      </span>
                    )}
                    {c.rungLabel && (
                      <Badge variant={c.tollFree ? "outline" : "secondary"} className="ml-2 text-[10px]">{c.rungLabel}</Badge>
                    )}
                    {typeof c.distanceMiles === "number" && (
                      <span className="text-[10px] text-muted-foreground ml-2">{c.distanceMiles} mi from your office</span>
                    )}
                  </div>
                  <Button
                    size="sm"
                    onClick={() => handleBuyNumber(c.phoneNumber)}
                    disabled={buying !== null}
                    className="h-7 gap-1.5"
                  >
                    {buying === c.phoneNumber ? <Loader2 className="h-3 w-3 animate-spin" /> : <Plus className="h-3 w-3" />}
                    {buyingFor ? `Add for ${buyingFor.name}` : "Add"}
                  </Button>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {addNoteOk && (
        <p className="text-sm text-green-700 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4" />
          {addNoteOk}
        </p>
      )}
      {addError && (
        <p className="text-sm text-red-600 flex items-center gap-2">
          <AlertCircle className="h-4 w-4" />
          {addError}
        </p>
      )}
    </div>
  )

  return (
    <div className="space-y-8">
      {saved && (
        <Badge variant="outline" className="border-green-200 bg-green-50 text-green-700">
          <CheckCircle2 className="h-3 w-3 mr-1" />
          Saved
        </Badge>
      )}

      {/* 1 · Get your main number — ONE card (wave 159 round QZ, lane SD). TOMBSTONE: the separate "Add a Number" card that sat
          under the pick-or-port card is merged into it. SURVIVOR: PickOrPortCard (./pick-or-port-card.tsx), whose Pick path renders
          this number search inline (pickPanel) — the same allowance badges, search, toll-free opt-in and purchase as before; the
          id="pick-a-number" anchor rides on the panel. */}
      <section className="space-y-3" aria-label="Step 1: get your main number">
        {/* SAID ONCE, IN STEP 2 (lane WI): this hint also explained the automatic filing, which step 2's card explains.
            The rule that sentence held (wave 159 round QZ, lane WA): it said registration "starts on its own once a
            number exists", while step 2 listed EIN, business type and two URLs still needed. lib/voice/carrier-registration-loop.ts
            carrierTickPlan files nothing until the brokerage has a number AND the business profile is complete (resolveA2pProfile —
            lib/voice/a2p-registration.ts REQUIRED); kickCarrierRegistration at purchase refuses the same way. */}
        <StepHeading n={1} title={buyingFor ? `Get a number for ${buyingFor.name}` : "Get your main number"} hint="Pick a new local number, or move your number, the one your clients already call." />
        <PickOrPortCard agents={portInAgents} pickPanel={numberSearch} />
      </section>

      {/* 2 · Carrier registration — the platform files A2P 10DLC for the tenant · 3 · Phone test — gated on it (wave 81D) */}
      <section className="space-y-3" aria-label="Step 2: business texting registration">
        <StepHeading n={2} title="Business texting registration" />
        <A2pRegistrationCard />
      </section>
      <section className="space-y-3" aria-label="Step 3: test call">
        <StepHeading n={3} title="Make a test call" />
        <PhoneTestCard />
      </section>

      {/* 4 · Default ISA voice */}
      <section className="space-y-3" aria-label="Step 4: AI calling voice">
      <StepHeading n={4} title="Choose the AI calling voice" />
      <Card>
        {/* TOMBSTONE (wave 159 round QZ, lane WE): the card's own title, "Default AI calling voice", sat directly under the step
            heading "Choose the AI calling voice" — one heading twice. SURVIVOR: the step heading above (StepHeading n={4}); the
            card keeps its description, which says what the voice is used for. */}
        <CardHeader>
          <CardDescription className="text-sm text-slate-700">
            Used when the AI calls a lead who isn&apos;t assigned to an agent yet.{" "}
            {!consentStatus
              ? "Whether cloned voices may speak couldn't be checked, so calls use a stock AI voice."
              : clonesAllowed
                ? "An agent's own cloned voice is used on their assigned contacts only when that agent's recorded consent is on file."
                : "Agent clones are off until consent is recorded — every call uses a stock AI voice."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {/* Wave 158 (158G, Wave 157 §9 #3): the REAL consent state of the selected ISA voice — the same gate the call
              routes run. A cloned voice speaks on a call only under its owner's live consent for phone calls; otherwise
              calls use a standard AI voice, and this card says so. "Couldn't be checked" is never shown as consented. */}
          {consentNeeded && (
            <div className="mb-3 space-y-1 rounded-md border p-3 text-sm" data-testid="isa-voice-consent">
              <p className="font-medium">Voice consent</p>
              {!consentStatus ? (
                <p className="text-amber-700">The consent for this voice couldn't be checked right now, so calls use a standard AI voice. Reload to try again.</p>
              ) : consentStatus.voiceKind !== "clone" ? (
                <p className="text-slate-600">{consentStatus.voiceKind === "stock" ? "A standard AI voice is selected — it is nobody's cloned voice and needs no consent." : "The platform standard voice is selected — no voice of the brokerage's own is chosen, and it needs no consent."}</p>
              ) : consentStatus.speaksOnCalls ? (
                <p className="text-green-700">Consent on record: this cloned voice may speak on calls. Uses granted: {consentStatus.allowedUses.map((u) => consentStatus.useLabels[u] ?? u).join(", ") || "—"}.</p>
              ) : (
                <p className="text-amber-700">
                  {CONSENT_STATE_WORDS[consentStatus.consentState]}{" "}
                  {consentStatus.refusalMessage} Calls use {consentStatus.neutralVoiceLabel ?? "a standard AI voice"} until this is resolved.
                </p>
              )}
              {/* SAID ONCE (lane WG). TOMBSTONE: the else branch here, "Recording a cloned voice is paused: the spoken-consent step it
                  needs is not switched on yet. Stock voices work normally." — the third statement of one pause in this step, and the one
                  that named the build's state. Owner-held consent wording, so the two copies that remain are byte-identical where they
                  stand. SURVIVORS: what calls use, in this card's description ("Agent clones are off until consent is recorded — every
                  call uses a stock AI voice."), and what the person can do, at the recording row below ("Recording a custom voice opens
                  once spoken consent can be recorded."). */}
              {consentStatus && clonesAllowed && (
                <p className="text-slate-600">
                  {consentStatus.provider.statement
                    ? <>To record a cloned voice, its owner says: &ldquo;{consentStatus.provider.statement}&rdquo;</>
                    : "The spoken consent statement for cloned voices is not on record yet."}
                </p>
              )}
            </div>
          )}
          {/* THE VOICE LIST (wave 159 round QZ, lane VB). The nine cards showed only "Preview": choosing one meant pressing the card's
              text, with no visible control and no selected state, while the panel above said no voice was selected. Each voice is now
              one compact row — its name, Preview, and "Use this voice", or a "Selected" mark on the one calls use — and the first row
              is the platform's standard voice, which is what calls use while nothing is chosen (lib/ai-isa/build-call-context.ts:
              no brokerages.default_isa_voice_id → the provider's default). The save is the page's existing writer,
              updateBrokeragePhoneSettings (finance seat, tenant from the session, the update counted); a viewer it would refuse
              sees the controls off and why. TOMBSTONE: the "Clear (use the platform default)" button that sat under the cards — its
              one action (save no voice) is the standard-voice row's "Use this voice" below. */}
          {!settings.canChangeSettings && (
            <p className="mb-2 text-sm text-slate-600" data-testid="isa-voice-locked">
              Only the brokerage owner, a broker or an admin can change the calling voice — you can preview each one.
            </p>
          )}
          <ul className="grid gap-2 sm:grid-cols-2" aria-label="AI calling voices" data-testid="isa-voice-list">
            {[
              { id: null as string | null, name: "Platform standard voice", description: "Used whenever no voice is chosen", gender: null as string | null },
              ...(settings.defaultIsaVoiceId && !genericVoices.some((g) => g.id === settings.defaultIsaVoiceId)
                ? [{ id: settings.defaultIsaVoiceId as string | null, name: "Your recorded voice", description: "The custom voice recorded for the brokerage", gender: null as string | null }]
                : []),
              ...genericVoices.map((g) => ({ id: g.id as string | null, name: g.name, description: g.description, gender: g.gender as string | null })),
            ].map((v) => {
              const isSelected = (settings.defaultIsaVoiceId ?? null) === v.id
              const generic = v.id !== null && genericVoices.some((g) => g.id === v.id)
              return (
                <li
                  key={v.id ?? "platform-standard"}
                  aria-current={isSelected ? "true" : undefined}
                  data-voice-selected={isSelected ? "true" : "false"}
                  // flex-wrap (lane WE): at 390 the full "Use this voice" did not fit beside the name, so it shrank to a bare "Use".
                  // The buttons now wrap under the name when the row is narrow, and keep their whole label at every width.
                  // The brand's selected state (lane WG): a saturated purple card and pill beside the navy and gold read as another product.
                  className={`flex min-w-0 flex-wrap items-center gap-2 rounded-md border-2 px-3 py-2 text-xs transition-colors ${isSelected ? "border-vip-midnight bg-vip-porcelain" : "border-border"}`}
                >
                  <div className="min-w-0 flex-1 basis-40">
                    <p className="truncate text-sm font-medium">
                      {v.name}{v.gender && <span className="ml-1 text-xs font-normal capitalize text-muted-foreground">· {v.gender}</span>}
                    </p>
                    {/* Wraps (lane WA): truncated, "Confident, energetic fem…" lost the voice's own description at 390. 12px, not 11
                        (lane WE): the review read the descriptions as too small. 14px slate-600 (lane WG): 12px light grey still was. */}
                    <p className="text-sm text-slate-600" data-voice-description>{v.description}</p>
                  </div>
                  {/* One row (lane WI): at 390 the two buttons wrapped apart and each card grew a second button row. */}
                  <div className="flex shrink-0 items-center gap-2" data-voice-actions>
                  {generic && v.id && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-8 shrink-0 gap-1 px-2 text-xs"
                      onClick={() => previewVoice(v.id as string)}
                      disabled={previewLoading !== null}
                      aria-label={`Preview ${v.name}`}
                    >
                      {previewLoading === v.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Volume2 className="h-3 w-3" />}
                      Preview
                    </Button>
                  )}
                  {isSelected ? (
                    <span className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md bg-vip-midnight px-2 text-xs font-medium text-vip-champagne">
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      Selected
                    </span>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 shrink-0 border-slate-500 px-2 text-xs"
                      onClick={() => handleVoiceChoice(v.id)}
                      disabled={isPending || !settings.canChangeSettings}
                      aria-label={`Use ${v.name} as the AI calling voice`}
                    >
                      Use this voice
                    </Button>
                  )}
                  </div>
                </li>
              )
            })}
          </ul>
          {previewError && <p className="mt-2 text-xs text-red-600">{previewError}</p>}

          {/* Record a custom voice → clone → set as ISA voice. Offered only while the consent step it needs is switched on. */}
          <div className="mt-4 border-t pt-4">
            {!clonesAllowed && !recording ? (
              <p className="text-sm text-slate-600">Recording a custom voice opens once spoken consent can be recorded.{recordingTurnedOnBy}</p>
            ) : !recording ? (
              <Button size="sm" variant="outline" className="gap-1.5" onClick={() => { setRecording(true); setVoiceError(null); setVoiceNote(null) }}>
                <Mic className="h-4 w-4" />
                Record a custom voice
              </Button>
            ) : (
              <div className="space-y-3">
                <p className="text-xs text-muted-foreground">
                  Record about 30 seconds of clear speech. We create a private voice clone and use it as the
                  AI calling voice once its consent is on record.
                </p>
                {/* Wave 158 (158G): the consent box — the person whose voice it is records it and agrees, in the words
                    shown (version recorded), to the uses they tick. The License to use the voice is theirs to give. */}
                {consentStatus ? (
                  <div className="rounded border p-2 text-xs space-y-1.5">
                    <label className="flex items-start gap-2">
                      <input type="checkbox" checked={consentTicked} onChange={(e) => setConsentTicked(e.target.checked)} className="mt-0.5" />
                      <span>
                        {consentStatus.wording.attestation} This is a License to use my voice for the uses I tick below, which I can withdraw at any time.
                        {consentStatus.wording.approval !== "APPROVED" ? <span className="text-muted-foreground"> (This wording is awaiting final legal approval.)</span> : null}
                      </span>
                    </label>
                    <div className="flex flex-wrap gap-3 pl-5">
                      {Object.entries(consentStatus.useLabels).map(([key, label]) => (
                        <label key={key} className="flex items-center gap-1">
                          <input
                            type="checkbox"
                            checked={consentUses.includes(key)}
                            onChange={(e) => setConsentUses((u) => (e.target.checked ? [...u, key] : u.filter((x) => x !== key)))}
                          />
                          {label}
                        </label>
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-amber-700">The consent wording couldn&apos;t be loaded — reload before recording.</p>
                )}
                {cloning ? (
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" /> Creating your voice clone…
                  </div>
                ) : consentTicked && consentUses.length > 0 ? (
                  <VoiceRecorder onSampleReady={handleVoiceSample} />
                ) : (
                  <p className="text-xs text-muted-foreground">Tick the consent box and at least one use to start recording.</p>
                )}
                <Button size="sm" variant="ghost" className="text-xs" onClick={() => setRecording(false)} disabled={cloning}>
                  Cancel
                </Button>
              </div>
            )}
            {voiceNote && (
              <p className="text-sm text-green-700 flex items-center gap-2 mt-2">
                <CheckCircle2 className="h-4 w-4" /> {voiceNote}
              </p>
            )}
            {voiceError && (
              <p className="text-sm text-red-600 flex items-center gap-2 mt-2">
                <AlertCircle className="h-4 w-4" /> {voiceError}
              </p>
            )}
          </div>
        </CardContent>
      </Card>
      </section>

      {usage}

      {error && (
        <p className="text-sm text-red-600 flex items-center gap-2">
          <AlertCircle className="h-4 w-4" />
          {error}
        </p>
      )}

      {/* Compliance note */}
      {/* py-0 gap-0 (wave 159 round QZ, lane VB): the Card's own py-6 and gap-6 sat on top of the content's p-4 — two empty bands. */}
      <Card className="gap-0 border-amber-200 bg-amber-50/50 py-0" data-testid="ai-call-checks">
        {/* Body size (lane WI): 12px brown on cream was the smallest, densest text on the page. */}
        <CardContent className="p-4 text-sm text-amber-900 space-y-1">
          <p className="font-medium">Checked automatically on every AI call:</p>
          <ul className="list-disc pl-5 space-y-0.5">
            <li><strong>Quiet hours:</strong> calls are placed only 8am–9pm in the person&apos;s local time (from their area code).</li>
            <li><strong>Recording notice:</strong> &ldquo;this call may be recorded&rdquo; opens the assistant&apos;s first message, which covers the states that require everyone&apos;s consent.</li>
            <li><strong>Do-not-call and opt-outs:</strong> contacts on the do-not-call list, and contacts who asked not to be called, are skipped.</li>
            {/* Plain words (lane WE): "(STIR/SHAKEN)" and "properly attested" are the carriers' terms; the meaning is unchanged —
                the carrier, not this page, verifies caller ID — and the term stays as the tooltip for a person talking to a carrier. */}
            <li title="Carriers call this STIR/SHAKEN"><strong>Verified caller ID:</strong> the phone carrier marks your calls as verified when it can confirm the number is yours to call from.</li>
          </ul>
        </CardContent>
      </Card>

      {/* Advanced — paths most brokerages never need; the numbered steps above are the way in. */}
      <details className="rounded-xl border bg-card px-4 shadow-sm">
        {/* 44px (lane WG), and the sibling settings pages' Card edge. */}
        <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">Advanced: agent numbers, your own Twilio account, and numbers you already own</summary>
        <div className="space-y-4 pb-4 pt-1">
          {/* Auto-provision toggle */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Give each new agent a number automatically</CardTitle>
              <CardDescription className="text-xs">
                {/* Lane VB: this said the admin "assigns it below with Add a number you already own" — which refuses a number
                    already bought for the brokerage. The buy now names its owner: "Add a number" on that agent's row. */}
                When on, each new agent gets a local number in their preferred area code when they join. When off, agents
                request a number on Website and telephone settings, and an admin buys it for them there: &ldquo;Add a
                number&rdquo; on the agent&apos;s row opens step 1 for that agent.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex items-center justify-between gap-4">
              <div className="text-sm">
                <p className="font-medium">
                  {settings.autoProvisionPhoneNumbers ? "Automatic agent numbers are on" : "Automatic agent numbers are off"}
                </p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {/* Wave 152 (lane 152A): this line hard-coded a guessed per-number price and "billed to brokerage" for
                      EVERY subscriber. The truth is the plan's number allowance this page already reads (the Add a Number
                      card above): numbers inside the plan are included, and the sentence for those beyond it is the one both
                      phone pages speak (numberOverageSentence, lib/billing/phone-plan.ts) — no price this card did not read. */}
                  {settings.autoProvisionPhoneNumbers
                    ? `Each new agent gets a number on signup. Numbers within your plan are included${allowance ? ` (${allowance.activeNumbers} of ${allowance.includedNumbers} in use). ${numberOverageSentence(allowance.overageNumberCents)}` : "."}`
                    : "Agents request a number; an admin buys it and assigns it."}
                </p>
              </div>
              <Switch
                checked={settings.autoProvisionPhoneNumbers}
                disabled={isPending || !settings.canChangeSettings}
                onCheckedChange={handleAutoProvisionToggle}
                aria-label="Give each new agent a number automatically"
              />
            </CardContent>
          </Card>
          {advanced}
        </div>
      </details>
    </div>
  )
}
