"use client"

// app/dashboard/offers/outside-offer-threads.tsx
// ─────────────────────────────────────────────────────────────────────────────
// THE AGENT'S OUTSIDE-OFFER INBOX (wave 143, lane 143A). One card per offer made
// on a listing that is NOT in this brokerage's system: send the packet to the
// verified outside listing agent, read what came back, and run the rounds.
//
// Everything here is a thin caller of app/actions/buyer-offer/outside-offer-loop.ts
// — tenancy, authority and every rule (recipient verified before anything leaves,
// only the COUNTER is sent on a counter-back, an acceptance needs a contract both
// parties signed, an unverified sender needs an explicit acknowledgement) live in
// those actions. This file decides nothing; it shows the platform's refusals
// in the agent's words and never presents the AI's reading as the record.
//
// The platform NEVER accepts, signs or creates a transaction from an email: the
// buttons below only ask the agent to CONFIRM what a reply means.

import { useEffect, useState, useTransition } from "react"
import { cn } from "@/lib/utils"
import {
  listOutsideOffers,
  sendOutsideOffer,
  createOutsideCounterBack,
  confirmOutsideReply,
  respondToOutsideCounter,
  type OutsideOfferThread,
} from "@/app/actions/buyer-offer/outside-offer-loop"
import { recordContractAddendum } from "@/app/actions/buyer-offer/record-contract-addendum"
// StartOfferButton is DEFINED at the end of this file (MOVED FROM ./start-offer-button.tsx, wave 159 QZ lane FK) — its imports:
import Link from "next/link"
import { getContacts } from "@/app/actions/contacts"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
// WAVE 152 (lane 152F): the requested-signatures door for a PROPOSED addendum — every rule lives behind these actions.
import {
  proposeContractAddendum,
  listAddendumSignatures,
  reviewAddendumSignatureRequest,
  requestAddendumSignatures,
  startAddendumSignatureHandoff,
  approveAddendumForSignature,
  voidAddendumSignatureRequest,
  withdrawProposedAddendum,
  fileSignedAddendumCopy,
  // WAVE 157 (lane 157O.1, D01): the coordinator submits the exact revision; the agent approves / denies; an unknown send is reconciled.
  submitAddendumForAgentApproval,
  decideAddendumAgentApproval,
  reconcileAddendumSignatureRequest,
} from "@/app/actions/buyer-offer/request-addendum-signatures"
import { Loader2, Send, Upload, Check, X, AlertTriangle, MailQuestion, PenLine, FileEdit } from "lucide-react"

type Message = OutsideOfferThread["messages"][number]

const CLASS_LABEL: Record<string, string> = {
  acceptance: "Looks like an acceptance",
  counter: "Looks like a counter-offer",
  decline: "Looks like a decline",
  ambiguous: "Unclear — read it yourself",
  acknowledgement: "Acknowledgement only",
  other: "Other",
}

const ACTION_LABEL: Record<string, string> = {
  record_acceptance: "Review the signed contract and record the acceptance",
  record_counter: "Review the seller-signed counter and record it",
  record_decline: "Confirm the decline",
  request_signed_document: "Ask the listing agent for the signed document",
  request_clarification: "Ask the listing agent what they mean",
  review_manually: "Review manually",
  file_only: "Filed — nothing to do",
}

const STATUS_LABEL: Record<string, string> = {
  sent: "Sent",
  send_failed: "Send failed",
  awaiting_agent: "Needs you",
  confirmed: "Confirmed",
  dismissed: "Dismissed",
  quarantined: "Quarantined (sender failed authentication)",
}

const VERIFIED_LABEL: Record<string, string> = {
  mls_published: "MLS-published listing agent",
  agent_confirmed: "Confirmed by you",
}

const btn = "min-h-9 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs font-medium hover:bg-muted/50 disabled:opacity-50 transition-colors inline-flex items-center gap-1"
const btnPrimary = "min-h-9 rounded-md bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50 transition-colors inline-flex items-center gap-1"
const input = "w-full rounded-md border border-border bg-background px-2 py-1.5 text-xs"

function when(at: string | null): string {
  if (!at) return ""
  const d = new Date(at)
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
}

