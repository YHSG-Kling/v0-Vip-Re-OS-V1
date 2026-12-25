"use client"

// CREATE → BOOK / PRESENTATION (wave 157, lane 157D). Mounted on the Command tab of the existing Marketing Studio, under the
// studio's Catalog (the calculator studio has its own tab since round QZ pass 2). One path for both products:
//   · BOOK — a book written by the book pipeline (book_projects); approve each chapter's text, then create the printed edition
//     (page size, purpose, audience, tracked QR) from the APPROVED chapter versions;
//   · PRESENTATION — a stored listing / CMA presentation as a slide PDF, in the copy chosen: the agent's private meeting copy (the
//     seller's figures; never sent) or the seller copy (none of them; sendable) — or an educational / buyer-consultation deck from
//     the agent's own outline.
// Every file lands on the shelf with the state its evidence supports (rendered & verified → approved → delivered), its page count,
// size and checksum; preview opens every page through the signed document door; approval binds to the checksum you previewed.
// It acts only through app/actions/artifact-pdf-actions.ts (session-gated doors); nothing here decides who may do what.

import { useCallback, useEffect, useRef, useState } from "react"
import {
  getArtifactStudioAction, approveBookChapterAction, createBookEditionAction, createListingPresentationPdfAction, createEducationalDeckAction, approveArtifactAction,
  setBookEditionLayoutAction, restructureArtifactAction, getArtifactChannelVariantsAction, getArtifactSocialVariantAction,
} from "@/app/actions/artifact-pdf-actions"

/** Move `chapter` one place within the printed order. */
const moveIn = (order: number[], chapter: number, d: -1 | 1): number[] => {
  const o = [...order]; const i = o.indexOf(chapter); const j = i + d
  if (i < 0 || j < 0 || j >= o.length) return o
  ;[o[i], o[j]] = [o[j], o[i]]
  return o
}

type Studio = Awaited<ReturnType<typeof getArtifactStudioAction>>
type Kind = "book" | "listing_deck" | "education_deck"

const BOOK_SIZES = [["letter", "US Letter 8.5×11"], ["a4", "A4"], ["trade_6x9", "Trade paperback 6×9"], ["half_letter", "Half-letter booklet"]] as const
const DECK_SIZES = [["slide_16x9", "Widescreen 16:9"], ["letter_landscape", "Letter landscape"], ["a4_landscape", "A4 landscape"]] as const
const BOOK_PURPOSES = [["guide", "Guide"], ["local_market_booklet", "Local-market booklet"], ["full_book", "Full book"], ["buyer_education", "Buyer education"], ["seller_education", "Seller education"], ["recruiting_kit", "Recruiting kit"], ["consultation_handout", "Consultation handout"]] as const
// Round QZ (lane FD): plain words. Reviewer B read "Seller copy (can be sent) — None of the seller's figures" as a contradiction (the
// copy named for the seller leaves out the seller's figures); the copies are named for what they ARE — the private meeting copy and
// the shareable one — and each says exactly what it carries.
const DECK_COPIES = [
  ["agent_meeting", "Meeting copy — private, includes the net sheet and value range", "Shown in the listing meeting. Never sent."],
  // round QZ pass 7 (lane UC): "Sent once you approve it" said neither to whom nor that a send is a second step — the recipient line
  // (shareableRecipientLine) now follows this note under the shareable choice
  ["seller_distribution", "Shareable copy — no net sheet or value range", "Leaves out the net sheet and the value range."],
] as const
type DeckCopy = (typeof DECK_COPIES)[number][0]
const DECK_PURPOSES = [["buyer_consultation", "Buyer consultation"], ["buyer_education", "Buyer education"], ["seller_education", "Seller education"], ["local_market", "Local market"], ["recruiting", "Recruiting"]] as const
type Variants = Extract<Awaited<ReturnType<typeof getArtifactChannelVariantsAction>>, { success: true }>["variants"]
type SocialAnswer = Awaited<ReturnType<typeof getArtifactSocialVariantAction>>
const CHANNEL_LABEL: Record<string, string> = { email: "Email", sms: "Text message", portal: "Their portal", direct_mail: "Mail" }
const STATE_LABEL: Record<string, string> = { draft: "Draft", render_failed: "Render failed", rendered_verified: "Rendered & verified", approved: "Approved", delivered: "Delivered" }

