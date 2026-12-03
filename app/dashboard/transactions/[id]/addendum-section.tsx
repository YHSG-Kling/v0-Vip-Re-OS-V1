"use client"

// app/dashboard/transactions/[id]/addendum-section.tsx — WAVE 157 (lane 157O.1, owner ruling D01 as amended).
//
// The deal page's mount of the ONE proposed-addendum panel (app/dashboard/offers/outside-offer-threads.tsx AddendumSignaturePanel —
// extended there, not rebuilt here). Before this, the panel lived only on the offers card, which lists an agent's own offers, so the
// transaction coordinator assigned to the deal had no surface at all. Every decision — who may propose, submit, approve, deny or
// send — is the server's (lib/esign/addendum-signature-request.ts); this wrapper only holds the page's messages.

import { useState } from "react"
import { useRouter } from "next/navigation"
import { AddendumSignaturePanel } from "@/app/dashboard/offers/outside-offer-threads"

export function AddendumSection({ transactionId, offerId }: { transactionId: string; offerId: string | null }) {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  return (
    <section className="rounded-lg border border-border bg-card p-4 space-y-2">
      <h2 className="text-sm font-semibold">Addenda for signature</h2>
      {error && <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">{error}</p>}
      {notice && <p className="rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">{notice}</p>}
      <AddendumSignaturePanel
        thread={{ offerId, transactionId }}
        onChanged={async () => { router.refresh() }}
        onError={setError}
        onNotice={setNotice}
      />
    </section>
  )
}
