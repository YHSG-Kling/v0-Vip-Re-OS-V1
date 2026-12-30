"use client"

// The account-deletion request door (wave 160 LP2). The server action decides who may ask; this only asks.
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { requestAccountDeletion } from "@/app/actions/support"

export function AccountDeletionCard() {
  const [open, setOpen] = useState(false)
  const [scope, setScope] = useState<"seat" | "tenant">("seat")
  const [confirmEmail, setConfirmEmail] = useState("")
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const submit = async () => {
    setBusy(true)
    setError(null)
    const r = await requestAccountDeletion({ scope, confirmEmail }).catch(() => ({ ok: false as const, error: "Your request could not be recorded. Please try again." }))
    setBusy(false)
    if (!r.ok) return setError(r.error)
    setDone(r.already
      ? "Your earlier request is still open. Nothing has been deleted."
      : "Your request is recorded. Support acknowledges it within 2 business days and completes it, or writes why not, within 30 days. Nothing has been deleted yet.")
  }
  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Delete account</CardTitle></CardHeader>
      <CardContent className="space-y-3 text-sm">
        {done ? <p role="status">{done}</p> : !open ? (
          <Button variant="outline" onClick={() => setOpen(true)}>Ask for deletion</Button>
        ) : (
          <>
            <p className="text-muted-foreground">This records a request. It does not delete anything now. Some records must be kept by law.</p>
            <label className="flex gap-2"><input type="radio" name="deletion-scope" checked={scope === "seat"} onChange={() => setScope("seat")} /> My own account</label>
            <label className="flex gap-2"><input type="radio" name="deletion-scope" checked={scope === "tenant"} onChange={() => setScope("tenant")} /> The whole brokerage account (brokerage owner only)</label>
            <label className="block">Type your account email to confirm
              <input type="email" value={confirmEmail} onChange={(e) => setConfirmEmail(e.target.value)} className="mt-1 block w-full rounded-md border border-border bg-background p-2" />
            </label>
            {error && <p role="alert" className="text-destructive">{error}</p>}
            <Button variant="outline" disabled={busy || !confirmEmail} onClick={submit}>Send the request</Button>
          </>
        )}
      </CardContent>
    </Card>
  )
}