export function OutsideOfferThreads({ initialThreads }: { initialThreads: OutsideOfferThread[] }) {
  const [threads, setThreads] = useState<OutsideOfferThread[]>(initialThreads)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  async function refresh() {
    const res = await listOutsideOffers()
    if (res.success) setThreads(res.threads)
    else setError(res.error ?? "Could not refresh your outside offers.")
  }

  if (threads.length === 0) {
    return (
      // WAVE 159 QZ (lane FF): the empty line names its NEXT STEP — how an outside-listing offer starts — and offers the
      // same "Start an offer" picker as the page header (one flow: the buyer's new-offer page, where the address is entered).
      <div className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground" data-outside-offers-empty>
        <p>No offers on outside listings yet.</p>
        <p className="mx-auto mt-1 max-w-[640px]">
          Next step: start an offer for a buyer, then enter the address of the property listed elsewhere on their offer page. It appears here once it is saved.
        </p>
        {/* The page header's "Start an offer" is the ONE start action; this button names how it differs (wave 159 round QZ,
            lane FR-C) — two unexplained "start" buttons on one screen left a person guessing which to press. */}
        <div className="mt-3 flex justify-center">
          <StartOfferButton variant="outline" label="Start an offer on a home listed by another brokerage" />
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {error && <div className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">{error}</div>}
      {notice && <div className="rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">{notice}</div>}
      {threads.map((t) => (
        <ThreadCard key={t.offerId} thread={t} onChanged={refresh} onError={setError} onNotice={setNotice} />
      ))}
    </div>
  )
}

function ThreadCard({ thread, onChanged, onError, onNotice }: {
  thread: OutsideOfferThread
  onChanged: () => Promise<void>
  onError: (m: string | null) => void
  onNotice: (m: string | null) => void
}) {
  const [isPending, startTransition] = useTransition()
  const [open, setOpen] = useState<"send" | "counter" | null>(null)
  const [recipient, setRecipient] = useState(thread.recipientEmail ?? "")
  const [picked, setPicked] = useState<string[]>(thread.headDocuments.map((d) => d.id))
  const [confirmRecipient, setConfirmRecipient] = useState(false)
  const [needsConfirm, setNeedsConfirm] = useState<string | null>(null)
  const [note, setNote] = useState("")
  const [cPrice, setCPrice] = useState("")
  const [cClosing, setCClosing] = useState("")
  const [cEarnest, setCEarnest] = useState("")
  const [cNotes, setCNotes] = useState("")
  const [uploading, setUploading] = useState(false)
  const [bothSigned, setBothSigned] = useState(false)

  const headSent = thread.messages.some((m) => m.direction === "outbound" && m.status === "sent" && m.headOfferId === thread.headOfferId)
  const sellerSideHead = thread.headIssuedBy === "seller_side"
  // Round QZ pass 6 (lane TB): the buyer is NAMED on the card, in its sentence and on its three answers — "Buyer accepts" over
  // "your buyer offered" left an agent with several buyers not knowing whom to call. No name on record → the words as before.
  const buyerFirst = thread.buyer?.firstName ?? null
  const awaiting = thread.messages.filter((m) => m.direction === "inbound" && m.status === "awaiting_agent")

  function run(fn: () => Promise<void>) {
    onError(null)
    onNotice(null)
    startTransition(async () => {
      try {
        await fn()
      } catch (err) {
        onError((err as Error)?.message ?? "That didn't go through — try again.")
      }
    })
  }

  function doSend() {
    run(async () => {
      const res = await sendOutsideOffer({ offerId: thread.headOfferId, documentIds: picked, recipientEmail: recipient.trim() || undefined, confirmRecipient: confirmRecipient || undefined, note: note.trim() || undefined })
      if (res.needsRecipientConfirmation) { setNeedsConfirm(res.error ?? "This address is not verified."); return }
      if (!res.success) { onError(res.error ?? "The email was not sent."); return }
      setNeedsConfirm(null); setConfirmRecipient(false); setOpen(null)
      onNotice(`Sent to ${res.deliveredTo}.${res.warnings?.length ? ` Note: ${res.warnings.join(" ")}` : ""}`)
      await onChanged()
    })
  }

  function doCounter() {
    const num = (s: string) => (s.trim() === "" ? undefined : Number(s.replace(/[$,]/g, "")))
    const price = num(cPrice), earnest = num(cEarnest)
    if ((price !== undefined && !Number.isFinite(price)) || (earnest !== undefined && !Number.isFinite(earnest))) { onError("Price and earnest money must be numbers."); return }
    run(async () => {
      const res = await createOutsideCounterBack({ parentOfferId: thread.headOfferId, counterPrice: price, closingDate: cClosing.trim() || undefined, earnestMoney: earnest, notes: cNotes.trim() || undefined })
      if (!res.success) { onError(res.error ?? "The counter could not be created."); return }
      setOpen(null)
      onNotice(`Counter (round ${res.round}) created. Attach the counter signed by your buyer, then send it — only the counter is sent.`)
      await onChanged()
    })
  }

  function doRespond(response: "accept" | "reject") {
    run(async () => {
      const res = await respondToOutsideCounter({ counterOfferId: thread.headOfferId, response })
      if (!res.success) { onError(res.error ?? "The response could not be recorded."); return }
      onNotice(response === "accept" ? `Counter accepted on ${buyerFirst ? `${buyerFirst}'s` : "your buyer's"} behalf — it still goes through compliance before any transaction exists.` : "Counter declined.")
      await onChanged()
    })
  }

  async function doUpload(file: File) {
    onError(null); onNotice(null)
    setUploading(true)
    try {
      const body = new FormData()
      body.append("file", file)
      body.append("docType", thread.headIssuedBy === "original" ? "offer_packet" : "counter_offer")
      if (bothSigned && thread.headIssuedBy !== "original") body.append("executedCopy", "true")
      const res = await fetch(`/api/offers/${thread.headOfferId}/upload-document`, { method: "POST", body })
      const json = (await res.json().catch(() => ({}))) as { document_id?: string; error?: string }
      if (!res.ok || !json.document_id) { onError(json.error ?? "The upload failed."); return }
      setPicked((p) => [...p, json.document_id!])
      onNotice("Uploaded. It is being read for signatures — a document that does not show your buyer's signature cannot be sent as a counter.")
      await onChanged()
    } finally {
      setUploading(false)
    }
  }

  return (
    <div className={cn("rounded-lg border px-4 py-3 space-y-3", thread.needsAgent ? "border-amber-300 bg-amber-50/60" : "border-border bg-card")}>
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <p className="text-sm font-medium break-words">{thread.propertyAddress ?? "Outside listing"}</p>
          <p className="text-xs text-foreground break-words" data-offer-buyer="">
            {offerBuyerLabel(thread.buyer)}
            {thread.buyer?.contactId ? (
              <Link href={`/crm/contacts/${thread.buyer.contactId}`} className="font-medium text-primary underline-offset-2 hover:underline">
                {thread.buyer.name ?? "Open the buyer's contact"}
              </Link>
            ) : null}
          </p>
          <p className="text-xs text-muted-foreground">
            Round {thread.headRound} · {thread.headIssuedBy === "buyer" ? "your counter" : thread.headIssuedBy === "seller_side" ? "seller's counter" : "original offer"}
            {/* the stored code is never printed: a seller counter reading "submitted" said nothing about whose move it is (lane SC2) */}
            {thread.headStatus ? ` · ${sellerSideHead && thread.headStatus === "submitted" ? `waiting for ${buyerFirst ? `${buyerFirst}'s` : "your buyer's"} answer` : thread.headStatus.replace(/_/g, " ")}` : ""}
          </p>
          {sellerSideHead && <p className="mt-1 text-sm font-medium break-words" data-counter-terms="">{sellerCounterLine(thread.headTerms, buyerFirst)}</p>}
          <p className="text-xs text-muted-foreground break-words">
            {thread.recipientEmail
              ? <>Listing agent: {thread.recipientEmail}{thread.verifiedBy ? ` (${VERIFIED_LABEL[thread.verifiedBy] ?? thread.verifiedBy})` : " (not yet verified)"}</>
              : "No listing agent email recorded yet."}
          </p>
        </div>
        {thread.needsAgent && (
          <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-xs font-medium uppercase tracking-wide text-amber-800">
            <MailQuestion className="h-3 w-3" /> Reply needs you
          </span>
        )}
      </div>

      {thread.governingError && (
        <p className="text-[11px] text-amber-900 flex items-start gap-1"><AlertTriangle className="h-3 w-3 mt-0.5 shrink-0" /> The contract terms could not be read: {thread.governingError}</p>
      )}
      {thread.governing && (
        <div className="rounded-md border border-border bg-background px-3 py-2 text-xs space-y-1">
          <p className="font-medium">
            Contract as it stands: version {thread.governing.versionNo} ({thread.governing.source})
            {thread.governing.supersededCount > 0 ? ` · ${thread.governing.supersededCount} earlier value${thread.governing.supersededCount === 1 ? "" : "s"} superseded` : ""}
            {thread.governing.pendingCount > 0 ? ` · ${thread.governing.pendingCount} proposed, not yet executed` : ""}
          </p>
          <p className="text-muted-foreground break-words">
            {Object.entries(thread.governing.values).map(([k, v]) => `${k.replace(/_/g, " ")}: ${Array.isArray(v) ? v.join(", ") : v === null ? "none" : String(v)}`).join(" · ") || "No term is named yet."}
          </p>
        </div>
      )}

      {awaiting.map((m) => (
        <ReplyCard key={m.id} message={m} onChanged={onChanged} onError={onError} onNotice={onNotice} />
      ))}

      <div className="flex items-center gap-1.5 flex-wrap">
        {!sellerSideHead && !headSent && (
          <button className={btnPrimary} onClick={() => setOpen(open === "send" ? null : "send")} disabled={isPending}>
            <Send className="h-3 w-3" /> {thread.headIssuedBy === "buyer" ? "Send counter to listing agent" : "Send offer to listing agent"}
          </button>
        )}
        {sellerSideHead && (
          <>
            <button className={btn} onClick={() => doRespond("accept")} disabled={isPending}>
              {isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />} {buyerFirst ?? "Buyer"} accepts
            </button>
            <button className={btn} onClick={() => setOpen(open === "counter" ? null : "counter")} disabled={isPending}>{buyerFirst ?? "Buyer"} counters</button>
            <button className={btn} onClick={() => doRespond("reject")} disabled={isPending}>
              <X className="h-3 w-3" /> {buyerFirst ?? "Buyer"} declines
            </button>
          </>
        )}
        {thread.headIssuedBy !== "original" && thread.headIssuedBy !== "buyer" && (
          <span className="flex items-center gap-2">
            <label className="flex items-center gap-1 text-[11px]"><input type="checkbox" checked={bothSigned} onChange={(e) => setBothSigned(e.target.checked)} /> Signed by both buyer and seller</label>
            <label className={cn(btn, "cursor-pointer", (uploading || !bothSigned) && "opacity-50")}>
              {uploading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Upload className="h-3 w-3" />} Upload the fully signed counter
              <input type="file" accept="application/pdf,image/*" className="hidden" disabled={uploading || !bothSigned}
                onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void doUpload(f) }} />
            </label>
          </span>
        )}
        {(thread.headIssuedBy === "buyer" || thread.headIssuedBy === "original") && !headSent && (
          <label className={cn(btn, "cursor-pointer", uploading && "opacity-50")}>
            {uploading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Upload className="h-3 w-3" />} Attach a document
            <input type="file" accept="application/pdf,image/*" className="hidden" disabled={uploading}
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void doUpload(f) }} />
          </label>
        )}
        {headSent && <span className="text-[11px] text-muted-foreground">This round has been sent — waiting for the listing agent's reply.</span>}
      </div>

      {open === "send" && (
        <div className="rounded-md border border-border bg-background p-3 space-y-2">
          <label className="block text-[11px] font-medium">Listing agent's email
            <input className={cn(input, "mt-1")} value={recipient} onChange={(e) => setRecipient(e.target.value)} placeholder="agent@brokerage.com" />
          </label>
          <fieldset className="space-y-1">
            <legend className="text-[11px] font-medium">Documents to share (sent as secure links that expire in 7 days)</legend>
            {thread.headDocuments.length === 0 && <p className="text-[11px] text-muted-foreground">No documents are filed to this round yet — attach one.</p>}
            {thread.headDocuments.map((d) => (
              <label key={d.id} className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={picked.includes(d.id)} onChange={(e) => setPicked((p) => e.target.checked ? [...p, d.id] : p.filter((x) => x !== d.id))} />
                <span className="truncate">{d.name}</span>
                {d.classification && <span className="text-[10px] text-muted-foreground">{d.classification}</span>}
              </label>
            ))}
          </fieldset>
          <label className="block text-[11px] font-medium">Note to the listing agent (optional)
            <textarea className={cn(input, "mt-1")} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          {needsConfirm && (
            <div className="rounded-md border border-amber-300 bg-amber-50 px-2 py-2 text-xs text-amber-900 space-y-1">
              <p className="flex items-start gap-1"><AlertTriangle className="h-3 w-3 mt-0.5 shrink-0" /> {needsConfirm}</p>
              <label className="flex items-center gap-2"><input type="checkbox" checked={confirmRecipient} onChange={(e) => setConfirmRecipient(e.target.checked)} /> I know this is the listing agent's address.</label>
            </div>
          )}
          <button className={btnPrimary} onClick={doSend} disabled={isPending || picked.length === 0 || !recipient.trim() || (needsConfirm !== null && !confirmRecipient)}>
            {isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <Send className="h-3 w-3" />} Send
          </button>
        </div>
      )}

      {open === "counter" && (
        <div className="rounded-md border border-border bg-background p-3 space-y-2">
          <p className="text-[11px] text-muted-foreground">Change only what your buyer is countering. This creates a new round; the earlier rounds stay on file.</p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <label className="block text-[11px] font-medium">Price<input className={cn(input, "mt-1")} value={cPrice} onChange={(e) => setCPrice(e.target.value)} inputMode="decimal" /></label>
            <label className="block text-[11px] font-medium">Closing date<input className={cn(input, "mt-1")} type="date" value={cClosing} onChange={(e) => setCClosing(e.target.value)} /></label>
            <label className="block text-[11px] font-medium">Earnest money<input className={cn(input, "mt-1")} value={cEarnest} onChange={(e) => setCEarnest(e.target.value)} inputMode="decimal" /></label>
          </div>
          <label className="block text-[11px] font-medium">Notes<textarea className={cn(input, "mt-1")} rows={2} value={cNotes} onChange={(e) => setCNotes(e.target.value)} /></label>
          <button className={btnPrimary} onClick={doCounter} disabled={isPending}>
            {isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />} Create counter
          </button>
        </div>
      )}

      {thread.governing && (
        <AddendumForm thread={thread} onChanged={onChanged} onError={onError} onNotice={onNotice} />
      )}
      {thread.governing && (
        <AddendumSignaturePanel thread={thread} onChanged={onChanged} onError={onError} onNotice={onNotice} />
      )}

      {thread.messages.length > 0 && (
        <details className="text-xs">
          <summary className="cursor-pointer text-muted-foreground">History ({thread.messages.length})</summary>
          <ul className="mt-2 space-y-1">
            {thread.messages.map((m) => (
              <li key={m.id} className="flex items-baseline gap-2 flex-wrap">
                <span className="text-[10px] text-muted-foreground">{when(m.at)}</span>
                <span className="font-medium">{m.direction === "outbound" ? (m.kind === "counter_back" ? "You sent a counter" : "You sent the offer") : "Reply received"}</span>
                <span className="text-muted-foreground">{STATUS_LABEL[m.status] ?? m.status}{m.classification ? ` · ${CLASS_LABEL[m.classification] ?? m.classification}` : ""}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}

/** PURE — what the seller countered, on the card face (round QZ, lane SB: "Buyer accepts / counters / declines" stood over no
 *  price and no term). Every figure is the offer row's own; with no price on the record it says where the terms are. */
function sellerCounterLine(t: OutsideOfferThread["headTerms"] | null | undefined, buyerFirstName?: string | null): string {
  if (!t || t.price === null) return "Seller countered — open History for terms"
  const who = buyerFirstName?.trim() || "your buyer"
  const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 })
  const day = (v: string) => { const d = new Date(v); return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) }
  const head = t.priorPrice === null ? `Seller countered ${usd(t.price)}`
    : t.price === t.priorPrice ? `Seller countered · price unchanged at ${usd(t.price)}`
    : `Seller countered ${usd(t.price)} (${who} offered ${usd(t.priorPrice)})`
  const earnest = t.earnest !== null && t.priorEarnest !== null && t.earnest !== t.priorEarnest ? `earnest money ${usd(t.earnest)} (was ${usd(t.priorEarnest)})` : null
  const closes = t.closingDate ? day(t.closingDate) : null
  const respond = t.respondBy ? day(t.respondBy) : null
  return [head, earnest, closes ? `closes ${closes}` : null, respond ? `respond by ${respond}` : null].filter(Boolean).join(" · ")
}

/** PURE — the lead of the card's "Buyer:" line (lane TB). With a readable name the name itself is the link that follows; with
 *  an id but an unreadable name the line says so (never a stand-in name); with no buyer on the offer, it says that. */
function offerBuyerLabel(b: OutsideOfferThread["buyer"] | null | undefined): string {
  if (!b?.contactId) return "Buyer: not linked to this offer"
  if (!b.name && b.nameError) return `Buyer: ${b.nameError} — `
  return "Buyer: "
}

/** @proofSeam scripts/wave159-sb-guard.ts and scripts/wave159-tb-guard.ts run the sentences; their production caller is the thread card above. */
export const outsideOfferProofSeam = { sellerCounterLine, offerBuyerLabel }

/**
 * An addendum / amendment signed AFTER the contract (a repair credit, a closing-date extension). Upload the signed document, say
 * what day it was signed and which terms it changes — the platform records it only if the document shows BOTH parties' signatures,
 * and it then supersedes the earlier value of exactly those terms (the originals stay on file).
 */
function AddendumForm({ thread, onChanged, onError, onNotice }: {
  thread: OutsideOfferThread
  onChanged: () => Promise<void>
  onError: (m: string | null) => void
  onNotice: (m: string | null) => void
}) {
  const [open, setOpen] = useState(false)
  const [isPending, startTransition] = useTransition()
  const [kind, setKind] = useState<"addendum" | "amendment">("addendum")
  const [documentId, setDocumentId] = useState("")
  const [fileName, setFileName] = useState("")
  const [executedOn, setExecutedOn] = useState("")
  const [effectiveOn, setEffectiveOn] = useState("")
  const [termsText, setTermsText] = useState('{\n  "closing_date": "2026-12-20"\n}')
  // Wave 151 (151K): where each changed term is READ in the signed document — page / field / quoted words, keyed by term.
  const [evidenceText, setEvidenceText] = useState('{\n  "closing_date": { "page": 1, "field": "Closing Date", "quote": "" }\n}')
  const [uploading, setUploading] = useState(false)

  async function upload(file: File) {
    onError(null)
    setUploading(true)
    try {
      const body = new FormData()
      body.append("file", file)
      body.append("docType", kind)
      const res = await fetch(`/api/offers/${thread.offerId}/upload-document`, { method: "POST", body })
      const json = (await res.json().catch(() => ({}))) as { document_id?: string; error?: string }
      if (!res.ok || !json.document_id) { onError(json.error ?? "The upload failed."); return }
      setDocumentId(json.document_id)
      setFileName(file.name)
    } finally {
      setUploading(false)
    }
  }

  function submit() {
    onError(null); onNotice(null)
    let terms: Record<string, unknown>
    try {
      const parsed = JSON.parse(termsText || "{}")
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object")
      terms = parsed as Record<string, unknown>
    } catch {
      onError("The terms must be valid JSON — only the terms the addendum changes.")
      return
    }
    let termEvidence: Record<string, { page?: number | null; field?: string | null; quote?: string | null }> | null = null
    if (evidenceText.trim()) {
      try {
        const parsed = JSON.parse(evidenceText)
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object")
        termEvidence = parsed as typeof termEvidence
      } catch {
        onError("The evidence must be valid JSON — each changed term with its page / field / quote (or clear the box).")
        return
      }
    }
    startTransition(async () => {
      const res = await recordContractAddendum({ offerId: thread.offerId, kind, documentId, terms, executedOn, effectiveOn: effectiveOn || null, termEvidence })
      if (!res.success) { onError(res.error ?? "The addendum could not be recorded."); return }
      setOpen(false); setDocumentId(""); setFileName(""); setEffectiveOn("")
      onNotice(`Recorded as ${kind} ${res.versionNo}. It now governs the terms it changes; the earlier values stay on file.`)
      await onChanged()
    })
  }

  return (
    <div className="space-y-2">
      <button className={btn} onClick={() => setOpen((o) => !o)}>{open ? "Cancel" : "Record a signed addendum"}</button>
      {open && (
        <div className="rounded-md border border-border bg-background p-3 space-y-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label className="block text-[11px] font-medium">Kind
              <select className={cn(input, "mt-1")} value={kind} onChange={(e) => setKind(e.target.value as "addendum" | "amendment")}>
                <option value="addendum">Addendum</option>
                <option value="amendment">Amendment</option>
              </select>
            </label>
            <label className="block text-[11px] font-medium">Date fully signed
              <input className={cn(input, "mt-1")} type="date" value={executedOn} onChange={(e) => setExecutedOn(e.target.value)} />
            </label>
            <label className="block text-[11px] font-medium">Takes effect on (only if the addendum states a date)
              <input className={cn(input, "mt-1")} type="date" value={effectiveOn} onChange={(e) => setEffectiveOn(e.target.value)} />
            </label>
          </div>
          <label className={cn(btn, "cursor-pointer", uploading && "opacity-50")}>
            {uploading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Upload className="h-3 w-3" />} {fileName ? `Signed document: ${fileName}` : "Upload the signed document"}
            <input type="file" accept="application/pdf,image/*" className="hidden" disabled={uploading}
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void upload(f) }} />
          </label>
          <label className="block text-[11px] font-medium">Terms it changes (JSON; null strikes a term)
            <textarea className={cn(input, "mt-1 font-mono")} rows={4} value={termsText} onChange={(e) => setTermsText(e.target.value)} />
          </label>
          <label className="block text-[11px] font-medium">Where each term is read in the signed document (JSON: page, field, quote — a term with none is recorded and flagged for review)
            <textarea className={cn(input, "mt-1 font-mono")} rows={3} value={evidenceText} onChange={(e) => setEvidenceText(e.target.value)} />
          </label>
          <p className="text-[10px] text-muted-foreground">Recorded only if the uploaded document has been read and shows both the buyer's and the seller's signatures. Nothing is signed or accepted for anyone.</p>
          <button className={btnPrimary} onClick={submit} disabled={isPending || !documentId || !executedOn}>
            {isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />} Record
          </button>
        </div>
      )}
    </div>
  )
}

type ProposalView = Awaited<ReturnType<typeof listAddendumSignatures>>["proposals"][number]
type ReviewView = NonNullable<Awaited<ReturnType<typeof reviewAddendumSignatureRequest>>["review"]>
/** The upload door for this contract: the DEAL's when the panel is on a deal (any assigned deal, offer or not), else the offer's. */
const uploadDoorFor = (t: { offerId: string | null; transactionId?: string | null }): string =>
  t.transactionId ? `/api/transactions/${t.transactionId}/upload-document` : `/api/offers/${t.offerId}/upload-document`
type ViewerRole = NonNullable<Awaited<ReturnType<typeof listAddendumSignatures>>["viewerRole"]>

/** WAVE 157 (157O.1, D01): the logical lifecycle the server READS from the proposal and its request, in plain words. */
const LIFECYCLE_WORDS: Record<string, string> = {
  draft: "Draft", proposed_for_agent_review: "Waiting for the agent's approval", agent_approved_revision: "Approved by the agent — ready to send",
  ready_to_send: "Ready to send", sent_to_signers: "Sent to the signers", provider_receipt: "Received by the signers", partially_signed: "Partly signed",
  executed: "Executed", held: "Signed — held for review", outcome_unknown: "Send not confirmed — reconcile first", void: "Void", failed: "Not completed",
}

const TONE: Record<string, string> = {
  neutral: "text-muted-foreground",
  progress: "text-sky-800",
  done: "text-emerald-800",
  attention: "text-amber-900",
}
const LIVE = new Set(["pending", "sent", "partially_signed"])

/**
 * WAVE 152 (lane 152F) — REQUEST SIGNATURES ON A PROPOSED ADDENDUM. Propose the change (the unsigned document + only the terms it
 * changes), review who signs and through what route, send it through your e-sign connection, watch its status, void or resend it,
 * or — with no e-sign connection — download it and file the signed copy. The contract changes only when every required party has
 * signed and the record's checks pass; nothing here signs for anyone.
 */
export function AddendumSignaturePanel({ thread, onChanged, onError, onNotice }: {
  /** WAVE 157 (157O.1): the contract is named by its offer (the offers card) OR its transaction (the deal page). Uploads go through
   *  the offer's upload door, so a deal with no offer on file lists and acts on proposals but cannot upload a new one here. */
  thread: { offerId: string | null; transactionId?: string | null }
  onChanged: () => Promise<void>
  onError: (m: string | null) => void
  onNotice: (m: string | null) => void
}) {
  const [open, setOpen] = useState(false)
  const [proposals, setProposals] = useState<ProposalView[] | null>(null)
  const [viewerRole, setViewerRole] = useState<ViewerRole | null>(null)
  const [isPending, startTransition] = useTransition()
  const [kind, setKind] = useState<"addendum" | "amendment">("addendum")
  const [documentId, setDocumentId] = useState("")
  const [fileName, setFileName] = useState("")
  const [effectiveOn, setEffectiveOn] = useState("")
  const [termsText, setTermsText] = useState('{\n  "closing_date": "2026-12-20"\n}')
  // Where each changed term is READ on the addendum (page / field / quote). The same pages go out for signature, so this becomes the
  // executed version's located evidence (evidence.term_evidence_stated) — without it every changed term is held for review.
  const [evidenceText, setEvidenceText] = useState('{\n  "closing_date": { "page": 1, "field": "Closing Date", "quote": "" }\n}')
  const [uploading, setUploading] = useState(false)

  const contractRef = thread.transactionId ? { transactionId: thread.transactionId } : { offerId: thread.offerId as string }
  async function load() {
    const r = await listAddendumSignatures(contractRef)
    if (r.success) { setProposals(r.proposals); setViewerRole(r.viewerRole ?? null) }
    else onError(r.error ?? "The proposed addenda could not be loaded.")
  }

  async function upload(file: File) {
    onError(null)
    setUploading(true)
    try {
      const body = new FormData()
      body.append("file", file)
      body.append("docType", kind)
      // On the deal page the DEAL's upload door (works with or without an offer on file — wave 157, 157O.1 round 2).
      const res = await fetch(uploadDoorFor(thread), { method: "POST", body })
      const json = (await res.json().catch(() => ({}))) as { document_id?: string; error?: string }
      if (!res.ok || !json.document_id) { onError(json.error ?? "The upload failed."); return }
      setDocumentId(json.document_id)
      setFileName(file.name)
    } finally {
      setUploading(false)
    }
  }

  function propose() {
    onError(null); onNotice(null)
    let terms: Record<string, unknown>
    try {
      const parsed = JSON.parse(termsText || "{}")
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object")
      terms = parsed as Record<string, unknown>
    } catch {
      onError("The terms must be valid JSON — only the terms the addendum would change.")
      return
    }
    let termEvidence: Record<string, { page?: number | null; field?: string | null; quote?: string | null }> | null = null
    if (evidenceText.trim()) {
      try {
        const parsed = JSON.parse(evidenceText)
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object")
        termEvidence = parsed as typeof termEvidence
      } catch {
        onError("The evidence must be valid JSON — each changed term with its page / field / quote (or clear the box).")
        return
      }
    }
    startTransition(async () => {
      const r = await proposeContractAddendum({ ...contractRef, kind, documentId, terms, effectiveOn: effectiveOn || null, termEvidence })
      if (!r.success) { onError(r.error ?? "The addendum could not be proposed."); return }
      setDocumentId(""); setFileName(""); setEffectiveOn("")
      onNotice("Proposed. It does not change the contract until every required party signs it — review the signers below to send it.")
      await load()
      await onChanged()
    })
  }

  return (
    <div className="space-y-2">
      <button className={btn} onClick={() => { const next = !open; setOpen(next); if (next) startTransition(load) }}>
        <PenLine className="h-3 w-3" /> {open ? "Hide addenda for signature" : "Propose an addendum for signatures"}
      </button>
      {open && (
        <div className="rounded-md border border-border bg-background p-3 space-y-3">
          <div className="space-y-2">
            <p className="text-[11px] font-medium">New proposal</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="block text-[11px] font-medium">Kind
                <select className={cn(input, "mt-1")} value={kind} onChange={(e) => setKind(e.target.value as "addendum" | "amendment")}>
                  <option value="addendum">Addendum</option>
                  <option value="amendment">Amendment</option>
                </select>
              </label>
              <label className="block text-[11px] font-medium">Takes effect on (only if the addendum states a date)
                <input className={cn(input, "mt-1")} type="date" value={effectiveOn} onChange={(e) => setEffectiveOn(e.target.value)} />
              </label>
            </div>
            <label className={cn(btn, "cursor-pointer", uploading && "opacity-50")}>
              {uploading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Upload className="h-3 w-3" />} {fileName ? `Unsigned addendum: ${fileName}` : "Upload the unsigned addendum (PDF)"}
              <input type="file" accept="application/pdf" className="hidden" disabled={uploading}
                onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void upload(f) }} />
            </label>
            <label className="block text-[11px] font-medium">Terms it would change (JSON; null strikes a term)
              <textarea className={cn(input, "mt-1 font-mono")} rows={3} value={termsText} onChange={(e) => setTermsText(e.target.value)} />
            </label>
            <label className="block text-[11px] font-medium">Where each term is read on the addendum (JSON: page, field, quote — a term with none is held for review once signed)
              <textarea className={cn(input, "mt-1 font-mono")} rows={3} value={evidenceText} onChange={(e) => setEvidenceText(e.target.value)} />
            </label>
            <button className={btnPrimary} onClick={propose} disabled={isPending || !documentId}>
              {isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />} Propose
            </button>
          </div>
          {proposals === null && <p className="text-[11px] text-muted-foreground flex items-center gap-1"><Loader2 className="h-3 w-3 animate-spin" /> Loading…</p>}
          {proposals?.length === 0 && <p className="text-[11px] text-muted-foreground">No addendum has been proposed on this contract yet.</p>}
          {proposals?.map((p) => (
            <ProposalCard key={p.id} offerId={thread.offerId} transactionId={thread.transactionId ?? null} proposal={p} viewerRole={viewerRole} onChanged={async () => { await load(); await onChanged() }} onError={onError} onNotice={onNotice} />
          ))}
        </div>
      )}
    </div>
  )
}

