'use client';

import { useEffect, useState } from 'react';
import { getGlobalSettings } from '@/app/actions/settings/global-settings-actions'; // wave 159 (159P): get-global-settings.ts merged there
import {
  getBrokerageIdentity,
  type BrokerageIdentity,
} from '@/app/actions/settings/brokerage-identity';
import { GeneralSettingsForm } from '@/app/components/settings/GeneralSettingsForm';
// PrivacyNoticeCard: merged into this file from app/settings/general/privacy-notice-card.tsx (wave 157, lane 157P) — see the end of this file.

export default function GeneralSettingsPage() {
  const [settings, setSettings] = useState<any>(null);
  // The brokerage's own row. Loaded separately from global_settings because it
  // IS a separate row on a separate table with its own RLS policy — identity
  // (name, DBA, license, address) lives on `brokerages`; workspace formatting
  // lives on `global_settings`. A failure to read one must not blank the other,
  // so the error is carried alongside rather than replacing the page.
  const [identity, setIdentity] = useState<BrokerageIdentity | null>(null);
  const [identityError, setIdentityError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const loadSettings = async () => {
      try {
        const [data, identityResult] = await Promise.all([
          getGlobalSettings(),
          getBrokerageIdentity(),
        ]);
        setSettings(data);
        // Destructured, not assumed: "could not read" and "nothing set" are
        // different answers and the card says which one it got.
        setIdentity(identityResult.data);
        setIdentityError(identityResult.error);
      } catch (err) {
        setError('Failed to load settings');
      } finally {
        setLoading(false);
      }
    };

    loadSettings();
  }, []);

  if (loading) {
    return <div className="text-center py-12">Loading...</div>;
  }

  if (error) {
    return <div className="text-red-600">{error}</div>;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold text-gray-900">General</h1>
        <p className="text-gray-600 mt-2">
          Your brokerage&rsquo;s legal name, DBA, license and full office address, plus the time
          zone and date format used across your workspace and every client-facing surface (portal,
          emails, documents, disclosures).
        </p>
      </div>
      <GeneralSettingsForm
        initialData={settings}
        initialIdentity={identity}
        identityError={identityError}
      />
      {/* Solo / team workspaces only: the declared affiliation + adoption requests (wave 141A). */}
      <BrokerageAffiliationCard />
      {/* Wave 157 (157R.2, D07): the signed-in person's own privacy notice evidence — shown, acknowledged, consented, revoked. */}
      <PrivacyNoticeCard />
    </div>
  );
}

// ═══ MOVED HERE VERBATIM from app/settings/general/privacy-notice-card.tsx (wave 157, lane 157P) — that file is deleted; this file was its only importer. ═══
// Its imports this file did not already have:
import { useCallback, useTransition } from "react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Shield } from "lucide-react"
import { getPrivacyNoticeStatusAction, recordPrivacyNoticeShownAction, acknowledgePrivacyNoticeAction, consentToPrivacyPurposeAction, revokePrivacyConsentAction } from "@/app/actions/privacy/privacy-notice"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Building2, Loader2 } from "lucide-react"
import { getBrokerageAffiliationPanelAction, declareBrokerageAffiliationAction, type AffiliationPanel } from "@/app/actions/settings/brokerage-affiliation"
import { listIncomingTransferRequestsAction, respondToBrokerageTransferAction, type TransferRequestView } from "@/app/actions/brokerage-transfer"

// TOMBSTONE: app/settings/general/brokerage-affiliation-card.tsx merged here (its one importer); this file is the survivor.
// Settings → General → "Brokerage affiliation" (wave 141A). Rendered only for a
// solo / team workspace (an org tier IS the brokerage). Two halves of the one
// identity rule (lib/kernel/brokerage-identity.ts):
//   · the affiliated brokerage the subscriber DECLARES — business context on
//     their own workspace, never a link to another tenant;
//   · adoption requests ADDRESSED TO THIS WORKSPACE by a brokerage on the
//     platform — the owner consents (their statement is recorded as evidence)
//     or declines. Consent runs the migration immediately; the result is shown.

