"use client"

// The owner's / counsel's approval of a consent wording version (m1291): the exact text on screen is the text that is
// hashed. Nothing here edits a wording — the words live in lib/kernel/compliance/consent-component.ts.

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { approveConsentWordingAction } from "@/app/actions/superadmin/subscription-contracts"
import type { ConsentWordingForApproval } from "@/lib/kernel/compliance/require-contact-consent"

export function ConsentWordingApprovals({ wordings, approvedShas, canWrite }: {
  wordings: ConsentWordingForApproval[]
  /** "<key>:<sha256>" of every active approval. */
  approvedShas: string[]
  canWrite: boolean
}) {
  const router = useRouter()
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  function approve(w: ConsentWordingForApproval) {
    setError(null)
    startTransition(async () => {
      const res = await approveConsentWordingAction({ key: w.key, seenSha256: w.sha256, note: notes[w.key] ?? "" })
      if (!res.ok) { setError(res.error); return }
      router.refresh()
    })
  }

  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">Consent wording</h2>
      <p className="text-xs text-muted-foreground max-w-3xl">
        Each wording stays held until the exact text below is approved. A changed sentence needs its own approval.
      </p>
      {error && <div role="alert" className="rounded border border-red-300 p-3 text-sm text-red-600">{error}</div>}
      {wordings.map((w) => {
        const approved = approvedShas.includes(`${w.key}:${w.sha256}`)
        return (
          <div key={w.key} className="rounded border p-4 space-y-2">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-medium">{w.key}</span>
              <Badge variant="outline">{w.version}</Badge>
              <Badge variant={approved ? "default" : "secondary"}>{approved ? "Approved" : "Held"}</Badge>
            </div>
            <pre className="text-xs text-muted-foreground whitespace-pre-wrap max-h-40 overflow-y-auto border rounded p-2">{w.text}</pre>
            {canWrite && !approved && (
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  aria-label={`Who approved ${w.key}, and when`}
                  className="flex-1 border rounded px-3 py-2 text-sm"
                  placeholder="Who approved this text, and when (owner / counsel, date or reference)"
                  value={notes[w.key] ?? ""}
                  onChange={(e) => setNotes({ ...notes, [w.key]: e.target.value })}
                />
                <Button size="sm" onClick={() => approve(w)} disabled={isPending || !(notes[w.key] ?? "").trim()}>Record approval</Button>
              </div>
            )}
          </div>
        )
      })}
    </section>
  )
}
