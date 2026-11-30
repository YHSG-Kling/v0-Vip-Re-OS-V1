"use client"

// WAVE 157 (lane 157I): "Visit our website" — the signed-in client's own hand-off to their agent's website. The link is minted
// only on click, by app/actions/portal-site-handoff.ts (the client themselves only), and recognizes them on that site.

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { portalSiteHandoffLinkAction } from "@/app/actions/portal-site-handoff"

export function VisitWebsiteButton({ contactId }: { contactId: string }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function open() {
    setBusy(true)
    setError(null)
    try {
      const r = await portalSiteHandoffLinkAction(contactId)
      if (!r.ok) { setError(r.error); return }
      window.open(r.url, "_blank", "noopener,noreferrer")
    } catch {
      setError("The website link could not be opened.")
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex flex-col items-end">
      <Button size="sm" variant="outline" onClick={open} disabled={busy}>Visit our website</Button>
      {error ? <span className="text-xs text-muted-foreground mt-1">{error}</span> : null}
    </div>
  )
}