function BrokerageAffiliationCard() {
  const [panel, setPanel] = useState<AffiliationPanel | null>(null)
  const [requests, setRequests] = useState<TransferRequestView[]>([])
  const [name, setName] = useState("")
  const [licenseNumber, setLicenseNumber] = useState("")
  const [licenseState, setLicenseState] = useState("")
  const [city, setCity] = useState("")
  const [state, setState] = useState("")
  const [statement, setStatement] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const reload = async () => {
    const [p, r] = await Promise.all([getBrokerageAffiliationPanelAction(), listIncomingTransferRequestsAction()])
    if (p.ok) {
      setPanel(p.panel)
      const a = p.panel.affiliation
      if (a) { setName(a.name); setLicenseNumber(a.license_number ?? ""); setLicenseState(a.license_state ?? ""); setCity(a.city ?? ""); setState(a.state ?? "") }
    }
    if (r.ok) setRequests(r.requests)
  }
  useEffect(() => { reload().catch(() => {}) }, [])

  if (!panel || !panel.applicable) return null

  const save = () => {
    setError(null); setNotice(null)
    startTransition(async () => {
      const r = await declareBrokerageAffiliationAction({ name, licenseNumber: licenseNumber || null, licenseState: licenseState || null, city: city || null, state: state || null })
      if (!r.ok) { setError(r.error); return }
      setNotice("Saved. This is context for your disclosures — your workspace stays your own.")
      await reload()
    })
  }
  const respond = (id: string, decision: "consent" | "decline") => {
    setError(null); setNotice(null)
    startTransition(async () => {
      const r = await respondToBrokerageTransferAction({ requestId: id, decision, statement })
      if (!r.ok) { setError(r.error ?? "Could not record your answer"); return }
      if (decision === "decline") setNotice("Declined. The brokerage has been told.")
      else if (r.completed) setNotice("Done — your workspace now belongs to the brokerage. Sign in again to see it.")
      else setNotice(`Consent recorded. The migration stalled at ${r.stalledAt?.replace(/_/g, " ") ?? "a step"}${r.migrationError ? `: ${r.migrationError}` : ""}. The brokerage has been notified and can retry.`)
      setStatement("")
      await reload()
    })
  }

  const open = requests.filter((r) => r.status === "requested")
  const history = requests.filter((r) => r.status !== "requested")

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base"><Building2 className="h-4 w-4" /> Brokerage affiliation</CardTitle>
        <CardDescription>
          The brokerage you hang your license with. Shown on your disclosures and documents. Declaring a name never
          links your workspace to another account — a brokerage on the platform can adopt your workspace only with your
          explicit consent below.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="space-y-3">
          {panel.columnMissing ? <p className="text-sm text-amber-700">Declared affiliations cannot be saved yet — this feature is finishing its rollout.</p> : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1 sm:col-span-2">
              <Label htmlFor="aff-name">Brokerage name</Label>
              <Input id="aff-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={160} placeholder="Harbor Realty — Northside office" />
            </div>
            <div className="space-y-1"><Label htmlFor="aff-lic">Brokerage license number</Label><Input id="aff-lic" value={licenseNumber} onChange={(e) => setLicenseNumber(e.target.value)} maxLength={64} /></div>
            <div className="space-y-1"><Label htmlFor="aff-lic-state">License state</Label><Input id="aff-lic-state" value={licenseState} onChange={(e) => setLicenseState(e.target.value.toUpperCase())} maxLength={2} placeholder="FL" /></div>
            <div className="space-y-1"><Label htmlFor="aff-city">City</Label><Input id="aff-city" value={city} onChange={(e) => setCity(e.target.value)} maxLength={120} /></div>
            <div className="space-y-1"><Label htmlFor="aff-state">State</Label><Input id="aff-state" value={state} onChange={(e) => setState(e.target.value.toUpperCase())} maxLength={2} placeholder="FL" /></div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={save} disabled={pending || panel.columnMissing || name.trim().length < 2}>{pending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}Save affiliation</Button>
            {panel.affiliation ? <p className="text-xs text-muted-foreground">Declared {new Date(panel.affiliation.declared_at).toLocaleDateString()}</p> : null}
          </div>
        </div>

        <div className="space-y-3">
          <p className="text-sm font-medium">Adoption requests</p>
          {open.length === 0 ? <p className="text-sm text-muted-foreground">No brokerage has asked to adopt your workspace.</p> : null}
          {open.map((r) => (
            <div key={r.id} className="space-y-2 rounded-md border p-3">
              <p className="text-sm"><strong>{r.targetName ?? "A brokerage"}</strong> asks to adopt your workspace as its {r.targetRole.replace(/_/g, " ")}.{r.reason ? ` "${r.reason}"` : ""}</p>
              <p className="text-xs text-muted-foreground">
                If you consent: your contacts, deals, listings, campaigns and media move to the brokerage, your individual
                billing stops at the effective time (no double billing, nothing refunded or charged that you did not agree to),
                and this workspace is archived — never deleted.
              </p>
              <div className="space-y-1">
                <Label htmlFor={`consent-${r.id}`}>Your statement (recorded as evidence)</Label>
                <Input id={`consent-${r.id}`} value={statement} onChange={(e) => setStatement(e.target.value)} placeholder={`I, the owner of this workspace, consent to joining ${r.targetName ?? "this brokerage"}.`} maxLength={1000} />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button onClick={() => respond(r.id, "consent")} disabled={pending || statement.trim().length < 8}>{pending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}Consent and move my workspace</Button>
                <Button variant="outline" onClick={() => respond(r.id, "decline")} disabled={pending}>Decline</Button>
              </div>
            </div>
          ))}
          {history.length > 0 ? (
            <ul className="space-y-1 text-xs text-muted-foreground">
              {history.map((r) => <li key={r.id}>{r.targetName ?? "A brokerage"} · {r.status}{r.completedAt ? ` · ${new Date(r.completedAt).toLocaleDateString()}` : ""}</li>)}
            </ul>
          ) : null}
          {error ? <p className="text-sm text-red-600">{error}</p> : null}
          {notice ? <p className="text-sm text-emerald-700">{notice}</p> : null}
        </div>
      </CardContent>
    </Card>
  )
}

