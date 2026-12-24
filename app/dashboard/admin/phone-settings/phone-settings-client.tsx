"use client"

import { useState, useTransition, type ReactNode } from "react"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Switch } from "@/components/ui/switch"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Volume2, CheckCircle2, AlertCircle, Loader2, Plus, Search, Mic } from "lucide-react"
import { A2pRegistrationCard } from "./a2p-card"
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
}

/** The recorded consent's state, in words (never the stored token). */
const CONSENT_STATE_WORDS: Record<IsaVoiceConsentStatus["consentState"], string> = {
  live: "Consent is on record.", revoked: "Consent was withdrawn.", missing: "No consent is recorded.", expired: "The consent has expired.",
  unknown: "The consent record couldn't be read.", not_needed: "No consent is needed.",
}

function StepHeading({ n, title, hint }: { n: number; title: string; hint?: string }) {
  return (
    <div className="flex items-start gap-3">
      <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-600 text-xs font-semibold text-white" aria-hidden="true">{n}</span>
      <div>
        <h2 className="text-base font-semibold">{title}</h2>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
    </div>
  )
}

/** The uses the ISA voice consent box grants by default — the phone use is the one this page exists for. */
const ISA_DEFAULT_USES = ["ai_isa_phone"]

export function PhoneSettingsClient({ initialSettings, genericVoices, allowanceStatus, isaVoiceConsent = null, portInAgents = [], advanced = null }: Props) {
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
      const res = await suggestLocalNumbersAction({ areaCode: areaCode.trim() || undefined, includeTollFree })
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
      const res = await purchaseBrokerageNumberAction({ phoneNumber })
      if (res.success) {
        setAddNoteOk(
          `${res.phoneNumber} added${res.billing === "overage" ? ` (+${dollars(res.monthlyOverageCents)}/mo overage)` : " — included in your plan"}.${res.registration ? ` ${res.registration}` : ""}`,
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

  // The number search — Add a Number's body, unchanged, now the Pick path of the one step-1 card (lane SD). It keeps its anchor.
  const numberSearch = (
    <div id="pick-a-number" className="space-y-4">
      {/* One sentence on both phone pages (wave 159 round QZ, lane TF): this said "beyond that they're metered overage" while
          Website and telephone settings said no price is set — numberOverageSentence words the plan's own rate for both. */}
      <p className="text-xs text-muted-foreground">
        Numbers inside your plan are included.{allowance ? ` ${numberOverageSentence(allowance.overageNumberCents)}` : ""}
      </p>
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
            <Button onClick={handleSuggestLocal} disabled={searching} className="gap-1.5">
              {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
              Find local numbers
            </Button>
            <Button onClick={handleSearchNumbers} disabled={searching || areaCode.trim().length !== 3} variant="outline" className="gap-1.5">
              Exact area code only
            </Button>
          </div>
          <label className="flex items-start gap-2 text-xs text-muted-foreground">
            <input type="checkbox" className="mt-0.5" checked={includeTollFree} onChange={(e) => setIncludeTollFree(e.target.checked)} />
            Also show toll-free numbers (local numbers are answered more often and register for business texting more simply)
          </label>
          {searchAnchor && <p className="text-xs text-muted-foreground">Searching near: {searchAnchor}</p>}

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
                    Add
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
        <StepHeading n={1} title="Get your main number" hint="Pick a new local number, or port the number your clients already call. Business texting registration starts on its own once a number exists." />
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
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Volume2 className="h-4 w-4 text-purple-600" />
            Default AI calling voice
          </CardTitle>
          <CardDescription className="text-xs">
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
          <div className="mb-3 rounded border p-3 text-xs space-y-1" data-testid="isa-voice-consent">
            <p className="font-medium">Voice consent</p>
            {!consentStatus ? (
              <p className="text-amber-700">The consent for this voice couldn't be checked right now, so calls use a standard AI voice. Reload to try again.</p>
            ) : consentStatus.voiceKind !== "clone" ? (
              <p className="text-muted-foreground">{consentStatus.voiceKind === "stock" ? "A standard AI voice is selected — it is nobody's cloned voice and needs no consent." : "No ISA voice is selected — calls use the platform's standard AI voice."}</p>
            ) : consentStatus.speaksOnCalls ? (
              <p className="text-green-700">Consent on record: this cloned voice may speak on calls. Uses granted: {consentStatus.allowedUses.map((u) => consentStatus.useLabels[u] ?? u).join(", ") || "—"}.</p>
            ) : (
              <p className="text-amber-700">
                {CONSENT_STATE_WORDS[consentStatus.consentState]}{" "}
                {consentStatus.refusalMessage} Calls use {consentStatus.neutralVoiceLabel ?? "a standard AI voice"} until this is resolved.
              </p>
            )}
            {consentStatus && (clonesAllowed ? (
              <p className="text-muted-foreground">
                {consentStatus.provider.statement
                  ? <>To record a cloned voice, its owner says: &ldquo;{consentStatus.provider.statement}&rdquo;</>
                  : "The spoken consent statement for cloned voices is not on record yet."}
              </p>
            ) : (
              <p className="text-muted-foreground">Recording a cloned voice is paused: the spoken-consent step it needs is not switched on yet. Stock voices work normally.</p>
            ))}
          </div>
          <div className="grid grid-cols-1 min-[420px]:grid-cols-2 sm:grid-cols-4 gap-2">
            {genericVoices.map((v) => {
              const isSelected = settings.defaultIsaVoiceId === v.id
              return (
                <div
                  key={v.id}
                  className={`p-2 rounded border-2 text-xs transition-colors ${
                    isSelected ? "border-purple-500 bg-purple-50" : "border-border"
                  }`}
                >
                  <button
                    onClick={() => handleVoiceChoice(v.id)}
                    disabled={isPending}
                    aria-pressed={isSelected}
                    className="w-full text-left"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-medium">{v.name}</span>
                      <span className="text-[10px] text-muted-foreground capitalize">{v.gender}</span>
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-0.5 line-clamp-2">{v.description}</p>
                  </button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="w-full mt-2 h-7 text-xs gap-1.5"
                    onClick={() => previewVoice(v.id)}
                    disabled={previewLoading !== null}
                    aria-label={`Preview ${v.name}`}
                  >
                    {previewLoading === v.id ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Volume2 className="h-3 w-3" />
                    )}
                    Preview
                  </Button>
                </div>
              )
            })}
          </div>
          {previewError && <p className="mt-2 text-xs text-red-600">{previewError}</p>}
          {settings.defaultIsaVoiceId && (
            <Button
              size="sm"
              variant="ghost"
              className="text-xs mt-3"
              onClick={() => handleVoiceChoice(null)}
              disabled={isPending}
            >
              Clear (use the platform default)
            </Button>
          )}

          {/* Record a custom voice → clone → set as ISA voice. Offered only while the consent step it needs is switched on. */}
          <div className="mt-4 border-t pt-4">
            {!clonesAllowed && !recording ? (
              <p className="text-xs text-muted-foreground">Recording a custom voice opens once spoken consent can be recorded.</p>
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

      {error && (
        <p className="text-sm text-red-600 flex items-center gap-2">
          <AlertCircle className="h-4 w-4" />
          {error}
        </p>
      )}

      {/* Compliance note */}
      <Card className="bg-amber-50/50 border-amber-200">
        <CardContent className="p-4 text-xs text-amber-900 space-y-1">
          <p className="font-medium">Checked automatically on every AI call:</p>
          <ul className="list-disc pl-5 space-y-0.5">
            <li><strong>Quiet hours:</strong> calls are placed only 8am–9pm in the person&apos;s local time (from their area code).</li>
            <li><strong>Recording notice:</strong> &ldquo;this call may be recorded&rdquo; opens the assistant&apos;s first message, which covers the states that require everyone&apos;s consent.</li>
            <li><strong>Do-not-call and opt-outs:</strong> contacts on the do-not-call list, and contacts who asked not to be called, are skipped.</li>
            <li><strong>Caller ID verification (STIR/SHAKEN):</strong> handled by the phone carrier for properly attested numbers.</li>
          </ul>
        </CardContent>
      </Card>

      {/* Advanced — paths most brokerages never need; the numbered steps above are the way in. */}
      <details className="rounded-lg border p-4">
        <summary className="cursor-pointer text-sm font-semibold">Advanced: agent numbers, your own Twilio account, and numbers you already own</summary>
        <div className="mt-4 space-y-4">
          {/* Auto-provision toggle */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Give each new agent a number automatically</CardTitle>
              <CardDescription className="text-xs">
                When on, each new agent gets a local number in their preferred area code when they join. When off, agents
                request a number on Website and telephone settings, and an admin buys it in step 1 and assigns it below with
                &ldquo;Add a number you already own&rdquo;.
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
                disabled={isPending}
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
