"use client"

import { SettingsCommandStrip } from "@/app/dashboard/settings/components/os/settings-command-strip"
import { ProviderHealthRadar } from "@/app/dashboard/settings/components/os/provider-health-radar"
import { SetupCompletenessPanel } from "@/app/dashboard/settings/components/os/setup-completeness-panel"
import { BrandingOutputPanel } from "@/app/dashboard/settings/components/os/branding-output-panel"
import { AccountingCommissionPanel } from "@/app/dashboard/settings/components/os/accounting-commission-panel"
import { UserAccessPanel } from "@/app/dashboard/settings/components/os/user-access-panel"
import { NotificationDefaultsPanel } from "@/app/dashboard/settings/components/os/notification-defaults-panel"
import { ProviderActionPanel } from "@/app/dashboard/settings/components/os/provider-action-panel"
import { SettingsBatchMaintenancePanel } from "@/app/dashboard/settings/components/os/settings-batch-maintenance-panel"


import { IsaAutoRespondSettings } from "@/app/components/isa/IsaAutoRespondSettings"
// HeldMessageWindowPanel: merged into this file from app/dashboard/settings/components/held-message-window-panel.tsx (wave 157, lane 157P) — see the end of this file.
// PrelistingPresellPanel: merged into this file from app/dashboard/settings/components/prelisting-presell-panel.tsx (wave 157, lane 157P) — see the end of this file.
import { VoiceAccessSettings } from "@/app/components/settings/VoiceAccessSettings"
import { LeadRoutingPanel } from "./components/lead-routing-panel"
import { ClosingGiftPolicyPanel } from "./components/closing-gift-policy-panel"
import { ProhibitedPhrasesPanel } from "./components/prohibited-phrases-panel"
import type { CapAnniversaryBasis } from "@/lib/commission/cap-resolver"

interface ProviderData {
  id: string
  providerName: string
  providerType: string
  status: "active" | "error" | "inactive" | "pending"
  lastError?: string | null
  lastHealthCheckAt?: string | null
}

interface SetupItem {
  key: string
  label: string
  completed: boolean
  href: string
  priority: "high" | "medium" | "low"
}

interface UserStats {
  totalUsers: number
  /** Plan SEATS in use — partners and the system actor never consume one. */
  seatCount: number
  seatLimit: number | null
  seatOverridden: boolean
  planTier: string | null
  activeUsers: number
  adminCount: number
  brokerCount: number
  agentCount: number
  coordinatorCount: number
}

interface NotificationSettings {
  emailEnabled: boolean
  smsEnabled: boolean
  pushEnabled: boolean
  activeRulesCount: number
  totalRulesCount: number
}

interface BrandingData {
  logoUrl?: string | null
  primaryColor?: string | null
  accentColor?: string | null
  tagline?: string | null
  emailSignatureHtml?: string | null
  letterheadHtml?: string | null
  wizardCompleted: boolean
}

interface AccountingStatus {
  quickbooksConnected: boolean
  xeroConnected: boolean
  lastSyncAt?: string | null
  syncErrors: number
}

interface CommissionSettings {
  defaultSplitPct: number
  /**
   * `brokerages.default_cap_amount` (m461) in dollars, or null for UNCAPPED.
   * This was a hardcoded `null` on the server page until the cap setting existed,
   * so the panel's Cap Amount tile could never draw. See the note in page.tsx.
   */
  capAmount?: number | null
  /** `brokerages.default_cap_anniversary_basis` — which 12-month window the cap
   *  resets on. A cap amount without its reset schedule is only half a setting. */
  capAnniversaryBasis: CapAnniversaryBasis
  hasStructures: boolean
  structureCount: number
}

interface SettingsControlOSClientProps {
  providers: ProviderData[]
  totalIntegrations: number
  healthyCount: number
  errorCount: number
  pendingCount: number
  setupItems: SetupItem[]
  completionPct: number
  userStats: UserStats
  notificationSettings: NotificationSettings
  brandingData: BrandingData
  accountingStatus: AccountingStatus
  commissionSettings: CommissionSettings
  brokerageId: string
  isaSettings: {
    current: Record<string, unknown>
    existing: Record<string, unknown>
  }
}