// Settings → General → "Privacy notice" (wave 157, lane 157R.2, owner ruling D07). The signed-in person's OWN evidence, four facts
// kept apart: the notice version SHOWN to them, their ACKNOWLEDGMENT of it, each purpose-specific CONSENT, and its REVOCATION.
// The notice text is counsel's: until an approved version is active this card says PENDING OWNER / COUNSEL APPROVAL and records
// nothing. Opening an active notice here records that it was shown (the text is on screen when that is recorded).


type Status = Awaited<ReturnType<typeof getPrivacyNoticeStatusAction>>
const PURPOSE_LABEL: Record<string, string> = { tcpa_consent: "Consent purpose: texts and calls (terms in the notice above)", cookie_policy: "Consent purpose: cookies and analytics (terms in the notice above)" }

function PrivacyNoticeCard() {
  const [status, setStatus] = useState<Status | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const load = useCallback(async () => {
    const s = await getPrivacyNoticeStatusAction()
    setStatus(s)
    if (s.ok && s.notice.state === "active" && !s.shown) {
      const shown = await recordPrivacyNoticeShownAction()
      if (shown.ok) setStatus(await getPrivacyNoticeStatusAction())
    }
  }, [])
  useEffect(() => { void load() }, [load])

  const act = (fn: () => Promise<{ ok: boolean; error?: string }>) => startTransition(async () => {
    setError(null)
    const r = await fn()
    if (!r.ok) setError(r.error ?? "Nothing was recorded.")
    await load()
  })

  if (!status) return null
  if (!status.ok) return <Card><CardHeader><CardTitle className="text-base">Privacy notice</CardTitle><CardDescription>{status.error}</CardDescription></CardHeader></Card>
  const n = status.notice
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base"><Shield className="h-4 w-4" /> Privacy notice</CardTitle>
        <CardDescription>
          {n.state === "active" ? `${n.notice.name} — version ${n.notice.version}` : n.state === "pending" ? `${status.pendingLabel}. ${n.reason}` : `The privacy notice could not be read: ${n.error}`}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {n.state === "active" && (
          <>
            {n.notice.bodyText && <div className="max-h-56 overflow-auto rounded border bg-muted/30 p-3 whitespace-pre-wrap text-xs">{n.notice.bodyText}</div>}
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-muted-foreground">Shown to you: {status.shown ? "yes" : "not yet"} · Acknowledged: {status.acknowledged ? "yes" : "no"}</span>
              {!status.acknowledged && <Button size="sm" variant="outline" disabled={pending || !status.shown} onClick={() => act(() => acknowledgePrivacyNoticeAction())}>I have read this notice</Button>}
            </div>
            <p className="text-xs text-muted-foreground">Acknowledging the notice is not consent. Each consent below is a separate choice you can withdraw at any time.</p>
          </>
        )}
        <div className="space-y-2">
          {Object.entries(status.consents).map(([purpose, c]) => (
            <div key={purpose} className="flex flex-wrap items-center justify-between gap-2 rounded border p-2">
              <span>{PURPOSE_LABEL[purpose] ?? purpose}: <span className="font-medium">{c.state === "consented" ? `consented (version ${c.version})` : c.state === "revoked" ? "withdrawn" : c.state === "unreadable" ? "could not be read" : "no consent"}</span></span>
              {c.state === "consented"
                ? <Button size="sm" variant="outline" disabled={pending} onClick={() => act(() => revokePrivacyConsentAction({ acceptanceId: c.consentId }))}>Withdraw consent</Button>
                : n.state === "active" && <Button size="sm" disabled={pending || !status.shown} onClick={() => act(() => consentToPrivacyPurposeAction({ policyType: purpose as "tcpa_consent" | "cookie_policy", affirmative: true }))}>I consent</Button>}
            </div>
          ))}
        </div>
        {error && <p className="text-xs text-red-600">{error}</p>}
      </CardContent>
    </Card>
  )
}
