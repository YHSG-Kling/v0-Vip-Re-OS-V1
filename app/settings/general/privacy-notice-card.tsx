"use client"

// Settings → General → "Privacy notice" (wave 157, lane 157R.2, owner ruling D07). The signed-in person's OWN evidence, four facts
// kept apart: the notice version SHOWN to them, their ACKNOWLEDGMENT of it, each purpose-specific CONSENT, and its REVOCATION.
// The notice text is counsel's: until an approved version is active this card says PENDING OWNER / COUNSEL APPROVAL and records
// nothing. Opening an active notice here records that it was shown (the text is on screen when that is recorded).

import { useCallback, useEffect, useState, useTransition } from "react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Shield } from "lucide-react"
import {
  getPrivacyNoticeStatusAction, recordPrivacyNoticeShownAction, acknowledgePrivacyNoticeAction,
  consentToPrivacyPurposeAction, revokePrivacyConsentAction,
} from "@/app/actions/privacy/privacy-notice"

type Status = Awaited<ReturnType<typeof getPrivacyNoticeStatusAction>>
const PURPOSE_LABEL: Record<string, string> = { tcpa_consent: "Consent purpose: texts and calls (terms in the notice above)", cookie_policy: "Consent purpose: cookies and analytics (terms in the notice above)" }

export function PrivacyNoticeCard() {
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