export function SettingsControlOSClient({
  providers,
  totalIntegrations,
  healthyCount,
  errorCount,
  pendingCount,
  setupItems,
  completionPct,
  userStats,
  notificationSettings,
  brandingData,
  accountingStatus,
  commissionSettings,
  brokerageId,
  isaSettings,
}: SettingsControlOSClientProps) {
  // Provider test action (placeholder - would call real action)
  const handleTestProvider = async (providerId: string) => {
    // In production, this would call a real server action
    return { success: true }
  }

  // Provider reconnect action (placeholder - would call real action)
  const handleReconnectProvider = async (providerId: string) => {
    // In production, this would call a real server action
    return { success: true }
  }

  // Maintenance task action (placeholder - would call real action)
  const handleRunTask = async (taskKey: string) => {
    // In production, this would call a real server action
    return { success: true }
  }

  return (
    <div className="container mx-auto p-6 space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Settings Control Center</h1>
        <p className="text-muted-foreground mt-1">
          Configure your brokerage operations from one command center
        </p>
      </div>

      {/* Command Strip */}
      <SettingsCommandStrip />

      {/* Main Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {/* Setup Completeness - Full width on mobile */}
        <div className="md:col-span-2 lg:col-span-1">
          <SetupCompletenessPanel items={setupItems} completionPct={completionPct} />
        </div>

        {/* Provider Health */}
        <ProviderHealthRadar
          providers={providers.map((p) => ({
            id: p.id,
            provider_name: p.providerName,
            provider_type: p.providerType,
            status: p.status,
            last_error: p.lastError,
            last_health_check_at: p.lastHealthCheckAt,
          }))}
          totalIntegrations={totalIntegrations}
          healthyCount={healthyCount}
          errorCount={errorCount}
          pendingCount={pendingCount}
        />

        {/* User Access */}
        <UserAccessPanel stats={userStats} />

        {/* Branding */}
        <BrandingOutputPanel branding={brandingData} />

        {/* Accounting & Commission */}
        <AccountingCommissionPanel
          accounting={accountingStatus}
          commission={commissionSettings}
        />

        {/* Notifications */}
        <NotificationDefaultsPanel settings={notificationSettings} />

        {/* Provider Actions */}
        <ProviderActionPanel
          providers={providers.map((p) => ({
            id: p.id,
            providerName: p.providerName,
            providerType: p.providerType,
            status: p.status,
            lastError: p.lastError,
          })) as any}
          onTestProvider={handleTestProvider}
          onReconnectProvider={handleReconnectProvider}
        />

        {/* Maintenance Tasks */}
        <SettingsBatchMaintenancePanel onRunTask={handleRunTask} />

        {/* AI-ISA Auto-Response Settings */}
        <IsaAutoRespondSettings
          brokerageId={brokerageId}
          currentSettings={isaSettings.current as any}
          existingAdditionalSettings={isaSettings.existing}
        />

        {/* Wave 157 (157R.2, D08): how long a held outbound message waits for an approver before it expires (never sent). */}
        <HeldMessageWindowPanel />

        {/* Pre-listing presell approvals + the optional postal kit (wave 157, lane 157M.3; owner rulings 5 + 7). */}
        <PrelistingPresellPanel />

        {/* Voice Assistant Access — management-controlled staff expansion */}
        <VoiceAccessSettings />

        {/* Lead Routing — the DEFAULT assignment method (m305). Per-rule methods
            live on the assignment-rules page; this is the one that decides every
            contact no rule matches, which is most of them, and it used to be
            hardcoded. Broker + admin only, which is already this page's gate. */}
        <LeadRoutingPanel />

        {/* Showing Requirements — whether the buyer financial gate applies before
            a showing is set or scheduled (m377). Off for every brokerage until a
            broker turns it on here; the engine that enforces it was already built
            and, until m377, ran on no path at all. Broker + admin only, which is
            already this page's gate. */}
        <ShowingFinancialGatePanel />

        {/* Closing gift policy (wave 157, lane 157N; D30) — budgeted provider or manual reminder at the walkthrough. */}
        <ClosingGiftPolicyPanel />

        {/* Prohibited Words — the brokerage's OWN additions to the federal Fair
            Housing catalogue (m454 added prohibited_phrases.brokerage_id; NULL is
            the platform list, a set id is a tenant's own words). The federal rows
            are listed read-only because RLS refuses a tenant write against them.
            Two columns wide: it carries a list and a form, not a single control.
            The same panel also renders on /compliance/settings, which is where the
            settings command strip's "Compliance" button goes and the only such
            surface a COMPLIANCE OFFICER can reach — this page is broker + admin
            only, while RLS grants phrase writes to is_compliance_officer_role()
            as well. */}
        <div className="md:col-span-2">
          <ProhibitedPhrasesPanel />
        </div>
      </div>
    </div>
  )
}

// ═══ MOVED HERE VERBATIM from app/dashboard/settings/components/held-message-window-panel.tsx (wave 157, lane 157P) — that file is deleted; this file was its only importer. ═══
// Its imports this file did not already have:
import { useEffect, useState, useTransition } from "react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Clock } from "lucide-react"
import { getHeldSendExpiryPolicyAction, setHeldSendExpiryDaysAction } from "@/app/actions/command-center"
// WAVE 157 (lane 157R.2 round 2, owner ruling D08 — "30 days is the initial policy default, configurable under restrictions").
// The REVIEW WINDOW of a held outbound message, set where the brokerage already decides that outbound messages wait for an approver
// (Settings → the AI-ISA "require admin approval before send" card sits directly above). One number, 7–90 days. The server action
// (app/actions/command-center.ts setHeldSendExpiryDaysAction) enforces the same approver gate and the same range, and versions the
// policy; this panel renders nothing for a seat the action refuses.