function ProposalCard({ offerId, transactionId, proposal: p, viewerRole, onChanged, onError, onNotice }: {
  /** The offer the signed copy is filed against (the same upload door as every other document on this card). */
  offerId: string | null
  /** On the deal page: the deal, whose own upload door is used instead (wave 157, 157O.1 round 2). */
  transactionId?: string | null
  proposal: ProposalView
  /** WAVE 157 (157O.1): who is looking — decided on the server from the session. */
  viewerRole: ViewerRole | null
  onChanged: () => Promise<void>
  onError: (m: string | null) => void
  onNotice: (m: string | null) => void
}) {
  const [isPending, startTransition] = useTransition()
  const [review, setReview] = useState<ReviewView | null>(null)
  const [agentEmail, setAgentEmail] = useState("")
  const [confirmAgent, setConfirmAgent] = useState(false)
  const [includeAttorneys, setIncludeAttorneys] = useState(true)
  const [reminders, setReminders] = useState(true)
  const [handoff, setHandoff] = useState<{ urls: Array<{ label: string; url: string }>; instructions: string } | null>(null)
  const [voidReason, setVoidReason] = useState("")
  const [signedDocId, setSignedDocId] = useState("")
  const [signedName, setSignedName] = useState("")
  const [signedOn, setSignedOn] = useState("")
  const [uploading, setUploading] = useState(false)
  const [denyReason, setDenyReason] = useState("")
  const [envelopeRef, setEnvelopeRef] = useState("")
  const isTc = viewerRole === "assigned_tc"

  const latest = p.requests[0] ?? null
  const live = latest && LIVE.has(latest.status) ? latest : null
  const choices = { counterpartyAgentEmail: agentEmail.trim() || null, confirmCounterpartyAgent: confirmAgent || undefined, includeAttorneys, reminders }
  const canFile = !!latest?.fileable
  const held = !!latest?.held

  function act(fn: () => Promise<void>) {
    onError(null); onNotice(null)
    startTransition(async () => { try { await fn() } catch (err) { onError((err as Error)?.message ?? "That didn't go through — try again.") } })
  }

  const doReview = () => act(async () => {
    const r = await reviewAddendumSignatureRequest({ versionId: p.id, choices })
    if (!r.success || !r.review) { onError(r.error ?? "The signers could not be reviewed."); return }
    setReview(r.review)
  })
  const doSend = () => act(async () => {
    // A coordinator sends the APPROVED plan (the server reproduces it from the approval and refuses anything else).
    const r = await requestAddendumSignatures({ versionId: p.id, choices: isTc ? undefined : choices })
    if (!r.success) { onError(r.error ?? "The addendum was not sent."); await onChanged(); return }
    if (r.handoff) setHandoff({ urls: r.handoff.urls, instructions: r.handoff.instructions })
    onNotice(r.replayed ? `Already out for signature — ${r.label?.toLowerCase()}. Nothing was sent twice.` : `${r.label}. ${r.detail ?? ""}`)
    setReview(null)
    await onChanged()
  })
  const doHandoff = () => act(async () => {
    const r = await startAddendumSignatureHandoff({ versionId: p.id })
    if (!r.success) { onError(r.error ?? "The hand-off could not be started."); return }
    onNotice(`${r.label}. ${r.detail ?? ""}`)
    await onChanged()
  })
  const doApprove = () => act(async () => {
    const r = await approveAddendumForSignature({ versionId: p.id })
    if (!r.success) { onError(r.error ?? "The approval was not saved."); return }
    onNotice("Approved for signature. The agent can now send it.")
    await onChanged()
  })
  const doSubmitForApproval = () => act(async () => {
    const r = await submitAddendumForAgentApproval({ versionId: p.id, choices })
    if (!r.success) { onError(r.error ?? "The approval request was not saved."); return }
    onNotice("Submitted to the deal's agent. Nothing was sent; you can send it once they approve this exact revision.")
    setReview(null)
    await onChanged()
  })
  const doAgentDecision = (decision: "approve" | "deny") => act(async () => {
    const r = await decideAddendumAgentApproval({ versionId: p.id, decision, digest: review?.agentReview?.currentDigest ?? null, reason: decision === "deny" ? denyReason : null })
    if (!r.success) { onError(r.error ?? "Your decision was not saved."); return }
    setDenyReason("")
    onNotice(decision === "approve" ? "Approved. Your coordinator can now send this exact revision for signatures; any change needs your approval again." : "Returned to your coordinator with your reason. Nothing was sent.")
    setReview(null)
    await onChanged()
  })
  const doReconcile = (finding: "sent" | "not_sent") => act(async () => {
    if (!latest) return
    const r = await reconcileAddendumSignatureRequest({ requestId: latest.id, finding, envelopeId: finding === "sent" ? envelopeRef : null })
    if (!r.success) { onError(r.error ?? "The reconciliation was not saved."); return }
    setEnvelopeRef("")
    onNotice(`${r.status === "sent" ? "Recorded as sent — its status now follows the e-sign provider." : "Recorded as not sent — it can be sent again."} ${r.decidedBy === "provider" ? "The e-sign provider answered, so its answer was used." : "Recorded from what you checked in the e-sign account."}`)
    await onChanged()
  })
  const doVoid = () => act(async () => {
    if (!live) return
    const r = await voidAddendumSignatureRequest({ requestId: live.id, reason: voidReason })
    if (!r.success) { onError(r.error ?? "The request was not voided."); return }
    setVoidReason("")
    onNotice(r.providerVoided ? "Voided at the e-sign provider. Nothing it carried can be signed any more." : "Withdrawn here. If you already sent it from your own e-sign window, cancel it there too.")
    await onChanged()
  })
  const doWithdraw = () => act(async () => {
    const r = await withdrawProposedAddendum({ versionId: p.id, reason: voidReason || "withdrawn by the agent" })
    if (!r.success) { onError(r.error ?? "The proposal was not withdrawn."); return }
    onNotice("Proposal withdrawn. It stays in the contract history; propose a revised addendum if the terms are still changing.")
    await onChanged()
  })
  const doFile = () => act(async () => {
    if (!latest) return
    const r = await fileSignedAddendumCopy({ requestId: latest.id, documentId: signedDocId || null, executedOn: signedOn })
    if (!r.success) { onError(r.error ?? "The signed copy was not recorded."); return }
    setSignedDocId(""); setSignedName(""); setSignedOn("")
    onNotice(`Recorded as executed version ${r.versionNo}. Compliance re-checked the terms it changes; the earlier values stay on file.`)
    await onChanged()
  })

  async function uploadSigned(file: File) {
    onError(null)
    setUploading(true)
    try {
      const body = new FormData()
      body.append("file", file)
      body.append("docType", p.source)
      const res = await fetch(uploadDoorFor({ offerId, transactionId }), { method: "POST", body })
      const json = (await res.json().catch(() => ({}))) as { document_id?: string; error?: string }
      if (!res.ok || !json.document_id) { onError(json.error ?? "The upload failed."); return }
      setSignedDocId(json.document_id)
      setSignedName(file.name)
    } finally {
      setUploading(false)
    }
  }

  const approvalBlocked = review?.plan.blockers.some((b) => b.code === "broker_approval_required") ?? false
  // WAVE 157 (157O.1, D01): the coordinator's Send appears only for an agent-approved revision that still matches — and the server
  // refuses inside the send anyway (this is the courtesy, not the control).
  const agentApprovedCurrent = review?.agentReview?.state === "approved" && review.agentReview.matchesCurrent === true
  const sendable = !!review && review.plan.ready && review.provider.state !== "connection_required" && !live && (!isTc || agentApprovedCurrent)
  const submittable = isTc && !!review && !live && review.plan.blockers.every((b) => b.code === "broker_approval_required") && !(review.agentReview?.state === "requested" && review.agentReview.matchesCurrent === true) && !agentApprovedCurrent
  const awaitingMyApproval = !isTc && p.agentReview?.state === "requested" && !live
  const unknownOutcome = p.lifecycle === "outcome_unknown"

  return (
    <div className="rounded-md border border-border px-3 py-2 space-y-2">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div className="min-w-0">
          <p className="text-xs font-medium">
            Proposed {p.source} {p.createdAt ? `· ${when(p.createdAt)}` : ""}
            {p.status === "void" ? (p.closedAs === "executed" ? " · executed" : " · withdrawn") : ""}
          </p>
          <p className="text-[11px] text-muted-foreground break-words">
            {Object.entries(p.terms).map(([k, v]) => `${k.replace(/_/g, " ")}: ${v === null ? "struck" : String(v)}`).join(" · ")}
          </p>
          <p className="text-[11px] text-muted-foreground">Status: {LIFECYCLE_WORDS[p.lifecycle] ?? p.lifecycle}
            {p.agentReview?.state === "denied" && p.agentReview.deniedReason ? ` · returned by the agent: ${p.agentReview.deniedReason}` : ""}</p>
          {p.status === "proposed" && p.attention.requestedAction && (
            <p className={cn("text-[11px] break-words", p.attention.escalatedAt ? "text-amber-700" : "text-muted-foreground")}>
              Next: {p.attention.requestedAction}
              {p.attention.due ? ` Due ${String(p.attention.due).slice(0, 10)}.` : ""}
              {p.attention.notifiedCount > 0 ? ` ${p.attention.notifiedCount} ${p.attention.notifiedCount === 1 ? "person on this deal was" : "people on this deal were"} told.` : ""}
              {p.attention.escalatedAt ? " Nobody acted on it, so the deal coordinator was told." : ""}
            </p>
          )}
        </div>
      </div>

      {latest && (
        <div className={cn("text-[11px] space-y-0.5", TONE[latest.display.tone] ?? "")}>
          <p className="font-medium">{latest.display.label}</p>
          <p>{latest.display.detail}</p>
          {latest.display.action && <p>Next: {latest.display.action}.</p>}
        </div>
      )}

      {p.status === "proposed" && (
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 flex-wrap">
            <button className={btn} onClick={doReview} disabled={isPending}>{isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : null} Review signers</button>
            {sendable && (
              <button className={btnPrimary} onClick={doSend} disabled={isPending}>
                <Send className="h-3 w-3" /> {latest && !live ? "Send a new request" : "Send for signatures"}
              </button>
            )}
            {approvalBlocked && <button className={btn} onClick={doApprove} disabled={isPending}>Approve for signature (broker)</button>}
            {submittable && (
              <button className={btnPrimary} onClick={doSubmitForApproval} disabled={isPending}><Send className="h-3 w-3" /> Submit to the agent for approval</button>
            )}
            {review?.provider.state === "connection_required" && !live && (
              <button className={btn} onClick={doHandoff} disabled={isPending}>Collect signatures outside the platform</button>
            )}
          </div>

          {review && (
            <div className="rounded-md border border-border bg-muted/20 p-2 space-y-1.5 text-[11px]">
              <p className={review.provider.state === "connection_required" ? "text-amber-900" : "text-muted-foreground"}>{review.provider.message}</p>
              {review.provider.state === "connection_required" && review.documentUrl && (
                <a className="underline" href={review.documentUrl} target="_blank" rel="noopener noreferrer">Download the addendum</a>
              )}
              {review.plan.recipients.length > 0 && (
                <ol className="list-decimal pl-4 space-y-0.5">
                  {review.plan.recipients.map((r, i) => (
                    <li key={i}>{r.name} — {r.role.replace(/_/g, " ")}{r.kind === "attorney_review" ? " (reviews; does not sign for a party)" : ""} · {r.email}</li>
                  ))}
                </ol>
              )}
              {review.plan.routed.map((r) => (
                <p key={r.side}>The {r.side} is represented by another brokerage — their signature is requested through their agent ({r.agentEmail}{r.verified ? "" : ", confirmed by you"}) after your client signs.</p>
              ))}
              {review.plan.approvals.map((a, i) => (
                <p key={i}>{a.satisfied ? "Broker approval: in place" : "Needs your broker's approval"} — {a.reason}.</p>
              ))}
              {review.plan.blockers.map((b, i) => (
                <p key={i} className="text-amber-900 flex items-start gap-1"><AlertTriangle className="h-3 w-3 mt-0.5 shrink-0" /> {b.message}</p>
              ))}
              {review.plan.blockers.some((b) => b.code === "no_counterparty_route" || b.code === "counterparty_unverified") && (
                <div className="space-y-1">
                  <label className="block font-medium">Their agent's email
                    <input className={cn(input, "mt-1")} value={agentEmail} onChange={(e) => setAgentEmail(e.target.value)} placeholder="agent@otherbrokerage.com" />
                  </label>
                  <label className="flex items-center gap-2"><input type="checkbox" checked={confirmAgent} onChange={(e) => setConfirmAgent(e.target.checked)} /> I know this is their agent's address.</label>
                </div>
              )}
              <label className="flex items-center gap-2"><input type="checkbox" checked={includeAttorneys} onChange={(e) => setIncludeAttorneys(e.target.checked)} /> Copy attorneys on the deal for review</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={reminders} onChange={(e) => setReminders(e.target.checked)} /> Remind me if it stalls</label>
              <button className={btn} onClick={doReview} disabled={isPending}>Check again</button>
            </div>
          )}

          {awaitingMyApproval && (
            <div className="rounded-md border border-amber-300 bg-amber-50 px-2 py-2 text-[11px] text-amber-900 space-y-1.5">
              <p className="font-medium">Your transaction coordinator prepared this revision and is waiting for your approval.</p>
              {!review && <p>Review the signers first — you approve exactly what you see.</p>}
              {review?.agentReview && (
                <>
                  <ol className="list-decimal pl-4 space-y-0.5">
                    {review.agentReview.submittedPlan.recipients.map((r, i) => (
                      <li key={i}>{r.name} — {r.role.replace(/_/g, " ")}{r.kind === "attorney_review" ? " (reviews; does not sign for a party)" : ""} · {r.email}</li>
                    ))}
                  </ol>
                  {review.agentReview.submittedPlan.routed.map((r) => <p key={r.side}>The {r.side} signs through their agent ({r.agentEmail}).</p>)}
                  {review.agentReview.matchesCurrent === false && <p>It changed after it was submitted — ask your coordinator to submit the current revision.</p>}
                  {review.agentReview.matchesCurrent === null && <p>The addendum file could not be read just now, so it cannot be approved yet. Try again in a moment.</p>}
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button className={btnPrimary} onClick={() => doAgentDecision("approve")} disabled={isPending || review.agentReview.matchesCurrent !== true}><Check className="h-3 w-3" /> Approve this exact revision</button>
                    <input className={cn(input, "max-w-xs")} value={denyReason} onChange={(e) => setDenyReason(e.target.value)} placeholder="Why not — your coordinator revises from this" />
                    <button className={btn} onClick={() => doAgentDecision("deny")} disabled={isPending || !denyReason.trim()}><X className="h-3 w-3" /> Deny</button>
                  </div>
                </>
              )}
            </div>
          )}

          {isTc && review?.agentReview && (
            <p className="text-[11px] text-muted-foreground">
              {review.agentReview.state === "requested" ? "Waiting for the agent's approval of this revision." : review.agentReview.state === "denied" ? `The agent returned it: ${review.agentReview.deniedReason ?? "no reason given"}. Revise it and submit again.` : agentApprovedCurrent ? "The agent approved this exact revision — you can send it." : "The agent's approval no longer matches this revision (something changed). Submit it again."}
            </p>
          )}

          {unknownOutcome && latest && (
            <div className="rounded-md border border-amber-300 bg-amber-50 px-2 py-2 text-[11px] text-amber-900 space-y-1.5">
              <p>We could not confirm whether the e-sign provider sent this. Check the e-sign account, then say what happened — it is not sent again until you do.</p>
              <div className="flex items-center gap-1.5 flex-wrap">
                <input className={cn(input, "max-w-xs")} value={envelopeRef} onChange={(e) => setEnvelopeRef(e.target.value)} placeholder="The provider's envelope reference" />
                <button className={btn} onClick={() => doReconcile("sent")} disabled={isPending || envelopeRef.trim().length < 3}>It went out</button>
                <button className={btn} onClick={() => doReconcile("not_sent")} disabled={isPending}>It did not go out</button>
              </div>
            </div>
          )}

          {handoff && (
            <div className="rounded-md border border-sky-300 bg-sky-50 px-2 py-2 text-[11px] text-sky-900 space-y-1">
              <p>{handoff.instructions}</p>
              {handoff.urls.map((u) => <a key={u.url} className="block underline" href={u.url} target="_blank" rel="noopener noreferrer">{u.label}</a>)}
            </div>
          )}

          {live && !isTc && (
            <div className="flex items-center gap-1.5 flex-wrap">
              <input className={cn(input, "max-w-xs")} value={voidReason} onChange={(e) => setVoidReason(e.target.value)} placeholder="Why it is being voided (the signers see this)" />
              <button className={btn} onClick={doVoid} disabled={isPending || !voidReason.trim()}><X className="h-3 w-3" /> Void request</button>
            </div>
          )}

          {canFile && !isTc && (
            <div className="rounded-md border border-border p-2 space-y-1.5 text-[11px]">
              <p className="font-medium">File the fully signed copy</p>
              {held && <p className="text-muted-foreground">Retries the record on the copy the e-sign provider returned — no new file is needed.</p>}
              {!held && (
                <label className={cn(btn, "cursor-pointer", uploading && "opacity-50")}>
                  {uploading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Upload className="h-3 w-3" />} {signedName ? `Signed copy: ${signedName}` : "Upload the signed copy"}
                  <input type="file" accept="application/pdf,image/*" className="hidden" disabled={uploading}
                    onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void uploadSigned(f) }} />
                </label>
              )}
              <label className="block font-medium">Date the last party signed
                <input className={cn(input, "mt-1 max-w-[12rem]")} type="date" value={signedOn} onChange={(e) => setSignedOn(e.target.value)} />
              </label>
              <p className="text-muted-foreground">Recorded only if the copy shows every required party's signature. Nothing is signed for anyone.</p>
              <button className={btnPrimary} onClick={doFile} disabled={isPending || !signedOn || (!signedDocId && !held)}>
                <Check className="h-3 w-3" /> Record the signed copy
              </button>
            </div>
          )}

          <button className={cn(btn, "text-muted-foreground")} onClick={doWithdraw} disabled={isPending}>Withdraw this proposal</button>
        </div>
      )}
    </div>
  )
}

