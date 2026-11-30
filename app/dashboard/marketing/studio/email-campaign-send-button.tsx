"use client"

// "Send now" for ONE email campaign (wave 157, lane 157O.3 — owner D26: the manual email send is a real product door). It calls
// app/actions/email-campaigns.ts sendEmailCampaign ONLY — the gated door (the campaign's own people or a tenant admin, the session
// tenant, one receipt per campaign) that hands the campaign to the ONE sender the send-email-campaigns cron also uses, so every
// message still rides the consent-gated dispatchEmail. Nothing here sends by itself and nothing here talks to a provider.
// The person confirms first; the server's refusal is shown verbatim (a missing sender, an empty audience, the copy check), and
// the button stays so they can fix the cause and send again. A campaign already sending or sent never shows the button.
import { useState, useTransition } from "react"
import { Button } from "@/components/ui/button"
import { Loader2, Send } from "lucide-react"
import { sendEmailCampaign } from "@/app/actions/email-campaigns"

export function EmailCampaignSendButton({ campaignId, campaignName, onDone }: { campaignId: string; campaignName: string; onDone: (message: string) => void }) {
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)

  const send = () => {
    if (!window.confirm(`Send "${campaignName}" now to its audience? This cannot be undone.`)) return
    setError(null)
    startTransition(async () => {
      const result = await sendEmailCampaign(campaignId)
      if (!result?.success) {
        setError((result as { error?: string })?.error ?? "The campaign was not sent.")
        return
      }
      const r = result as { sent?: number; failed?: number; recipientCount?: number }
      onDone(typeof r.sent === "number" ? `Sent to ${r.sent} of ${r.recipientCount ?? r.sent} recipients${r.failed ? ` (${r.failed} not delivered)` : ""}.` : "Campaign sent.")
    })
  }

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <Button size="sm" className="h-8" disabled={pending} onClick={send}>
        {pending ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <Send className="h-3.5 w-3.5 mr-1.5" />}
        Send now
      </Button>
      {error ? <span className="text-xs text-destructive">{error}</span> : null}
    </span>
  )
}