type Policy = Extract<Awaited<ReturnType<typeof getHeldSendExpiryPolicyAction>>, { ok: true }>

function HeldMessageWindowPanel() {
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

// ═══ MOVED HERE VERBATIM from app/dashboard/settings/components/prelisting-presell-panel.tsx (wave 157, lane 157P) — that file is deleted; this file was its only importer. ═══
// Its imports this file did not already have:
import { Video } from "lucide-react"
import { getPrelistingPresellPolicyAction, setPrelistingPresellPolicyAction } from "@/app/actions/command-center"
import { Switch } from "@/components/ui/switch"
import { ShieldCheck, AlertTriangle } from "lucide-react"
import { toast } from "sonner"
import { getShowingFinancialGateSetting, setShowingFinancialGateRequired } from "@/app/actions/settings/showing-financial-gate-setting"

// TOMBSTONE: app/dashboard/settings/components/showing-financial-gate-panel.tsx merged here (its one importer); this file is the survivor.
/**
 * app/dashboard/settings/components/showing-financial-gate-panel.tsx
 * ─────────────────────────────────────────────────────────────────────────────
 * WHETHER A BUYER MUST BE FINANCIALLY VERIFIED BEFORE A SHOWING (m377).
 *
 * OWNER RULING: "the gate should be included as a setting choice from the tenant
 * if they want to block the financial verification before setting or scheduling
 * a showing."
 *
 * The verification engine — pre-approval, proof of funds, lender intro, agent
 * confirmation, plus expiry — was already built and was enforced on no path at
 * all. This switch is what makes it real, for this brokerage only.
 *
 * The control reads its own outcome: it loads the saved value, it reports the
 * server's error verbatim when a save is refused, and it only shows the new
 * state after the server confirms it. A toggle that flips optimistically and
 * silently fails to persist is how a brokerage ends up believing its buyers are
 * gated when they are not.
 */

export function ShowingFinancialGatePanel() {
  const [required, setRequired] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  useEffect(() => {
    let cancelled = false
    getShowingFinancialGateSetting().then((r) => {
      if (cancelled) return
      if (!r.ok) {
        // Do not present an unknown value as "off" — say we could not read it.
        setLoadError(r.error ?? "Could not load this setting.")
      } else {
        setRequired(r.required)
      }
      setLoading(false)
    })
    return () => { cancelled = true }
  }, [])

  function toggle(next: boolean) {
    startTransition(async () => {
      const res = await setShowingFinancialGateRequired(next)
      if (!res.ok) {
        toast.error(res.error ?? "Could not save this setting.")
        return // state unchanged — the switch still shows what is actually saved
      }
      setRequired(next)
      toast.success(
        next
          ? "Buyers must now be financially verified before a showing can be scheduled."
          : "Showings no longer require financial verification.",
      )
    })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <ShieldCheck className="h-4 w-4" />
          Showing Requirements
        </CardTitle>
        <CardDescription>
          Whether a buyer must have their financing confirmed before your team can
          set or schedule a showing for them.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {loadError ? (
          <div className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
            <span>{loadError}</span>
          </div>
        ) : null}

        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <Label htmlFor="require-financial-verification">
              Require financial verification before a showing
            </Label>
            <p className="text-xs text-muted-foreground">
              Counts as verified: a pre-approval letter, proof of funds, a lender
              introduction, or an agent confirming the buyer&apos;s financials —
              and it must not have expired.
            </p>
          </div>
          <Switch
            id="require-financial-verification"
            checked={required}
            onCheckedChange={toggle}
            disabled={loading || isPending || !!loadError}
          />
        </div>

        {/* Turning this on changes live behaviour for real customers. Say so
            plainly and only once it is actually on. */}
        {required && (
          <div className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
            <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
            <span>
              This is on. Showing requests, agent-scheduled showings and client
              self-booking are all <strong>refused</strong> for a buyer who is not
              verified. The refusal tells the buyer exactly what is missing, and
              every block is recorded on the buyer&apos;s timeline. Showings
              already on the calendar are not affected.
            </span>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

// WAVE 157 (lane 157M.3, owner rulings 5 + 7). The tenant's RECORDED pre-listing presell approval mode and the optional postal kit,
// set where the brokerage already decides that outbound messages wait for an approver (beside the held-message window panel). The
// server actions (app/actions/command-center.ts get/setPrelistingPresellPolicyAction) enforce the same seats this panel shows: an
// approver seat changes the release modes, a seat that may commit the brokerage's spend changes the postal kit. The panel renders
// nothing for a seat the action refuses, and greys out the part the server says this seat may not change.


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

function PrelistingPresellPanel() {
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