function ReplyCard({ message: m, onChanged, onError, onNotice }: {
  message: Message
  onChanged: () => Promise<void>
  onError: (m: string | null) => void
  onNotice: (m: string | null) => void
}) {
  const [isPending, startTransition] = useTransition()
  const [documentId, setDocumentId] = useState<string>(m.documentIds[0] ?? "")
  const [termsText, setTermsText] = useState(JSON.stringify(m.draftTerms ?? {}, null, 2))
  const [ackSender, setAckSender] = useState(false)
  const [needsAck, setNeedsAck] = useState(false)
  const untrusted = m.senderTrusted !== true

  function decide(decision: "accepted" | "countered" | "rejected" | "dismissed") {
    onError(null); onNotice(null)
    let terms: Record<string, unknown> | undefined
    if (decision === "countered") {
      try {
        const parsed = JSON.parse(termsText || "{}")
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object")
        terms = parsed as Record<string, unknown>
      } catch {
        onError("The counter's terms must be valid JSON — confirm exactly what the listing agent proposed.")
        return
      }
    }
    startTransition(async () => {
      let res = await confirmOutsideReply({ messageId: m.id, decision, documentId: documentId || undefined, terms, acknowledgeSender: ackSender || undefined })
      if (!res.success && res.needsSellerSignerNames) {
        const sellerSignerNames = (window.prompt("Who signed this counter for the seller? Name every seller, co-seller and spouse, separated by semicolons.") ?? "").split(";").map((n) => n.trim()).filter(Boolean)
        if (sellerSignerNames.length) res = await confirmOutsideReply({ messageId: m.id, decision, documentId: documentId || undefined, terms, acknowledgeSender: ackSender || undefined, sellerSignerNames })
      }
      if (res.needsSenderAcknowledgement) { setNeedsAck(true); onError(res.error ?? "The sender could not be verified."); return }
      if (!res.success) { onError(res.error ?? "That could not be recorded."); return }
      onNotice(decision === "dismissed" ? "Reply dismissed." : "Recorded. Nothing becomes a transaction until the contract is fully executed and has passed compliance.")
      await onChanged()
    })
  }

  return (
    <div className="rounded-md border border-amber-300 bg-background px-3 py-2 space-y-2">
      <div className="flex items-center gap-2 flex-wrap">
        <span className="text-xs font-medium">{m.classification ? CLASS_LABEL[m.classification] ?? m.classification : "Reply received"}</span>
        <span className="text-[10px] text-muted-foreground">{when(m.at)}</span>
        {m.recommendedAction && <span className="text-[11px] text-muted-foreground">Suggested: {ACTION_LABEL[m.recommendedAction] ?? m.recommendedAction}</span>}
      </div>
      {m.subject && <p className="text-[11px] text-muted-foreground truncate">{m.subject}</p>}
      {m.summary && <p className="text-xs">AI reading (a draft, not the record): {m.summary}</p>}
      {m.downgrades.length > 0 && (
        <ul className="text-[11px] text-amber-900 list-disc pl-4">{m.downgrades.map((d, i) => <li key={i}>{d}</li>)}</ul>
      )}
      {m.questions.length > 0 && (
        <ul className="text-[11px] text-muted-foreground list-disc pl-4">{m.questions.map((q, i) => <li key={i}>{q}</li>)}</ul>
      )}
      {untrusted && (
        <p className="flex items-start gap-1 text-[11px] text-amber-900"><AlertTriangle className="h-3 w-3 mt-0.5 shrink-0" /> Sender not verified{m.senderReason ? `: ${m.senderReason}` : "."}</p>
      )}

      {m.documentIds.length > 0 && (
        <label className="block text-[11px] font-medium">Document that came with the reply
          <select className={cn(input, "mt-1")} value={documentId} onChange={(e) => setDocumentId(e.target.value)}>
            <option value="">None selected</option>
            {m.documentIds.map((id, i) => <option key={id} value={id}>Attachment {i + 1} ({id.slice(0, 8)})</option>)}
          </select>
        </label>
      )}
      <details className="text-[11px]">
        <summary className="cursor-pointer text-muted-foreground">Terms to record if this is a counter (edit to match the signed counter)</summary>
        <textarea className={cn(input, "mt-1 font-mono")} rows={5} value={termsText} onChange={(e) => setTermsText(e.target.value)} />
      </details>

      {(untrusted || needsAck) && (
        <label className="flex items-center gap-2 text-[11px]"><input type="checkbox" checked={ackSender} onChange={(e) => setAckSender(e.target.checked)} /> I know this message is from the listing agent.</label>
      )}

      <div className="flex items-center gap-1.5 flex-wrap">
        <button className={btnPrimary} disabled={isPending} onClick={() => decide("accepted")}>
          {isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />} Record acceptance
        </button>
        <button className={btn} disabled={isPending} onClick={() => decide("countered")}>Record seller counter</button>
        <button className={btn} disabled={isPending} onClick={() => decide("rejected")}>Record decline</button>
        <button className={btn} disabled={isPending} onClick={() => decide("dismissed")}>Dismiss</button>
      </div>
      <p className="text-[10px] text-muted-foreground">An acceptance is recorded only on a contract both parties signed — the email alone is never an acceptance.</p>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// MOVED FROM app/dashboard/offers/start-offer-button.tsx (wave 159 QZ lane FK, import budget) — the desk's "Start an offer"
// buyer PICKER in front of the ONE offer flow (lane FF), byte-for-byte below; its imports joined this file's own above. Both
// of its callers already loaded this module (the outside-offers empty line here; app/dashboard/offers/page.tsx's header).
// Its original header, kept with it:
//
// (was) app/dashboard/offers/start-offer-button.tsx — WAVE 159 round QZ (lane FF).
//
// "START AN OFFER" FROM THE BUYER OFFERS DESK. The desk's subtitle said "start the offer yourself" and offered no button.
// There is ONE offer flow — the buyer's new-offer page, app/crm/contacts/[contactId]/offers/new (the same page the
// "Start Offer" action on a buyer's request opens) — and it starts from a buyer. So this is only a PICKER in front of that
// flow: choose the buyer, land on their new-offer page. No second flow, no offer written here.
//
// The buyer list is the agent's own CRM through getContacts (app/actions/contacts.ts): tenant and reach come from the
// SESSION (an agent sees their own contacts, a team lead their teams', a broker the brokerage's). A refused read says so;
// it never renders as "you have no buyers".

type Buyer = { id: string; first_name: string | null; last_name: string | null; email: string | null }

/** The new-offer page for one buyer — the one offer flow. */
function newOfferHref(contactId: string): string {
  return `/crm/contacts/${encodeURIComponent(contactId)}/offers/new`
}

/** Buyers are contacts typed "buyer" or "both" (lib/contact-types.ts CONTACT_TYPE_CHOICES). */
const isBuyer = (t: unknown) => {
  const v = String(t ?? "").trim().toLowerCase()
  return v === "buyer" || v === "both"
}

export function StartOfferButton({ label = "Start an offer", variant = "default" }: { label?: string; variant?: "default" | "outline" }) {
  const [open, setOpen] = useState(false)
  const [buyers, setBuyers] = useState<Buyer[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState("")

  useEffect(() => {
    if (!open || buyers !== null || loading) return
    setLoading(true)
    getContacts({ limit: 500 })
      .then((res) => {
        if (!res.success) {
          setError(res.error ?? "Your contacts could not be loaded.")
          setBuyers([])
          return
        }
        setError(null)
        setBuyers(((res.contacts ?? []) as Array<Buyer & { contact_type?: string | null }>).filter((c) => isBuyer(c.contact_type)))
      })
      .catch((e) => {
        setError(e instanceof Error ? e.message : "Your contacts could not be loaded.")
        setBuyers([])
      })
      .finally(() => setLoading(false))
  }, [open, buyers, loading])

  const q = search.trim().toLowerCase()
  const shown = (buyers ?? [])
    .filter((b) => !q || `${b.first_name ?? ""} ${b.last_name ?? ""} ${b.email ?? ""}`.toLowerCase().includes(q))
    .slice(0, 50)

  return (
    <>
      <Button variant={variant} onClick={() => setOpen(true)} className="gap-1.5" data-start-offer>
        <FileEdit className="h-4 w-4" />
        {label}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Start an offer</DialogTitle>
            <DialogDescription>
              Pick the buyer. Their offer page opens next, where you name the property (listed here or elsewhere) and draft the offer.
            </DialogDescription>
          </DialogHeader>
          <label htmlFor="start-offer-search" className="sr-only">Search your buyers</label>
          <Input
            id="start-offer-search"
            placeholder="Search your buyers by name or email"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {error && (
            <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">{error}</p>
          )}
          <div className="max-h-72 overflow-y-auto rounded-md border divide-y">
            {loading ? (
              <div className="flex items-center justify-center py-6">
                <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
              </div>
            ) : shown.length === 0 ? (
              <div className="px-3 py-6 text-center text-xs text-muted-foreground">
                {error
                  ? "No buyers can be shown until your contacts load."
                  : (buyers ?? []).length === 0
                    ? <>No buyers in your contacts yet. <Link href="/crm/contacts/new" className="font-medium text-primary underline underline-offset-2">Add a buyer</Link> first.</>
                    : "No buyer matches that search."}
              </div>
            ) : (
              shown.map((b) => (
                <Link
                  key={b.id}
                  href={newOfferHref(b.id)}
                  className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm hover:bg-muted/50"
                >
                  <span className="min-w-0">
                    <span className="block font-medium truncate">{[b.first_name, b.last_name].filter(Boolean).join(" ") || "Unnamed buyer"}</span>
                    {b.email && <span className="block text-xs text-muted-foreground truncate">{b.email}</span>}
                  </span>
                  <span className="shrink-0 text-xs text-primary">Start offer</span>
                </Link>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
