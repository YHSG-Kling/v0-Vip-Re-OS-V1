"use client"

/**
 * BookProjectPanel — the AI-written BOOK a lead magnet carries (wave 142, lane 142E;
 * lib/lead-magnets/book-creator.ts). The pipeline is STAGED (research → outline → chapters → fact check →
 * edit → layout → ready for review); each advance runs one stage through the server action, and this panel
 * keeps asking for the next one until the book is ready — the human then reads the chapters, the fact-check
 * and fair-housing trail, downloads the PDF, and approves the lead magnet (publish refuses an unfinished
 * book). "Pause" stops the auto-continue; the daily sweep is the safety net for a closed tab.
 */

import { useEffect, useRef, useState } from "react"
import { advanceBookProjectAction, getBookProjectAction, reviseBookChapterAction } from "@/app/actions/lead-magnets-actions"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Textarea } from "@/components/ui/textarea"
import { BookOpen, Download, Loader2, Pause, Play } from "lucide-react"
import { approveKdpPackageAction, buildKdpPackageAction, getKdpDownloadsAction, getKdpPackageAction } from "@/app/actions/lead-magnets-actions"
import { Package } from "lucide-react"

// TOMBSTONE: app/components/features/lead-magnets/KdpPublishingPanel.tsx merged here (its one importer); this file is the survivor.
/**
 * KdpPublishingPanel — the finished book's KDP package (wave 143, lane 143F; lib/lead-magnets/book-publishing*.ts).
 * Build the package (EPUB 3 + a 1,600×2,560 JPEG cover + KDP metadata + the rights / AI-disclosure record), read what KDP
 * will ask, download the files, and — once the human has read and attested every statement — approve it. KDP has no
 * publishing API: a person uploads the files in their own KDP account. Nothing here promises a sales rank, and a retail
 * page that says "bestseller" is refused before it is built.
 */

type Kdp = NonNullable<Extract<Awaited<ReturnType<typeof getKdpPackageAction>>, { success: true }>["kdp"]>

/** Whose book this package publishes (wave 144 — owner ruling 15: platform KDP, tenant KDP, or a lead magnet). */
const PUBLICATION_LABEL: Record<string, string> = {
  lead_magnet: "a lead magnet",
  tenant_kdp: "your brokerage's KDP book",
  platform_kdp: "the platform's KDP book",
}

