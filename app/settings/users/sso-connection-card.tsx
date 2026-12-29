"use client"

// Settings → Users → "SSO / SAML" card. Lives on the Users surface because
// SSO is TEAM ACCESS policy — who signs in and how — and this page is already
// the brokerage-admin-gated access-management home (roles, seats). The
// brokerage connects its IdP's SAML metadata to its email domain, then PROVES it owns that domain by publishing one TXT
// record at its own DNS provider (owner ruling Q3, wave 159 lane Y7B — the platform hosts no tenant domain, and nothing is
// pointed at us). States are honest end-to-end: Proof needed, Connected (proven AND Supabase returned a provider id — never
// faked), Paused (the proof lapsed), Paused for re-proof (a connection set up before proof was required), Error (incl. the
// flagship "SAML is not enabled on this Supabase project" plan boundary), Turned off, and Unavailable (the owner has not yet
// applied the database update the proof needs).

import { useEffect, useState } from "react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { KeyRound, Copy, Check, RefreshCw, Loader2, ShieldCheck } from "lucide-react"
import {
  getSsoPanel,
  configureSsoAction,
  verifySsoDomainAction,
  checkSsoStatusAction,
  approveSsoSubdomainAction,
  revokeSsoSubdomainAction,
  disableSsoAction,
  type SsoPanel,
  type SsoConnectionView,
} from "@/app/actions/tenant-sso"
import { StatusChip } from "@/app/components/shared/StatusChip"

