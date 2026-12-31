"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { setListingBackupOffersAction } from "@/app/actions/listings-kernel"
import { promoteBackupOffer } from "@/app/actions/buyer-offer/submit-to-compliance"
import { submitForSignature } from "@/app/actions/buyer-offer/submit-for-signature"
import { OfferAgentActions, type OfferAgentActionsState } from "@/app/components/offer/offer-agent-actions"

/**
 * Thin client wrapper around <OfferAgentActions> that:
 *   - holds the current state (so we can optimistically update after the
 *     action returns success)
 *   - calls router.refresh() so the OfferWorkspace below re-renders with the
 *     latest server-side data
 *   - toasts every result so the agent gets immediate feedback
 */
export function OfferActionsBar(props: {
  offerId:      string
  agentUserId:  string
  initialState: OfferAgentActionsState
}) {
  const router = useRouter()
  const [state, setState] = useState<OfferAgentActionsState>(props.initialState)

  return (
    <OfferAgentActions
      offerId={props.offerId}
      agentUserId={props.agentUserId}
      state={state}
      onResult={(r) => {
        if (r.ok) toast.success(r.message)
        else      toast.error(r.message)
        // Pre-roll optimistic state so the buttons unlock immediately. The
        // router.refresh() below pulls the canonical state on the next render.
        if (r.ok) {
          if (r.kind === "accepted") {
            setState(s => ({ ...s, seller_response_type: "accepted", fully_signed_contract_on_file: true }))
          } else if (r.kind === "submit") {
            setState(s => ({ ...s, compliance_passed: true, transaction_id: extractTxId(r.message) ?? "pending" }))
          } else if (r.kind === "counter") {
            setState(s => ({ ...s, seller_response_type: "countered" }))
          } else if (r.kind === "commission") {
            setState(s => ({ ...s, commission_acknowledged: true }))
          }
        }
        // Always pull canonical data so workspace below re-renders
        router.refresh()
      }}
    />
  )
}

function extractTxId(msg: string): string | null {
  const m = msg.match(/Transaction created:\s*([0-9a-f-]{36})/i)
  return m ? m[1] : null
}

/** Backup offers on a listing under contract: the seller's yes or no, and the one action that makes a backup the deal. */
export function BackupOffersPanel(props: {
  listingId: string; offerId: string; accepting: boolean; showings: boolean; setBy: string | null; setAt: string | null
  position: number | null; listingUnderContract: boolean
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  async function run(work: () => Promise<{ success: boolean; error?: string }>, done: string) {
    setBusy(true)
    const r = await work()
    setBusy(false)
    if (r.success) { toast.success(done); router.refresh() }
    else toast.error(r.error ?? "That did not work")
  }
  return (
    <section aria-label="Backup offers" data-backup-panel="" className="rounded-lg border border-border p-3 sm:p-4 space-y-3">
      {props.position && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-base font-semibold text-foreground">Backup offer, position {props.position}</p>
            <p className="text-sm text-muted-foreground">Fully signed and held. It becomes the deal only if the first contract ends.</p>
          </div>
          <Button size="sm" disabled={busy} onClick={() => { if (window.confirm("You are attesting that the seller agreed to make this backup the contract. It is recorded under your name as your statement, not as the seller's signature.")) run(() => promoteBackupOffer({ offerId: props.offerId, sellerAgreed: true }), "Promoted. This backup is now the deal.") }}>I attest the seller agreed: make this the contract</Button>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-foreground">Accepting backup offers: {props.accepting ? "yes" : "no"}{props.setAt ? " (agent attestation)" : ""}</p>
          <p className="text-sm text-muted-foreground">
            {props.setAt ? `Recorded by ${props.setBy ?? "a team member"} on ${new Date(props.setAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })} as the seller's answer. The seller has not signed it.` : "Not set. The default is no."}
            {" "}The seller decides. {props.listingUnderContract ? "A yes shows on the public page only while contingencies are open." : ""}
          </p>
        </div>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => setListingBackupOffersAction({ listingId: props.listingId, accepting: !props.accepting }), "Saved")}>
          {props.accepting ? "Seller says no backups" : "Seller accepts backups"}
        </Button>
      </div>
      {props.accepting && props.listingUnderContract && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">Showings for backups: {props.showings ? "open" : "closed"}. A home under contract is not shown unless you open it.</p>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => setListingBackupOffersAction({ listingId: props.listingId, accepting: true, showings: !props.showings }), "Saved")}>
            {props.showings ? "Close backup showings" : "Open backup showings"}
          </Button>
        </div>
      )}
    </section>
  )
}

/** The held offer's send to the seller's spouse, through the one offer send (submitForSignature). */
export function SendToSpouseButton({ offerId, documentId, name, email, what }: { offerId: string; documentId: string; name: string; email: string; what: string }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  async function send() {
    setBusy(true)
    const r = await submitForSignature({ offerId, spouseDocumentId: documentId, signers: [{ name, email, role: "spouse" }] })
    setBusy(false)
    if (!r.success) { toast.error(r.error ?? "That did not send"); return }
    const link = "handoff" in r ? r.handoff?.urls[0]?.url : undefined
    if (link) window.open(link, "_blank", "noopener")
    toast.success(r.message ?? "Sent")
    router.refresh()
  }
  return <Button className="w-full min-h-11 whitespace-normal" disabled={busy} onClick={send}>Send {name} {what} to sign</Button>
}