export function KdpPublishingPanel({ magnetId }: { magnetId: string }) {
  const [kdp, setKdp] = useState<Kdp | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [blockers, setBlockers] = useState<string[]>([])
  const [checked, setChecked] = useState<Record<string, boolean>>({})
  const [links, setLinks] = useState<{ epubUrl: string; coverUrl: string } | null>(null)

  useEffect(() => {
    let alive = true
    void getKdpPackageAction(magnetId).then((r) => { if (alive && r.success) setKdp(r.kdp) })
    return () => { alive = false }
  }, [magnetId])

  async function build() {
    setBusy(true); setError(null); setBlockers([]); setLinks(null)
    const r = await buildKdpPackageAction(magnetId)
    setBusy(false)
    if (!r.success) { setError(r.error); setBlockers(r.blockers ?? []); return }
    setKdp(r.kdp); setChecked({})
  }
  async function approve() {
    if (!kdp) return
    setBusy(true); setError(null)
    const r = await approveKdpPackageAction(magnetId, kdp.attestations.filter((a) => checked[a.id]).map((a) => a.id))
    setBusy(false)
    if (!r.success) { setError(r.error); return }
    setKdp(r.kdp)
  }
  async function link() {
    setBusy(true); setError(null)
    const r = await getKdpDownloadsAction(magnetId)
    setBusy(false)
    if (!r.success) { setError(r.error); return }
    setLinks({ epubUrl: r.epubUrl, coverUrl: r.coverUrl })
  }

  const allChecked = !!kdp && kdp.attestations.every((a) => checked[a.id])
  return (
    <div className="mt-4 rounded-lg border p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-medium"><Package className="h-4 w-4" />Publish on Amazon KDP</div>
        {kdp?.approval && <Badge>Approved for upload</Badge>}
      </div>
      <p className="text-sm text-muted-foreground">
        Builds the files KDP asks for. You upload them in your own KDP account — there is no publishing link from here, and nothing about a sales rank is promised or implied.
      </p>
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      {blockers.length > 0 && <ul className="list-disc pl-5 text-sm text-red-600">{blockers.map((b) => <li key={b}>{b}</li>)}</ul>}
      <Button onClick={build} disabled={busy} variant={kdp ? "outline" : "default"}>
        {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}{kdp ? "Rebuild the package" : "Build the KDP package"}
      </Button>
      {kdp && (
        <div className="space-y-3 text-sm">
          <div><span className="font-medium">{kdp.title}</span>{kdp.subtitle ? ` — ${kdp.subtitle}` : ""} · {kdp.words.toLocaleString()} words · cover: {kdp.coverArt === "image_rail" ? "AI art + typography" : "typography only"}</div>
          {(kdp.publication || kdp.brand) && (
            <div className="text-xs text-muted-foreground">
              {kdp.publication ? <>Published as {PUBLICATION_LABEL[kdp.publication.context] ?? kdp.publication.context} (owner: {kdp.publication.owner}).</> : null}
              {kdp.brand ? <> Brand on the cover: {kdp.brand.source === "platform" ? "the platform's" : "your brokerage's"} — logo {kdp.brand.logo === "embedded" ? "on the cover" : kdp.brand.logo === "unreadable" ? "could not be read, so it was left off" : "none on file"}; {kdp.brand.tagline ? `tagline “${kdp.brand.tagline}”` : "no approved tagline"}.</> : null}
            </div>
          )}
          <div><span className="font-medium">Keywords (up to 7):</span> {kdp.keywords.join(" · ")}</div>
          <div><span className="font-medium">Suggested categories</span> (confirm in KDP&rsquo;s picker): {kdp.categorySuggestions.join(" | ")}</div>
          <div className="rounded border p-2 text-xs" dangerouslySetInnerHTML={{ __html: kdp.descriptionHtml }} />
          <div><span className="font-medium">When KDP asks about AI content:</span> text — {kdp.aiDisclosure.text.replace("_", "-")}; images — {kdp.aiDisclosure.images.replace("_", "-")}. <span className="text-muted-foreground">{kdp.aiDisclosure.explanation}</span></div>
          {kdp.warnings.length > 0 && <ul className="list-disc pl-5 text-xs text-amber-700">{kdp.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
          <div className="text-xs text-muted-foreground">Paperback: about {kdp.paperback.estimatedPages} pages at 6×9 in, inside margin {kdp.paperback.insideMarginIn ?? "—"} in. The paperback interior file is not produced yet (see the warning above).</div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={link} disabled={busy}><Download className="mr-2 h-4 w-4" />Get the EPUB and cover links</Button>
            {links && <>
              <a className="text-primary underline text-sm" href={links.epubUrl} target="_blank" rel="noreferrer">Book (EPUB)</a>
              <a className="text-primary underline text-sm" href={links.coverUrl} target="_blank" rel="noreferrer">Cover (JPEG)</a>
            </>}
          </div>
          {!kdp.approval && (
            <div className="space-y-2 rounded border p-3">
              <div className="font-medium">Before you upload, confirm each statement:</div>
              {kdp.attestations.map((a) => (
                <label key={a.id} className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={!!checked[a.id]} onChange={(e) => setChecked((c) => ({ ...c, [a.id]: e.target.checked }))} /><span>{a.text}</span></label>
              ))}
              <Button size="sm" onClick={approve} disabled={busy || !allChecked}>Approve for upload</Button>
            </div>
          )}
          {kdp.approval && <div className="text-xs text-muted-foreground">Approved {new Date(kdp.approval.at).toLocaleString()}.</div>}
        </div>
      )}
    </div>
  )
}


type BookSummary = NonNullable<Awaited<ReturnType<typeof getBookProjectAction>> extends { book?: infer B } ? B : never>

const STAGE_LABELS: Record<string, string> = {
  research: "Researching what readers ask",
  outline: "Planning the chapters",
  chapters: "Writing original chapters",
  fact_check: "Fact-checking every claim",
  edit: "Editing (facts + fair housing)",
  layout: "Cover, contents and layout",
  ready_for_review: "Ready for your review",
}

interface Props {
  magnetId: string
  /** Called when the stage changes so the parent can enable publish once the book is ready. */
  onStage?: (stage: string) => void
}

export function BookProjectPanel({ magnetId, onStage }: Props) {
  const [book, setBook] = useState<BookSummary | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [auto, setAuto] = useState(true)
  const [pdfUrl, setPdfUrl] = useState<string | null>(null)
  // THE HUMAN'S REWRITE of an escalated chapter — the AI reached its cap, so the reviewer owns the words now.
  const [revising, setRevising] = useState<Record<number, string>>({})
  const [saving, setSaving] = useState<number | null>(null)
  const alive = useRef(true)

  async function handleReviseChapter(n: number) {
    const text = (revising[n] ?? book?.chapters[n - 1]?.body ?? "").trim()
    setSaving(n)
    setError(null)
    try {
      const r = await reviseBookChapterAction(magnetId, n, text)
      if (!alive.current) return
      if (!r.success) { setError(r.error ?? "The revision was not saved"); return }
      setBook(r.book ?? null)
      setPdfUrl(r.book?.pdfUrl ?? null)
      onStage?.(r.stage)
      setRevising((prev) => { const next = { ...prev }; delete next[n]; return next })
      // The corrected book re-lays out (a fresh PDF) — resume the auto-continue.
      setAuto(true)
    } finally {
      if (alive.current) setSaving(null)
    }
  }

  useEffect(() => {
    alive.current = true
    getBookProjectAction(magnetId).then((r) => {
      if (!alive.current) return
      if (!r.success) { setError(r.error ?? "Could not load the book"); return }
      setBook(r.book ?? null)
      setPdfUrl(r.ref?.pdfUrl ?? r.book?.pdfUrl ?? null)
      if (r.book?.stage) onStage?.(r.book.stage)
    })
    return () => { alive.current = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [magnetId])

  // AUTO-CONTINUE: while the book is unfinished and not paused, ask for the next stage as soon as the last one lands.
  useEffect(() => {
    if (!auto || busy || !book || book.stage === "ready_for_review") return
    let cancelled = false
    setBusy(true)
    setError(null)
    advanceBookProjectAction(magnetId).then((r) => {
      if (cancelled || !alive.current) return
      setBusy(false)
      if (!r.success) { setError(r.error ?? "The stage did not land — continue when ready."); setAuto(false); return }
      setBook(r.book ?? null)
      setPdfUrl(r.book?.pdfUrl ?? null)
      onStage?.(r.stage)
    })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, book?.stage, book?.chapters.length, book?.chapters.filter((c) => c.edited).length])

  if (error && !book) return <p className="text-sm text-destructive" role="alert">{error}</p>
  if (!book) return <p className="text-sm text-muted-foreground">Loading the book…</p>

  const done = book.stage === "ready_for_review"
  const stageIndex = ["research", "outline", "chapters", "fact_check", "edit", "layout", "ready_for_review"].indexOf(book.stage)

  return (
    <div className="space-y-4 rounded-lg border p-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <BookOpen className="h-4 w-4 text-primary" />
          <p className="text-sm font-medium">{book.title}</p>
          <Badge variant={done ? "default" : "outline"}>{STAGE_LABELS[book.stage] ?? book.stage}</Badge>
        </div>
        {!done && (
          <Button type="button" size="sm" variant="secondary" onClick={() => setAuto((a) => !a)} disabled={busy && auto}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : auto ? <Pause className="h-4 w-4 mr-1" /> : <Play className="h-4 w-4 mr-1" />}
            {busy ? "Working…" : auto ? "Pause" : "Continue writing"}
          </Button>
        )}
      </div>
      {book.subtitle && <p className="text-xs text-muted-foreground">{book.subtitle}</p>}

      <ol className="grid grid-cols-4 sm:grid-cols-7 gap-1 text-[10px] text-muted-foreground" aria-label="Book stages">
        {["Research", "Outline", "Chapters", "Fact check", "Edit", "Layout", "Review"].map((label, i) => (
          <li key={label} className={`rounded px-1 py-1 text-center ${i < stageIndex ? "bg-green-100 text-green-800" : i === stageIndex ? "bg-primary/10 text-primary font-medium" : "bg-muted"}`}>{label}</li>
        ))}
      </ol>

      {/* WHY THIS TOPIC (wave 144 — owner ruling 15): the demand evidence research recorded, so the human sees the case
          for the book — never a bestseller promise. */}
      {book.evidence && (
        <div className="rounded border p-2 text-xs space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-medium">Topic evidence</span>
            <Badge variant={book.evidence.verdict === "evidenced" ? "default" : "outline"}>{book.evidence.verdict.replace(/_/g, " ")}</Badge>
          </div>
          {book.evidence.audienceProblem && <p><span className="font-medium">The problem it solves:</span> {book.evidence.audienceProblem}</p>}
          {book.evidence.gaps.length > 0 && <p><span className="font-medium">Unmet questions:</span> {book.evidence.gaps.join(" · ")}</p>}
          <p className="text-muted-foreground">
            {book.evidence.positioningResearched
              ? (book.evidence.competitorTitles.length > 0 ? `Competing titles: ${book.evidence.competitorTitles.join(" · ")}` : "No competing title found.")
              : `Competitor positioning was not researched${book.evidence.positioningNote ? ` (${book.evidence.positioningNote})` : ""} — every question above is an unverified gap.`}
            {book.evidence.conversion ? ` · This brokerage's ${book.evidence.conversion.magnets} similar magnet(s) captured ${book.evidence.conversion.captures} lead(s).` : ""}
          </p>
          {book.evidence.verdict !== "evidenced" && book.evidence.reasons.length > 0 && <p className="text-destructive">{book.evidence.reasons.join(" ")}</p>}
        </div>
      )}

      {book.outline.length > 0 && (
        <ul className="space-y-1">
          {book.outline.map((heading, i) => {
            const ch = book.chapters[i]
            return (
              <li key={heading} className="text-xs flex items-start gap-2">
                <span className="font-mono text-muted-foreground w-6 shrink-0">{i + 1}.</span>
                <div className="min-w-0 flex-1">
                  <span className="font-medium">{heading}</span>
                  {ch ? <span className="text-muted-foreground"> — {ch.words} words{ch.edited ? ", edited" : ""}</span> : <span className="text-muted-foreground"> — not written yet</span>}
                  {ch?.escalated && <p className="text-destructive">Fair-housing review needed: the AI rewrote this chapter twice and it still mentions {ch.findings.join(", ")} — rewrite it below before publishing.</p>}
                  {/* THE HUMANIZED REVIEW (wave 144 — owner ruling 15): a chapter that still reads machine-written is the human's to revise. */}
                  {ch && !ch.escalated && ch.aiTells.length > 0 && (
                    <p className="text-amber-700">Humanized review: this chapter still reads machine-written (&ldquo;{ch.aiTells.slice(0, 3).join("”, “")}&rdquo;) — revise it in your own words before publishing.</p>
                  )}
                  {ch?.escalated || (ch && ch.aiTells.length > 0 && revising[i + 1] !== undefined) ? (
                    <div className="mt-1 space-y-1">
                      <Textarea rows={8} aria-label={`Rewrite chapter ${i + 1}`} value={revising[i + 1] ?? ch.body ?? ""} onChange={(e) => setRevising((prev) => ({ ...prev, [i + 1]: e.target.value }))} />
                      <Button type="button" size="sm" variant="secondary" disabled={saving === i + 1 || busy} onClick={() => void handleReviseChapter(i + 1)}>
                        {saving === i + 1 ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : null}
                        {ch.escalated ? "Save corrected chapter" : "Save revised chapter"}
                      </Button>
                    </div>
                  ) : ch && ch.aiTells.length > 0 ? (
                    <div className="mt-1 space-y-1">
                      {ch.preview ? <p className="text-muted-foreground line-clamp-2">{ch.preview}</p> : null}
                      <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => setRevising((prev) => ({ ...prev, [i + 1]: ch.body ?? "" }))}>Revise chapter</Button>
                    </div>
                  ) : ch?.preview ? <p className="text-muted-foreground line-clamp-2">{ch.preview}</p> : null}
                </div>
              </li>
            )
          })}
        </ul>
      )}

      <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
        <span>{book.chapters.length} chapter(s)</span>
        <span>{book.factFindings} fact-check finding(s)</span>
        <span>{book.cost.model_calls} model call(s), {book.cost.tokens.toLocaleString()} tokens</span>
        {book.pageCount ? <span>{book.pageCount} pages</span> : null}
        {book.chapters.length > 0 && (
          <span>
            {(() => {
              // "Not scanned yet" is never rendered as "clean": the tells are read by the edit pass.
              const scanned = book.chapters.filter((c) => c.edited).length
              const open = book.chapters.filter((c) => c.aiTells.length > 0).length
              if (scanned === 0) return "Humanized review: after the edit pass"
              return open > 0 ? `Humanized review: ${open} chapter(s) to revise` : `Humanized review: no machine-written tells in ${scanned} edited chapter(s)`
            })()}
          </span>
        )}
      </div>

      {done && pdfUrl && (
        <a href={pdfUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 text-sm text-primary hover:underline">
          <Download className="h-4 w-4" /> Download the finished book (PDF)
        </a>
      )}
      {done && book.needsHumanReview.length > 0 && (
        <p className="text-xs text-destructive">Chapter{book.needsHumanReview.length === 1 ? "" : "s"} {book.needsHumanReview.join(", ")} need{book.needsHumanReview.length === 1 ? "s" : ""} your fair-housing rewrite — the AI reached its two-rewrite cap.</p>
      )}
      {error && <p className="text-xs text-destructive" role="alert">{error}</p>}
      {done && book.needsHumanReview.length === 0 && <KdpPublishingPanel magnetId={magnetId} />}
      {book.log.length > 0 && (
        <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer">What the writer did</summary>
          <ul className="mt-1 space-y-0.5">{book.log.map((l, i) => <li key={i}>{new Date(l.at).toLocaleString()} — {l.note}</li>)}</ul>
        </details>
      )}
    </div>
  )
}