/** PURE — a stored presentation in the chooser: WHICH HOME first, then what tells two decks of that home apart. Round QZ pass 2 (lane
 *  FQ2) put the build date first because at 390 the select cut "120 Marsh Hawk Lane, Port Wren, FL · 6 sli"; that cut the address
 *  instead — "built Nov 1, 2026 · 6 slides · 120 Marsh Haw…", the one fact that says which presentation it is (reviewer S2, round QZ
 *  lane FR-B). The option now leads with the street (the city and state are the same on every deck of one listing), then the build
 *  date, then the slide count; the chosen one is ALSO written out in full under the select (presentationChosenLine), where it wraps. */
function presentationBuilt(builtAt: string | null): string | null {
  return builtAt && /^\d{4}-\d{2}-\d{2}/.test(builtAt) ? `built ${new Date(`${builtAt.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}` : null
}
/*  Round QZ pass 7 (lane UC — reviewer R1, 390: the select cut "120 Marsh Hawk Lane · built Nov 11, 2026", losing "· 6 slides"): the
 *  build date is in the option only where it does its job — telling two decks of the SAME home apart. Given the list it is chosen
 *  from (`all`), an option whose street no other deck shares reads "120 Marsh Hawk Lane · 6 slides"; the date is always written in
 *  full under the select (presentationChosenLine). Without the list (a caller that cannot tell), the date stays. */
const streetOf = (address: string): string => (address ?? "").split(",")[0]?.trim() || address
function presentationOptionLabel(p: { address: string; builtAt: string | null; slides: number }, all?: ReadonlyArray<{ address: string }>): string {
  const street = streetOf(p.address)
  const twin = !all || all.filter((o) => streetOf(o.address).toLowerCase() === street.toLowerCase()).length > 1
  return [street, twin ? presentationBuilt(p.builtAt) : null, p.slides ? `${p.slides} slides` : "no deck"].filter(Boolean).join(" · ")
}
/** PURE — who the shareable copy goes to (round QZ pass 7, lane UC — reviewer R1: "Sent once you approve it" did not say to whom, on
 *  the one decision the screen asks for). The copy is addressed to the presentation's own contact — the seller on the record
 *  (lib/documents/presentation-deck.ts writes the deck's contactId from listing_presentations.contact_id, and the shelf's "How it goes
 *  out" offers that contact's channels, ARTIFACT_VARIANT_CHANNELS in lib/documents/artifact-producer.ts, each ready or with its reason)
 *  — and it goes once you approve it AND send it from the shelf; nothing sends by itself. */
function shareableRecipientLine(p: { contactId: string | null; contactName: string | null } | null): string {
  if (!p) return "Once you approve it, you can send it from your shelf to the seller on the presentation you choose."
  if (!p.contactId) return "This presentation has no seller on its record, so once approved it goes to no one until a seller is linked to it."
  return `Once you approve it, you can send it from your shelf to ${p.contactName ? `${p.contactName}, the seller on this presentation` : "the seller on this presentation"} — by email, text, their portal or mail, whichever can reach them.`
}
/** PURE — the chosen presentation in full, under the select: the whole address, its slides and when it was built. */
function presentationChosenLine(p: { address: string; builtAt: string | null; slides: number }): string {
  const built = presentationBuilt(p.builtAt)
  return `${p.address} — ${p.slides ? `${p.slides} slides` : "no slides yet"}${built ? `, ${built}` : ""}`
}
/** PURE — the made-PDF list's empty line names the next step of the tab that is OPEN (it said "choose a copy" on the Book tab). */
function emptyShelfLine(kind: Kind): string {
  if (kind === "book") return "No PDFs made yet — choose a book, approve its chapters and press Create printed edition."
  if (kind === "education_deck") return "No PDFs made yet — give the deck a title and an outline, then press Create deck."
  return "No PDFs made yet — choose a copy and press Create."
}
/** PURE — why the book's Create is not ready, or null when it is (round QZ pass 2: with no book chosen the section said "press Create"
 *  and showed no Create button at all — reviewer S1). */
function bookCreateBlocker(books: ReadonlyArray<unknown>, book: { ready: boolean } | null): string | null {
  if (!books.length) return "No book has been started yet. A book appears here once the book pipeline has written its chapters."
  if (!book) return "Choose a book first."
  return book.ready ? null : "Approve every chapter first."
}
/** @proofSeam test:wave159-fq2 and test:wave159-uc drive these; their production caller is ArtifactPdfStudio below. */
export const artifactPdfStudioProofSeam = { presentationOptionLabel, presentationChosenLine, emptyShelfLine, bookCreateBlocker, shareableRecipientLine, DECK_COPIES }

/** round QZ pass 8 (lane VA): `onOpenChange` tells the Catalog (content-command-center.tsx, which mounts this panel as its
 *  createPanel) whether a Create form is open, so its "Review them in Approvals" steps back to a secondary button meanwhile. */
export default function ArtifactPdfStudio({ onOpenChange }: { onOpenChange?: (open: boolean) => void } = {}) {
  const [data, setData] = useState<Studio | null>(null)
  // round QZ pass 2 (lane FQ2): NOTHING is open until the person chooses what to make. The panel sits under the Catalog's heading
  // now (content-command-center.tsx createPanel), so on the studio's first screen it is one row — its title and three choices — and
  // the choice opens its form right there; the presentation's copy choice sat ~2,950 px down the page under the whole catalog and a
  // book form nobody had asked for (reviewers S1, S2). Choosing brings the panel's top into view.
  const [kind, setKind] = useState<Kind | null>(null)
  useEffect(() => { onOpenChange?.(kind !== null) }, [kind, onOpenChange])
  const panelRef = useRef<HTMLDivElement | null>(null)
  // round QZ pass 7 (lane UC — reviewer R1: at 390 the opened form starts ~800 px down the page): opening a choice from closed brings
  // the panel's top into view AND moves focus to its heading, so a keyboard or screen-reader user lands on what opened
  const headingRef = useRef<HTMLHeadingElement | null>(null)
  const [bookId, setBookId] = useState("")
  const [presentationId, setPresentationId] = useState("")
  const [bookSize, setBookSize] = useState("trade_6x9")
  const [deckSize, setDeckSize] = useState("slide_16x9")
  const [deckAudience, setDeckAudience] = useState<DeckCopy>("agent_meeting")
  const [purpose, setPurpose] = useState("guide")
  const [deckPurpose, setDeckPurpose] = useState("buyer_consultation")
  const [audience, setAudience] = useState("")
  const [principal, setPrincipal] = useState("")
  const [includeQr, setIncludeQr] = useState(true)
  const [deckTitle, setDeckTitle] = useState("")
  const [outline, setOutline] = useState("")
  const [preview, setPreview] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  // WAVE 159 (ZD2 — Z17): how ONE approved file goes to the person it is addressed to — per channel, ready or why not.
  const [goesOut, setGoesOut] = useState<{ documentId: string; variants: Variants } | null>(null)
  const showGoesOut = async (documentId: string, contactId: string) => {
    if (goesOut?.documentId === documentId) { setGoesOut(null); return }
    setBusy(true); setMessage(null)
    try {
      const r = await getArtifactChannelVariantsAction({ documentId, contactId })
      if (r.success) setGoesOut({ documentId, variants: r.variants })
      else setMessage(r.error)
    } finally { setBusy(false) }
  }
  // WAVE 159 Dec 23 round B (lane MD2 — P2-5): the SOCIAL version of one approved public file — its thumbnail, its short link
  // and the post's caption, each ready or with its reason (app/actions/artifact-pdf-actions.ts getArtifactSocialVariantAction).
  // Nothing is posted here: the person posting copies the caption and saves the picture.
  const [social, setSocial] = useState<{ documentId: string; answer: SocialAnswer } | null>(null)
  const showSocial = async (documentId: string) => {
    if (social?.documentId === documentId) { setSocial(null); return }
    setBusy(true); setMessage(null)
    try {
      setSocial({ documentId, answer: await getArtifactSocialVariantAction({ documentId }) })
    } finally { setBusy(false) }
  }

  const refresh = useCallback(async () => {
    const r = await getArtifactStudioAction()
    setData(r)
    if (!r.success) setMessage(r.error ?? "Could not load your books and presentations")
  }, [])
  useEffect(() => { void refresh() }, [refresh])

  const run = async (fn: () => Promise<{ success: boolean; error?: string }>, ok: string) => {
    setBusy(true); setMessage(null)
    try {
      const r = await fn()
      setMessage(r.success ? ok : r.error ?? "That didn't go through.")
    } finally { setBusy(false); void refresh() }
  }

  const book = data?.books.find((b) => b.id === bookId) ?? null
  const input = "w-full rounded-md border bg-background px-3 py-2 text-sm"
  // Outline: one slide per block; first line is the slide heading, the following lines its points.
  const parsedSlides = outline.split(/\n\s*\n/).map((b) => b.split("\n").map((l) => l.replace(/^[-•*]\s*/, "").trim()).filter(Boolean)).filter((l) => l.length).map((l) => ({ title: l[0], points: l.slice(1) }))

  return (
    <section className="space-y-4 rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5" aria-label="Create a book or presentation">
      {/* round QZ (lane FR-B): Close sits on the TITLE's row at every width — below sm it wrapped under the description and read as the
          panel's first action, above the three choices (reviewer S2) */}
      <div ref={panelRef} className="scroll-mt-4 space-y-1">
        <div className="flex items-start justify-between gap-3">
          <h2 ref={headingRef} tabIndex={-1} className="min-w-0 text-lg font-semibold focus:outline-none" data-create-heading>Create → Book / Presentation</h2>
          {kind ? <button type="button" className="min-h-touch shrink-0 rounded-md border px-3 text-sm hover:bg-muted" onClick={() => setKind(null)}>Close</button> : null}
        </div>
        <p className="max-w-3xl text-sm text-muted-foreground">Print-ready PDFs in your brand: a book from your approved chapters, or a slide deck from your stored presentation or your own outline. Figures, dates and names come only from your records — nothing is invented, and a photo without a recorded right to use it is left out.</p>
      </div>

      <div className="flex flex-wrap gap-2 text-sm" role="tablist" aria-label="What to create">
        {([["book", "Book"], ["listing_deck", "Listing / CMA presentation"], ["education_deck", "Educational or consultation deck"]] as const).map(([k, label]) => (
          <button key={k} role="tab" aria-selected={kind === k} className={`min-h-touch rounded-md border px-3 py-1.5 ${kind === k ? "bg-primary text-primary-foreground" : "hover:bg-muted"}`} onClick={() => { const opening = kind === null; setKind(k); requestAnimationFrame(() => { panelRef.current?.scrollIntoView({ block: "start" }); if (opening) headingRef.current?.focus({ preventScroll: true }) }) }}>{label}</button>
        ))}
      </div>

      {kind === "book" && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <label className="space-y-1 text-sm">Book
              <select className={input} value={bookId} onChange={(e) => setBookId(e.target.value)}>
                <option value="">Choose a book…</option>
                {(data?.books ?? []).map((b) => <option key={b.id} value={b.id}>{b.title} ({b.stage.replace(/_/g, " ")})</option>)}
              </select>
            </label>
            <label className="space-y-1 text-sm">Purpose
              <select className={input} value={purpose} onChange={(e) => setPurpose(e.target.value)}>{BOOK_PURPOSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            </label>
            <label className="space-y-1 text-sm">Page size
              <select className={input} value={bookSize} onChange={(e) => setBookSize(e.target.value)}>{BOOK_SIZES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            </label>
            <label className="space-y-1 text-sm">Audience<input className={input} value={audience} placeholder="e.g. first-time buyers relocating to the area" onChange={(e) => setAudience(e.target.value)} /></label>
          </div>
          {book && (
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground">The book is written by the book pipeline under its author's name. Approve each chapter's current text; the edition prints the approved versions only. Revising one chapter never un-approves the others.</p>
              <ul className="divide-y rounded-md border text-sm">
                {book.chapters.map((c) => (
                  <li key={c.chapter} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                    <span className={c.included ? "" : "text-muted-foreground line-through"}>{c.position ? `${c.position}. ` : ""}Ch. {c.chapter} · {c.heading}{c.included ? "" : " (left out of the edition)"}</span>
                    <span className="flex items-center gap-2 text-xs">
                      {/* REORDER / REMOVE — the edition's stored layout; the next edition is a new version that is approved again. */}
                      {c.included && <button className="rounded border px-1.5" aria-label={`Move chapter ${c.chapter} up`} disabled={busy || c.position === 1} onClick={() => run(() => setBookEditionLayoutAction(book.id, moveIn(book.order, c.chapter, -1)), "Order saved — create the edition again to print it.")}>↑</button>}
                      {c.included && <button className="rounded border px-1.5" aria-label={`Move chapter ${c.chapter} down`} disabled={busy || c.position === book.order.length} onClick={() => run(() => setBookEditionLayoutAction(book.id, moveIn(book.order, c.chapter, 1)), "Order saved — create the edition again to print it.")}>↓</button>}
                      {c.included
                        ? <button className="rounded border px-1.5" disabled={busy || book.order.length <= 1} onClick={() => run(() => setBookEditionLayoutAction(book.id, book.order.filter((n) => n !== c.chapter)), "Chapter left out — create the edition again to print it.")}>Leave out</button>
                        : <button className="rounded border px-1.5" disabled={busy} onClick={() => run(() => setBookEditionLayoutAction(book.id, [...book.order, c.chapter]), "Chapter added back at the end.")}>Add back</button>}
                      {c.approved ? <span className="rounded bg-green-100 px-2 py-0.5 text-green-900">Approved v{c.approvedVersion}{c.currentMatchesApproved ? "" : " · newer draft not approved"}</span> : <span className="rounded bg-amber-100 px-2 py-0.5 text-amber-900">Not approved</span>}
                      {c.escalated ? <span className="text-red-700">Needs a human rewrite</span> : (!c.approved || !c.currentMatchesApproved) && (
                        <button className="rounded border px-2 py-0.5" disabled={busy} onClick={() => run(() => approveBookChapterAction(book.id, c.chapter), `Chapter ${c.chapter} approved.`)}>Approve this text</button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
              <label className="inline-flex items-center gap-1 text-sm"><input type="checkbox" checked={includeQr} onChange={(e) => setIncludeQr(e.target.checked)} />Print a tracked QR to the book's published landing page{book.distributed ? "" : " (this book has no lead magnet yet)"}</label>
            </div>
          )}
          {/* ONE Create, shown whether or not a book is chosen — disabled with the reason until it can run */}
          <div className="flex flex-wrap items-center gap-2">
            <button className="rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-50" disabled={busy || !book?.ready} aria-describedby={bookCreateBlocker(data?.books ?? [], book) ? "pdf-book-blocker" : undefined}
              onClick={() => { if (book) void run(() => createBookEditionAction({ bookId: book.id, pageSize: bookSize, purpose, audience, includeQr }), "Edition rendered and verified — preview it below, then approve.") }}>
              {busy ? "Working…" : "Create printed edition"}
            </button>
            {bookCreateBlocker(data?.books ?? [], book) ? <span id="pdf-book-blocker" className="text-xs text-muted-foreground">{bookCreateBlocker(data?.books ?? [], book)}</span> : null}
          </div>
        </div>
      )}

      {kind === "listing_deck" && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <label className="space-y-1 text-sm">Stored presentation
            <select className={input} value={presentationId} onChange={(e) => setPresentationId(e.target.value)}>
              <option value="">Choose a presentation…</option>
              {(data?.presentations ?? []).map((p) => <option key={p.id} value={p.id} disabled={p.slides === 0}>{presentationOptionLabel(p, data?.presentations ?? [])}</option>)}
            </select>
            {(() => { const chosen = (data?.presentations ?? []).find((p) => p.id === presentationId); return chosen ? <span className="block text-xs text-muted-foreground" data-presentation-chosen>{presentationChosenLine(chosen)}</span> : null })()}
          </label>
          <label className="space-y-1 text-sm">Slide size
            <select className={input} value={deckSize} onChange={(e) => setDeckSize(e.target.value)}>{DECK_SIZES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          </label>
          {/* Wave 159 round Z (lane ZRA, C1b): WHICH COPY. The meeting copy (the default — what Create has always made) prints the
              seller's figures and is never sent; the seller copy is the same deck with none of them, and is the one that goes out. */}
          <fieldset className="space-y-2 md:col-span-2">
            <legend className="text-sm">Which copy</legend>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Which copy of the presentation">
              {DECK_COPIES.map(([v, label, note]) => (
                <label key={v} className={`flex cursor-pointer items-start gap-2 rounded-md border p-3 text-sm transition-colors ${deckAudience === v ? "border-primary bg-primary/5" : "hover:bg-muted/50"}`}>
                  <input type="radio" name="deck-audience" className="mt-1 accent-primary" value={v} checked={deckAudience === v} onChange={() => setDeckAudience(v)} />
                  <span><span className="font-medium">{label}</span><span className="block text-xs text-muted-foreground">{note}{v === "seller_distribution" ? <> {shareableRecipientLine((data?.presentations ?? []).find((p) => p.id === presentationId) ?? null)}</> : null}</span></span>
                </label>
              ))}
            </div>
          </fieldset>
          <p className="text-xs text-muted-foreground md:col-span-2">{deckAudience === "seller_distribution"
            ? "The shareable copy prints the full presentation with none of the seller's figures: the value range and the net sheet are explained, not priced, and any slide that writes a figure is left out. If it cannot be checked for those figures, it is not printed. Once approved it can go out by email, text, the seller's portal or mail."
            : "The meeting copy prints the presentation's recorded CMA and net sheet exactly; if the stored slides and the record disagree, nothing is printed. It is shown in the meeting and never sent — it can never become a public lead magnet."}</p>
          <div>
            <button className="rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-50" disabled={busy || !presentationId}
              onClick={() => run(() => createListingPresentationPdfAction({ presentationId, pageSize: deckSize, audience: deckAudience }), deckAudience === "seller_distribution" ? "Shareable copy rendered and verified — preview it below, approve it, then send it from the shelf." : "Meeting copy rendered and verified — preview it below, then approve. It stays private to the meeting.")}>
              {busy ? "Working…" : deckAudience === "seller_distribution" ? "Create shareable copy PDF" : "Create meeting copy PDF"}
            </button>
          </div>
        </div>
      )}

      {kind === "education_deck" && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <label className="space-y-1 text-sm">Title<input className={input} value={deckTitle} onChange={(e) => setDeckTitle(e.target.value)} /></label>
          <label className="space-y-1 text-sm">Purpose
            <select className={input} value={deckPurpose} onChange={(e) => setDeckPurpose(e.target.value)}>{DECK_PURPOSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          </label>
          <label className="space-y-1 text-sm">Principal agent (whose name and brand it carries)
            <select className={input} value={principal || (data?.agents[0]?.userId ?? "")} onChange={(e) => setPrincipal(e.target.value)}>
              {(data?.agents ?? []).map((a) => <option key={a.userId} value={a.userId}>{a.name}</option>)}
            </select>
          </label>
          <label className="space-y-1 text-sm">Audience<input className={input} value={audience} placeholder="e.g. buyers at a consultation" onChange={(e) => setAudience(e.target.value)} /></label>
          <label className="space-y-1 text-sm">Slide size
            <select className={input} value={deckSize} onChange={(e) => setDeckSize(e.target.value)}>{DECK_SIZES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          </label>
          <label className="space-y-1 text-sm md:col-span-2">Outline — one slide per paragraph: the first line is the heading, each following line a point
            <textarea className={`${input} min-h-[160px] font-mono`} value={outline} onChange={(e) => setOutline(e.target.value)} placeholder={"How a buyer consultation works\nWhat you want in a home\nHow we search together\n\nThe steps to an offer\nPre-approval with a lender you choose\nTouring and comparing"} />
          </label>
          <div>
            <button className="rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-50" disabled={busy || !deckTitle.trim() || parsedSlides.length === 0}
              onClick={() => run(() => createEducationalDeckAction({ title: deckTitle, purpose: deckPurpose, audience, pageSize: deckSize, principalUserId: principal || null, slides: parsedSlides }), "Deck rendered and verified — preview it below, then approve.")}>
              {busy ? "Working…" : `Create deck (${parsedSlides.length} slide${parsedSlides.length === 1 ? "" : "s"})`}
            </button>
          </div>
        </div>
      )}

      {message && <p className="text-sm" role="status">{message}</p>}

      {/* round QZ pass 2 (lane FQ2): the shelf shows when it holds a PDF, or under an open form (where its empty line names that form's
          next step); a closed panel with nothing made says nothing more */}
      {(data?.artifacts ?? []).length > 0 || kind ? <div className="space-y-2">
        <h3 className="font-medium">Your books and presentations</h3>
        {/* round QZ (lane FD): it said "Nothing created yet." under a stored presentation — the list is of PDFs made here */}
        {(data?.artifacts ?? []).length === 0 && kind && <p className="text-sm text-muted-foreground">{emptyShelfLine(kind)}</p>}
        <ul className="space-y-2">
          {(data?.artifacts ?? []).map((a) => (
            <li key={a.documentId} className="rounded-md border p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">{a.title} · v{a.version}</span>
                <span className={`rounded px-2 py-0.5 text-xs ${a.state === "approved" || a.state === "delivered" ? "bg-green-100 text-green-900" : "bg-slate-100"}`}>
                  {STATE_LABEL[a.state] ?? a.state}{a.staleApproval ? " · earlier approval no longer applies" : ""}{a.superseded ? " · superseded" : ""}
                </span>
              </div>
              <p className="text-xs text-muted-foreground">
                {a.kind === "book_edition" ? "Book" : a.kind === "presentation_deck" ? (a.privateMeetingCopy ? "Presentation — your meeting copy" : a.audience === "seller_distribution" ? "Presentation — shareable copy" : "Presentation") : "Meeting kit"} ·{a.pageCount} pages · {(a.byteSize / 1024).toFixed(0)} KB · {a.pageSize.replace(/_/g, " ")} · {a.printReady ? "print-ready (fonts embedded)" : "screen edition (fonts not embedded)"} · {a.privacyClass === "private_client" ? "private to the client" : "public marketing"} · checksum {a.sha256.slice(0, 12)}
                {a.deliveries ? ` · ${a.deliveries} delivery receipt(s)` : ""}{a.qr ? ` · tracked QR /${a.qr.slug}` : ""}
              </p>
              {a.rightsRefused.length > 0 && <p className="text-xs text-amber-800">Left out: {a.rightsRefused.join("; ")}</p>}
              <div className="mt-2 flex flex-wrap gap-2">
                {a.openHref && <button className="rounded border px-2 py-1" onClick={() => setPreview(preview === a.documentId ? null : a.documentId)}>{preview === a.documentId ? "Close preview" : "Preview every page"}</button>}
                {a.downloadHref && <a className="rounded border px-2 py-1" href={a.downloadHref} target="_blank" rel="noreferrer" download>Download print-ready PDF</a>}
                {/* Wave 159 round Z (lane ZRA, C1): the agent's private meeting copy carries the net sheet and the value range and is
                    never sent, so it offers no way out (the planner and the document door refuse it too) — the seller copy does. */}
                {(a.state === "approved" || a.state === "delivered") && !a.superseded && a.contactId && !a.privateMeetingCopy && (
                  <button className="rounded border px-2 py-1" disabled={busy} onClick={() => void showGoesOut(a.documentId, a.contactId!)}>{goesOut?.documentId === a.documentId ? "Close" : "How it goes out"}</button>
                )}
                {a.privacyClass !== "private_client" && !a.privateMeetingCopy && !a.superseded && (
                  <button className="rounded border px-2 py-1" disabled={busy} onClick={() => void showSocial(a.documentId)}>{social?.documentId === a.documentId ? "Close social version" : "Social version"}</button>
                )}
                {a.privateMeetingCopy && (
                  <span className="text-xs text-muted-foreground">Your private meeting copy (net sheet and value range) — shown in the meeting, never sent. Send the shareable copy instead.</span>
                )}
                {a.state === "rendered_verified" && !a.superseded && (
                  <button className="rounded border px-2 py-1" disabled={busy} onClick={() => run(() => approveArtifactAction({ documentId: a.documentId, sha256: a.sha256 }), "Approved.")}>Approve this file</button>
                )}
              </div>
              {!a.superseded && a.order.length > 0 && (
                <details className="mt-2 text-xs"><summary>Reorder or remove {a.kind === "book_edition" ? "chapters" : "slides"} (makes a new version to approve)</summary>
                  <ol className="mt-1 space-y-0.5">
                    {a.order.map((key, i) => {
                      const label = a.items.find((it) => it.key === key)?.label ?? `#${key}`
                      const mv = (d: -1 | 1) => { const o = [...a.order]; const j = i + d; [o[i], o[j]] = [o[j], o[i]]; return o }
                      return (
                        <li key={key} className="flex items-center gap-2">
                          <span className="flex-1">{i + 1}. {label}</span>
                          <button className="rounded border px-1.5" aria-label={`Move ${label} up`} disabled={busy || i === 0} onClick={() => run(() => restructureArtifactAction({ documentId: a.documentId, order: mv(-1) }), "New version rendered — preview it, then approve.")}>↑</button>
                          <button className="rounded border px-1.5" aria-label={`Move ${label} down`} disabled={busy || i === a.order.length - 1} onClick={() => run(() => restructureArtifactAction({ documentId: a.documentId, order: mv(1) }), "New version rendered — preview it, then approve.")}>↓</button>
                          <button className="rounded border px-1.5" disabled={busy || a.order.length <= 1} onClick={() => run(() => restructureArtifactAction({ documentId: a.documentId, order: a.order.filter((k) => k !== key) }), "New version rendered without it — preview it, then approve.")}>Remove</button>
                        </li>
                      )
                    })}
                    {a.kind !== "book_edition" && a.items.filter((it) => !a.order.includes(it.key)).map((it) => (
                      <li key={`out-${it.key}`} className="flex items-center gap-2 text-muted-foreground">
                        <span className="flex-1 line-through">{it.label}</span>
                        <button className="rounded border px-1.5" disabled={busy} onClick={() => run(() => restructureArtifactAction({ documentId: a.documentId, order: [...a.order, it.key] }), "New version rendered with it — preview it, then approve.")}>Add back</button>
                      </li>
                    ))}
                  </ol>
                </details>
              )}
              {a.toc.length > 0 && (
                <details className="mt-2 text-xs"><summary>Contents</summary>
                  <ol className="mt-1 space-y-0.5">{a.toc.map((t) => <li key={`${t.page}-${t.title}`}>{t.title} — page {t.page}</li>)}</ol>
                </details>
              )}
              {goesOut?.documentId === a.documentId && (
                <ul className="mt-2 space-y-1 text-xs" aria-label={`How ${a.title} goes out`}>
                  {goesOut.variants.map((v) => (
                    <li key={v.channel} className="rounded border p-2">
                      <span className="font-medium">{CHANNEL_LABEL[v.channel] ?? "Other"}</span>
                      {v.send ? <span className="text-green-900"> · ready — the same approved file, with {v.legal.length} required line{v.legal.length === 1 ? "" : "s"}</span> : <span className="text-amber-800"> · not sent: {v.refused}</span>}
                      {v.send && <pre className="mt-1 whitespace-pre-wrap font-sans text-muted-foreground">{v.text.replace(/https:\/\/\S+/g, "[secure link]")}</pre>}
                    </li>
                  ))}
                </ul>
              )}
              {social?.documentId === a.documentId && (() => {
                const ans = social.answer
                const pieces = "pieces" in ans ? ans.pieces : undefined
                const thumb = pieces?.thumbnail, link = pieces?.shortLink
                const thumbUrl: string | null = thumb && thumb.ok ? thumb.url : null
                const thumbWhy: string = thumb && !thumb.ok ? thumb.reason : "it could not be checked"
                const linkUrl: string | null = link && link.ok ? link.url : null
                const linkWhy: string = link && !link.ok ? link.reason : "it could not be checked"
                return (
                  <div className="mt-2 space-y-1 rounded border p-2 text-xs" aria-label={`Social version of ${a.title}`}>
                    <p>
                      <span className="font-medium">Thumbnail</span>
                      {thumbUrl ? <span className="text-green-900"> · ready (the file&apos;s preview card)</span> : <span className="text-amber-800"> · not ready: {thumbWhy}</span>}
                    </p>
                    {thumbUrl && <img src={thumbUrl} alt={`Preview card of ${a.title}`} className="max-h-48 rounded border" />}
                    <p>
                      <span className="font-medium">Short link</span>
                      {linkUrl ? <span className="text-green-900"> · {linkUrl}</span> : <span className="text-amber-800"> · not ready: {linkWhy}</span>}
                    </p>
                    {ans.success
                      ? <><p className="font-medium">Post caption (with the required lines)</p><pre className="whitespace-pre-wrap font-sans text-muted-foreground">{ans.variant.caption}</pre></>
                      : <p className="text-amber-800">Not ready to post: {ans.refused?.length ? ans.refused.join("; ") : ans.error}</p>}
                  </div>
                )
              })()}
              {preview === a.documentId && a.openHref && <iframe title={`Preview of ${a.title}`} src={a.openHref} className="mt-2 h-[640px] w-full rounded border" />}
            </li>
          ))}
        </ul>
      </div> : null}
    </section>
  )
}