const PHASE_CHIP: Record<string, { label: string; cls: string }> = {
  proof_needed: { label: "Proof needed", cls: "bg-amber-50 text-amber-700 border-amber-200" },
  proven_not_connected: { label: "Proven, not connected", cls: "bg-amber-50 text-amber-700 border-amber-200" },
  connected:    { label: "Connected",    cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  paused:       { label: "Paused",       cls: "bg-amber-50 text-amber-700 border-amber-200" },
  quarantined:  { label: "Paused for re-proof", cls: "bg-orange-50 text-orange-700 border-orange-200" },
  turned_off:   { label: "Turned off",   cls: "bg-gray-50 text-gray-600 border-gray-200" },
  error:        { label: "Error",        cls: "bg-red-50 text-red-700 border-red-200" },
  unavailable:  { label: "Unavailable",  cls: "bg-gray-50 text-gray-600 border-gray-200" },
}

// `StatusChip` — same-body census, round 4 (2026-09-09, lane FC): DELETED,
// byte-identical to app/components/shared/StatusChip.tsx (imported above).
// This file's own chip map stays local — only the component moved.

type Busy = "save" | "verify" | "check" | "disable" | "approve" | "revoke" | null

export function SsoConnectionCard() {
  const [panel, setPanel] = useState<SsoPanel | null>(null)
  const [emailDomain, setEmailDomain] = useState("")
  const [metadataUrl, setMetadataUrl] = useState("")
  const [subdomain, setSubdomain] = useState("")
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState<Busy>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)

  useEffect(() => {
    getSsoPanel().then((r) => { if (r.ok) setPanel(r.panel) }).catch(() => {})
  }, [])

  if (!panel) return null

  const conn = panel.connection
  const live = panel.proofAvailable && !panel.demoWorkspace
  const showForm = panel.canManage && panel.tierAllowed && live && (editing || !conn)

  function copy(value: string) {
    navigator.clipboard.writeText(value)
    setCopied(value)
    setTimeout(() => setCopied(null), 2000)
  }

  async function run(kind: Exclude<Busy, null>, fn: () => Promise<{ ok: true; connection: SsoConnectionView; message?: string } | { ok: false; error: string }>, after?: () => void) {
    if (busy) return
    setBusy(kind); setError(null); setNotice(null)
    try {
      const r = await fn()
      if (r.ok) { setPanel((p) => p && { ...p, connection: r.connection }); setNotice(r.message ?? null); after?.() }
      else setError(r.error)
    } catch { setError("Something went wrong — try again") }
    setBusy(null)
  }

  const onSave = () => run("save", () => configureSsoAction(emailDomain, metadataUrl), () => { setEditing(false); setEmailDomain(""); setMetadataUrl("") })
  const onVerify = () => run("verify", () => verifySsoDomainAction())
  const onCheck = () => run("check", () => checkSsoStatusAction())
  const onDisable = () => run("disable", () => disableSsoAction())
  const onApprove = () => run("approve", () => approveSsoSubdomainAction(subdomain), () => setSubdomain(""))
  const onRevoke = (d: string) => run("revoke", () => revokeSsoSubdomainAction(d))

  const linkCls = "inline-flex items-center gap-1 text-[11px] disabled:opacity-50"

  return (
    <Card className="rounded-lg border-vip-sand bg-white shadow-none">
      <CardHeader className="pb-3">
        <div className="flex items-center gap-2">
          <KeyRound className="h-4 w-4 text-indigo-600" />
          <CardTitle role="heading" aria-level={2} className="font-display text-lg font-semibold text-vip-midnight">SSO / SAML</CardTitle>
          {conn && <StatusChip status={conn.phase} map={PHASE_CHIP} />}
        </div>
        <CardDescription>
          Let everyone on your brokerage's email domain sign in through your identity provider
          (Okta, Microsoft Entra ID, Google Workspace…). Password and magic-link sign-in stay available.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!panel.tierAllowed ? (
          <p className="text-sm text-muted-foreground">
            Enterprise SSO is available on the Brokerage and Multi-Location plans. On {panel.tierLabel}{" "}
            plan, your team signs in with email &amp; password or magic links — nothing about sign-in breaks
            on any plan.
          </p>
        ) : (
          <>
            {/* WAVE 159 round QZ (lane FI — the review: deployment internals, a database-update note and a loopback ACS
                URL were shown to a broker owner). A customer reads ONE line about whether they can use single sign-on; the
                operator's reasons and the identity-provider values sit behind "Technical details" until SSO can actually
                be set up here. */}
            {!live && (
              <p className="text-sm text-vip-ink" data-testid="sso-unavailable">
                {panel.demoWorkspace
                  ? "This is a demo workspace, so single sign-on can't be connected here."
                  : "Single sign-on isn't available yet. Your team keeps signing in with email and password or magic links."}
              </p>
            )}
            {live && !panel.adminConfigured && panel.unconfiguredNote && (
              <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded px-2.5 py-2">
                {panel.unconfiguredNote}
              </p>
            )}

            {/* ── Existing connection ─────────────────────────────────── */}
            {conn && !editing && (
              <div className="rounded border p-3 space-y-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-medium">{conn.emailDomain}</span>
                  <StatusChip status={conn.phase} map={PHASE_CHIP} />
                  {panel.canManage && live && (
                    <span className="ml-auto flex items-center gap-2">
                      {conn.phase !== "turned_off" && (
                        <button onClick={onVerify} disabled={busy !== null} className={`${linkCls} text-indigo-600 hover:text-indigo-800`}>
                          <ShieldCheck className={`h-3 w-3 ${busy === "verify" ? "animate-pulse" : ""}`} />
                          Verify
                        </button>
                      )}
                      {conn.phase === "connected" && (
                        <button onClick={onCheck} disabled={busy !== null} className={`${linkCls} text-indigo-600 hover:text-indigo-800`}>
                          <RefreshCw className={`h-3 w-3 ${busy === "check" ? "animate-spin" : ""}`} />
                          Check status
                        </button>
                      )}
                      <button
                        onClick={() => { setEditing(true); setEmailDomain(conn.emailDomain); setMetadataUrl(conn.metadataUrl); setError(null); setNotice(null) }}
                        disabled={busy !== null}
                        className={`${linkCls} text-gray-600 hover:text-gray-900`}
                      >
                        Edit
                      </button>
                      {conn.phase !== "turned_off" && (
                        <button onClick={onDisable} disabled={busy !== null} className={`${linkCls} text-red-600 hover:text-red-800`}>
                          {busy === "disable" ? "Turning off…" : "Turn off"}
                        </button>
                      )}
                    </span>
                  )}
                </div>
                <p className="text-xs text-muted-foreground break-all">Identity provider metadata: {conn.metadataUrl}</p>

                {conn.phase === "connected" && (
                  <p className="text-xs text-emerald-700">
                    Connected — people signing in with an @{conn.emailDomain} address can use "Sign in with SSO" on the login page
                    {conn.activatedAt ? ` (since ${new Date(conn.activatedAt).toLocaleDateString()})` : ""}. Keep the TXT record
                    published: ownership is re-checked regularly, and sign-in pauses if the record disappears or your domain
                    changes hands.
                  </p>
                )}
                {conn.phase === "quarantined" && (
                  <p className="text-xs text-orange-700">
                    Paused for re-proof. This connection was set up before domain ownership had to be proven, so it signs no one
                    in until you prove you own {conn.emailDomain}: publish the TXT record below at your DNS provider, then press
                    Verify. Nothing about the connection was deleted — once proven, it picks up where it left off.
                  </p>
                )}
                {conn.phase === "paused" && (
                  <p className="text-xs text-amber-700">
                    Paused — ownership of {conn.emailDomain} could no longer be confirmed. Publish the TXT record below (it may
                    be a new value) and press Verify.
                  </p>
                )}
                {conn.phase === "proof_needed" && (
                  <p className="text-xs text-amber-700">
                    Saved. Single sign-on for @{conn.emailDomain} starts only after you prove your organization owns the domain:
                    publish the TXT record below at your DNS provider (where your domain's records are managed), then press
                    Verify. No sign-ins are routed until then. You do not point your domain or website at us.
                  </p>
                )}
                {conn.phase === "proven_not_connected" && (
                  <p className="text-xs text-amber-700">
                    Ownership of {conn.emailDomain} is proven, but the link to your identity provider is not set up yet on this
                    deployment. Press Verify to try again; no sign-ins are routed until it is connected.
                  </p>
                )}
                {conn.phase === "turned_off" && (
                  <p className="text-xs text-muted-foreground">
                    Turned off — SSO is not offered at login. Edit and save to turn it back on.
                  </p>
                )}
                {conn.phase === "error" && conn.errorDetail && (
                  <p className="text-xs text-red-700">{conn.errorDetail}</p>
                )}

                {/* ── The TXT record to publish ─────────────────────────── */}
                {conn.challenge && conn.phase !== "turned_off" && (
                  <div className="rounded bg-gray-50 border p-2 space-y-1 text-[11px]">
                    <p className="font-semibold text-gray-700">
                      {conn.challenge.proven ? "Ownership record (keep it published)" : "Publish this TXT record"}
                    </p>
                    {[
                      { label: "Type", value: "TXT" },
                      { label: "Name (host)", value: conn.challenge.recordName },
                      { label: "Value", value: conn.challenge.recordValue },
                    ].map((e) => (
                      <div key={e.label}>
                        <span className="text-muted-foreground">{e.label}</span>
                        <div className="font-mono text-gray-800 break-all flex items-center gap-1">
                          {e.value}
                          {e.label !== "Type" && (
                            <button onClick={() => copy(e.value)} className="text-gray-500 hover:text-gray-700 shrink-0" aria-label={`Copy ${e.label}`}>
                              {copied === e.value ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                    {!conn.challenge.proven && (
                      <p className="text-muted-foreground">
                        Publish it on that exact name, not as an alias. This value can be used once, for this workspace only, and
                        expires on {new Date(conn.challenge.expiresAt).toLocaleDateString()} — after that a new one is issued.
                      </p>
                    )}
                  </div>
                )}
                {conn.lastCheck && (
                  <p className="text-[11px] text-muted-foreground">
                    Last check {new Date(conn.lastCheck.at).toLocaleString()}: {conn.lastCheck.result}
                  </p>
                )}

                {/* ── Subdomains (each approved by name) ───────────────── */}
                {conn.domainProven && (
                  <div className="border-t pt-2 space-y-1.5">
                    <p className="text-[11px] font-semibold text-gray-700">Subdomains</p>
                    <p className="text-[11px] text-muted-foreground">
                      Only {conn.emailDomain} itself signs in. If your team also uses addresses on a subdomain (for example
                      east.{conn.emailDomain}), approve each one by name.
                    </p>
                    {conn.subdomains.filter((s) => s.approved).map((s) => (
                      <div key={s.domain} className="flex items-center gap-2 text-[11px]">
                        <span className="font-mono">{s.domain}</span>
                        {panel.canManage && live && (
                          <button onClick={() => onRevoke(s.domain)} disabled={busy !== null} className={`${linkCls} text-red-600 hover:text-red-800`}>
                            Remove
                          </button>
                        )}
                      </div>
                    ))}
                    {panel.canManage && live && (
                      <div className="flex items-center gap-2">
                        <Input
                          className="h-7 text-xs"
                          placeholder={`east.${conn.emailDomain}`}
                          value={subdomain}
                          onChange={(e) => setSubdomain(e.target.value)}
                        />
                        <Button size="sm" variant="outline" onClick={onApprove} disabled={busy !== null || !subdomain.trim()}>
                          {busy === "approve" && <Loader2 className="h-3 w-3 mr-1 animate-spin" />}
                          Approve
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* ── Configure form ──────────────────────────────────────── */}
            {showForm && (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="sso-domain">Company email domain</Label>
                  <Input
                    id="sso-domain"
                    placeholder="yourbrokerage.com"
                    value={emailDomain}
                    onChange={(e) => setEmailDomain(e.target.value)}
                  />
                  <p className="text-[11px] text-muted-foreground">
                    The domain after the @ in your team's work email. Public providers (gmail.com,
                    yahoo.com…) and shared suffixes (co.uk, github.io…) can't be used — SSO claims every sign-in on the domain.
                    You will prove you own it with one DNS record.
                  </p>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="sso-metadata">IdP SAML metadata URL</Label>
                  <Input
                    id="sso-metadata"
                    placeholder="https://your-idp.example.com/app/metadata.xml"
                    value={metadataUrl}
                    onChange={(e) => setMetadataUrl(e.target.value)}
                  />
                  <p className="text-[11px] text-muted-foreground">
                    From your identity provider's SAML app — https only.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Button onClick={onSave} disabled={busy !== null || !emailDomain.trim() || !metadataUrl.trim()} size="sm">
                    {busy === "save" && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                    {conn ? "Save" : "Connect SSO"}
                  </Button>
                  {conn && (
                    <Button variant="outline" size="sm" onClick={() => { setEditing(false); setError(null) }} disabled={busy !== null}>
                      Cancel
                    </Button>
                  )}
                </div>
              </div>
            )}

            {!panel.canManage && (
              <p className="text-xs text-muted-foreground">Only brokerage admins can configure SSO.</p>
            )}

            {notice && <p className="text-xs text-emerald-700">{notice}</p>}
            {error && <p className="text-xs text-red-700">{error}</p>}

            {/* ── IdP setup values ────────────────────────────────────── */}
            {live && panel.canManage && (panel.acsUrl || panel.entityId) && (
              <div className="border-t pt-3 space-y-1.5">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Values for your identity provider
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Create a SAML app in your IdP and paste these in exactly, then save the app's metadata URL above. Sign-ins
                  are accepted only from that provider, for this audience, on your proven domain.
                </p>
                {[
                  panel.acsUrl && { label: "ACS URL (Single Sign-On URL)", value: panel.acsUrl },
                  panel.entityId && { label: "Entity ID (Audience URI)", value: panel.entityId },
                ].filter(Boolean).map((entry) => {
                  const e = entry as { label: string; value: string }
                  return (
                    <div key={e.label} className="text-[11px]">
                      <span className="text-muted-foreground">{e.label}</span>
                      <div className="font-mono text-gray-800 break-all flex items-center gap-1">
                        {e.value}
                        <button onClick={() => copy(e.value)} className="text-gray-500 hover:text-gray-700 shrink-0" aria-label={`Copy ${e.label}`}>
                          {copied === e.value ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                        </button>
                      </div>
                    </div>
                  )
                })}
                <p className="text-[11px] text-muted-foreground">
                  If SAML sign-in isn't enabled for this workspace, the connection shows an Error state instead of
                  pretending to work.
                </p>
              </div>
            )}

            {!live && panel.canManage && (panel.proofUnavailableNote || panel.unconfiguredNote || panel.acsUrl || panel.entityId) && (
              <details className="rounded border border-gray-200 px-2.5 py-2 text-[11px] text-muted-foreground">
                <summary className="cursor-pointer text-xs font-medium text-gray-700">Technical details</summary>
                <div className="mt-2 space-y-1.5">
                  {!panel.proofAvailable && panel.proofUnavailableNote && <p>{panel.proofUnavailableNote}</p>}
                  {!panel.adminConfigured && panel.unconfiguredNote && <p>{panel.unconfiguredNote}</p>}
                  {panel.acsUrl && <p className="break-all">ACS URL (Single Sign-On URL): <span className="font-mono">{panel.acsUrl}</span></p>}
                  {panel.entityId && <p className="break-all">Entity ID (Audience URI): <span className="font-mono">{panel.entityId}</span></p>}
                </div>
              </details>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}
