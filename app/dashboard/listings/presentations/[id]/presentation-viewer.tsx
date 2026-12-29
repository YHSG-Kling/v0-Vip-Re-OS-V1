"use client"

/**
 * PresentationViewer — slide-by-slide renderer for the listing presentation
 * deck assembled by the Sprint J builder. Keyboard arrow navigation, mobile
 * tap navigation, and a "present" full-screen mode the agent can walk a
 * seller through at the kitchen table.
 *
 * Layouts supported (matches SlideDeckSlide["layout"] in the builder):
 *   title | value-range | net-sheet | marketing | timeline | next-steps | comps
 */

import { useEffect, useState, useTransition } from "react"
// WAVE 159 (159K3 — the 159D handoff): the buyer pack's button (shopping_agent's producer) is a server action door.
import { createBuyerConsultationPackAction } from "@/app/actions/artifact-pdf-actions"
// Round QZ pass 6 (lane TB): the seller-link door (the listing's own seller, never the caller's choice).
import { linkPresentationToListingSeller } from "@/app/actions/presentations-list"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { ChevronLeft, ChevronRight, Maximize2, Minimize2, FileText, Home, BarChart, Megaphone, Calendar, ListChecks, ImagePlus, Link2 } from "lucide-react"
// round QZ pass 2 (lane FQ2): the TITLED cover reads the two rules that already exist — the masthead's palette (the tenant's primary
// with whichever ink reads better on it, else the neutral) and the tenant's initials when no logo is on file — never a third copy
import { mastheadPalette } from "@/lib/kernel/newsletter/section-types"
import { brandTileInitials, DEFAULT_PRODUCT_BRAND } from "@/lib/platform/product-brand"

export interface Presentation {
  id:                 string
  propertyAddress:    string | null
  state:              string | null
  appointmentAt:      string | null
  builtAt:            string
  cmaSnapshot: {
    low:        number
    mid:        number
    high:       number
    confidence: number
    narrative:  string
  }
  netSheet: Array<{
    pricePoint:               "conservative" | "target" | "aspirational"
    listPrice:                number
    /** WAVE 158 (158F): null = not provided — never printed as $0. */
    estimatedCommission:      number | null
    estimatedClosingCosts:    number | null
    estimatedSellerProceeds:  number
    /** WAVE 158 (158F): "Estimated proceeds BEFORE … not yet provided" — travels with the proceeds figure. */
    proceedsLabel?: string
    breakdown?: Record<string, number | undefined>
    /** WAVE 157 (D02): where the commission came from, and whether the totals exclude it. */
    commissionBasis?: string
    commissionLabel?: string
    totalsExcludeCommission?: boolean
  }>
  marketingPlan: {
    comingSoonStrategy: string
    photographyPlan:    string
    openHousePlan:      string
    digitalChannels:    string[]
    printChannels:      string[]
    mlsHighlights:      string[]
    predictedDom:       number | null
    recommendedTier:    "essential" | "premium" | "luxury"
  } | null
  slideDeck: Array<{
    title:   string
    layout:  "title" | "value-range" | "comps" | "marketing" | "net-sheet" | "timeline" | "next-steps"
    content: unknown
  }>
  packetDocumentId: string | null
  status:           string
  agentName:        string | null
  brokerageName:    string | null
  /** WAVE 159 (159K3): listing_presentations.presentation_type — a buyer consultation gets the buyer's pack, never a seller kit. */
  presentationType?: string | null
  /** WAVE 159 (159K3): the seller's PRIVATE plan link (signed for this seller and kit version); null when it cannot be issued. */
  sellerShareUrl?: string | null
  sellerShareNote?: string | null
  /** round QZ pass 2 (lane FQ2): what to do when no link can be issued (a status with no next step left the agent stuck) */
  sellerShareNext?: { label: string; href: string } | null
  /** round QZ pass 2 (lane FQ2): the brokerage's own color and https logo for the TITLED cover; null = not on file */
  brandColor?: string | null
  brandLogoUrl?: string | null
  /** round QZ pass 6 (lane TB): the listing the address names in this tenant (presell-policy.ts loadPresentationListing), null = none */
  listingId?: string | null
  /** round QZ pass 6 (lane TB): the photo that listing already publishes — the cover's photo; null = none on file */
  coverPhotoUrl?: string | null
  /** round QZ pass 6 (lane TB): "Link Helen Castillo" — the listing's seller can be linked here (no private link until then) */
  sellerLinkLabel?: string | null
}


/** WAVE 159 (159K3): the agent's actions on this plan — the buyer's pack (buyer consultation) or the seller's private link. */
function PresentationActions({ presentation }: { presentation: Presentation }) {
  const [pending, start] = useTransition()
  const [note, setNote] = useState<string | null>(null)
  const isBuyer = (presentation.presentationType ?? "").trim().toLowerCase() === "buyer_consultation"
  if (isBuyer) {
    return (
      <div className="flex items-center gap-2">
        <Button size="sm" variant="secondary" disabled={pending} onClick={() => start(async () => {
          const r = await createBuyerConsultationPackAction({ presentationId: presentation.id })
          setNote(r.success ? "The buyer's pack is ready — preview and approve it in Marketing Studio → Create." : (r.error ?? "The buyer's pack could not be prepared."))
        })}>
          {pending ? "Preparing…" : "Prepare the buyer's pack"}
        </Button>
        {note && <span role="status" className="text-xs text-muted-foreground">{note}</span>}
      </div>
    )
  }
  if (!presentation.sellerShareUrl) return presentation.sellerShareNote ? (
    <span className="text-xs text-muted-foreground" data-seller-share-note="">
      {presentation.sellerShareNote}
      {presentation.sellerLinkLabel ? (
        <>
          {" "}
          <Button size="sm" variant="link" className="h-auto gap-1 p-0 text-xs font-medium" disabled={pending} data-link-seller="" onClick={() => start(async () => {
            const r = await linkPresentationToListingSeller(presentation.id).catch(() => ({ success: false as const, error: "Could not reach the server — nothing was changed." }))
            if (!r.success) { setNote(r.error); return }
            // the door revalidates this page, so the private link replaces this line on the refreshed render
            setNote(`Linked${r.sellerName ? ` to ${r.sellerName}` : ""}.`)
          })}>
            <Link2 className="h-3 w-3" aria-hidden="true" />{pending ? "Linking…" : presentation.sellerLinkLabel}
          </Button>
        </>
      ) : presentation.sellerShareNext ? <> <Link href={presentation.sellerShareNext.href} className="font-medium text-primary underline underline-offset-2">{presentation.sellerShareNext.label}</Link></> : null}
      {note && <span role="status" className="ml-2">{note}</span>}
    </span>
  ) : null
  return (
    <div className="flex items-center gap-2">
      <Button size="sm" variant="secondary" onClick={() => { void navigator.clipboard?.writeText(presentation.sellerShareUrl!).then(() => setNote("Copied. Send it only to the seller.")).catch(() => setNote("Copy failed — select the link instead.")) }}>
        Copy the seller&apos;s private link
      </Button>
      {note && <span role="status" className="text-xs text-muted-foreground">{note}</span>}
    </div>
  )
}

const layoutIcons: Record<Presentation["slideDeck"][number]["layout"], React.ElementType> = {
  title:        Home,
  "value-range": BarChart,
  comps:        BarChart,
  marketing:    Megaphone,
  "net-sheet":  FileText,
  timeline:     Calendar,
  "next-steps": ListChecks,
}

export default function PresentationViewer({ presentation }: { presentation: Presentation }) {
  const [slideIdx, setSlideIdx] = useState(0)
  const [presentMode, setPresentMode] = useState(false)
  const slide = presentation.slideDeck[slideIdx]
  const total = presentation.slideDeck.length

  // Keyboard nav
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight" || e.key === " ") setSlideIdx(i => Math.min(total - 1, i + 1))
      if (e.key === "ArrowLeft")                   setSlideIdx(i => Math.max(0, i - 1))
      if (e.key === "Escape" && presentMode)       setPresentMode(false)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [total, presentMode])

  if (!slide) {
    return (
      <div className="p-8 text-center text-muted-foreground">
        Presentation has no slides yet.
      </div>
    )
  }

  const Icon = layoutIcons[slide.layout]

  return (
    <div className={presentMode
      ? "fixed inset-0 z-50 bg-slate-900 text-white overflow-y-auto"
      : "min-h-screen bg-gradient-to-b from-slate-50 to-slate-100 dark:from-slate-950 dark:to-slate-900"
    }>
      {/* Header bar (hidden in present mode unless hovered) */}
      {!presentMode && (
        <div className="border-b bg-white dark:bg-slate-950 sticky top-0 z-10">
          {/* WAVE 159 QZ (lane FF): on a phone the header STACKS — the property line keeps the full width (it used to be
              squeezed to nothing by the actions beside it, so the deck no longer said which home it was for, the agent line
              wrapped one word per line and Present ran off the right edge), and the actions wrap onto their own row under
              it. From sm up it is the one row it always was. */}
          {/* Round QZ (lane FR-B): TWO ROWS at every width. From sm up it was one row whose actions could not shrink, and the seller
              note there is a full sentence — at 1440 it pushed the address off the left edge (a stray "‹" over the note), the "1 / 6"
              past the right edge and Present out of view, and the page scrolled sideways (reviewer S3). Row 1 is the home and who
              prepared it; row 2 the note (it wraps) and, right-aligned, the count and Present. */}
          <div className="mx-auto max-w-5xl px-4 py-3 flex flex-col gap-2" data-presentation-header>
            <div className="flex items-center gap-2 min-w-0">
              <Button asChild variant="ghost" size="sm" className="shrink-0">
                <Link href="/dashboard/listings" aria-label="Back to listings"><ChevronLeft className="h-4 w-4" /></Link>
              </Button>
              <div className="min-w-0">
                <p className="text-sm font-semibold truncate">
                  {presentation.propertyAddress ?? "Listing presentation"}
                </p>
                <p className="text-xs text-muted-foreground truncate">
                  {presentation.agentName ?? "Agent"}{presentation.brokerageName ? ` · ${presentation.brokerageName}` : ""}
                </p>
              </div>
            </div>
            {/* Round QZ pass 6 (lane TB): Present is THE action (the filled primary); the private-link note moved under the deck as
                one line, where it no longer competes with the deck above it. */}
            <div className="flex flex-wrap items-center gap-2 sm:gap-x-4" data-presentation-actions>
              <div className="ml-auto flex shrink-0 items-center gap-2">
                <Badge variant="outline">{slideIdx + 1} / {total}</Badge>
                <Button size="sm" onClick={() => setPresentMode(true)} className="gap-1" data-present="">
                  <Maximize2 className="h-3.5 w-3.5" /> Present
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Slide */}
      {/* WAVE 159 QZ (lane FF): on a phone the slide is less padded (p-5) so the Back / Next row lands on the first screen
          instead of under the bottom nav and the launchers; sm and up keep p-12. The end of the page clears the bottom nav
          and launchers through the shell's own clearance (app-shell.tsx).
          Round QZ pass 2 (lane FQ2): the frame keeps a SLIDE's shape — 16:9 (aspect-video), growing only when a slide's content
          needs more — instead of a viewport-height box (min-h 60vh made the cover ~1,570 px tall in a tall window, 80% blank;
          reviewer S3). The cover is TITLED: the brokerage's color, its logo or initials, the address, who prepared it. */}
      <div className={presentMode ? "px-8 py-12 max-w-5xl mx-auto" : "max-w-5xl mx-auto px-4 py-4 sm:py-8"}>
        {/* Round QZ (lane FR-B): the slide FILLS its card — the shared Card's own py-6 / gap-6 drew a white band above and below the
            16:9 frame (reviewer S3). Slides are made for a video (owner ruling), so the frame stays 16:9. */}
        <Card className={`gap-0 overflow-hidden py-0 ${presentMode ? "border-slate-700 bg-slate-800 text-white" : ""}`}>
          <CardContent className={`relative flex aspect-video flex-col ${presentMode ? "p-8 sm:p-12" : "p-5 sm:p-12"}`} data-slide-card
            style={slide.layout === "title" ? { background: mastheadPalette(presentation.brandColor).bg, color: mastheadPalette(presentation.brandColor).ink } : undefined}>
            {slide.layout === "title" ? <TitleCover slide={slide} presentation={presentation} /> : (
              <>
                <div className="flex items-center gap-2 mb-6">
                  <Icon className={presentMode ? "h-5 w-5 text-emerald-400" : "h-5 w-5 text-emerald-600"} />
                  <h2 className={`text-xl sm:text-2xl font-semibold ${presentMode ? "text-white" : "text-slate-900 dark:text-slate-100"}`}>
                    {slide.title}
                  </h2>
                </div>
                <SlideContent slide={slide} presentation={presentation} presentMode={presentMode} />
              </>
            )}
          </CardContent>
        </Card>

        {/* Per-slide nav */}
        <div className="flex items-center justify-between gap-2 mt-4" data-slide-nav>
          <Button variant="outline" disabled={slideIdx === 0} onClick={() => setSlideIdx(i => i - 1)}>
            <ChevronLeft className="h-4 w-4 mr-1" /> Back
          </Button>
          {presentMode && (
            <Button variant="outline" size="sm" onClick={() => setPresentMode(false)}>
              <Minimize2 className="h-3.5 w-3.5 mr-1" /> Exit present mode
            </Button>
          )}
          {slideIdx < total - 1 ? (
            <Button variant="outline" onClick={() => setSlideIdx(i => i + 1)}>
              Next <ChevronRight className="h-4 w-4 ml-1" />
            </Button>
          ) : presentation.packetDocumentId ? (
            <Button asChild>
              <Link href={`/dashboard/listings/new?documentId=${presentation.packetDocumentId}`}>
                Sign listing agreement <ChevronRight className="h-4 w-4 ml-1" />
              </Link>
            </Button>
          ) : (
            /* Not a control — the deck simply ends here when no listing packet
               was generated for this presentation, so there is nothing to sign
               yet. Rendered as the status it is rather than as a dead button. */
            <span className="text-sm text-muted-foreground px-3">End of deck</span>
          )}
        </div>

        {!presentMode && (
          <>
            {/* Round QZ pass 6 (lane TB): the seller's private-link line, ONE line under the deck (it sat above it in three). */}
            <div className="mt-3" data-presentation-note>
              <PresentationActions presentation={presentation} />
            </div>
            {/* The cover has no photo yet and the listing is known: say where one comes from (the listing's photos). */}
            {slide.layout === "title" && !presentation.coverPhotoUrl && presentation.listingId && (
              <p className="mt-2 text-xs text-muted-foreground" data-cover-photo-next>
                <Link href={`/dashboard/listings/${presentation.listingId}/media`} className="inline-flex items-center gap-1 font-medium text-primary underline-offset-2 hover:underline">
                  <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />Add a cover photo
                </Link>{" "}
                — the listing&apos;s first photo becomes the cover.
              </p>
            )}
            {/* Every slide at a glance — jump to any of them (the space under Back / Next was blank at 390 and at 1440). */}
            <ol aria-label="Slides" className="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6" data-slide-strip>
              {presentation.slideDeck.map((s, i) => {
                const SIcon = layoutIcons[s.layout] ?? FileText
                const on = i === slideIdx
                return (
                  <li key={`${i}-${s.title}`}>
                    <button type="button" onClick={() => setSlideIdx(i)} aria-current={on ? "step" : undefined}
                      className={`flex h-full w-full items-start gap-2 rounded-md border px-2.5 py-2 text-left text-xs transition-colors ${on ? "border-primary bg-primary/5 text-foreground" : "border-border bg-white text-muted-foreground hover:bg-muted/50 dark:bg-slate-950"}`}>
                      <span className="font-semibold tabular-nums">{i + 1}</span>
                      <SIcon className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span className="min-w-0 break-words font-medium leading-snug">{s.title}</span>
                    </button>
                  </li>
                )
              })}
            </ol>
          </>
        )}
      </div>
    </div>
  )
}

// ─── The cover ─────────────────────────────────────────────────────────────
/** The TITLED cover (round QZ pass 2, lane FQ2): it fills the 16:9 frame in the brokerage's color — the brokerage's logo or its
 *  initials, the deck's title, the address, the subtitle, who prepared it. Nothing on it is invented: the only photo drawn is the one
 *  the presentation's own listing already publishes (round QZ pass 6, lane TB — the presentation row carries none of its own), and
 *  a brokerage with no logo shows its initials. */
function TitleCover({ slide, presentation }: { slide: Presentation["slideDeck"][number]; presentation: Presentation }) {
  const c = (slide.content ?? {}) as { propertyAddress?: string; subtitle?: string }
  const { ink, bg } = mastheadPalette(presentation.brandColor)
  // the tenant's initials — none at all (never the product's letter, never the agent's) when no brokerage name was read
  const initials = presentation.brokerageName ? brandTileInitials(presentation.brokerageName, DEFAULT_PRODUCT_BRAND.name) : null
  const address = c.propertyAddress ?? presentation.propertyAddress ?? ""
  // Round QZ pass 6 (lane TB): the cover carries THE LISTING'S OWN PHOTO when it publishes one (presell-policy.ts listingCoverPhoto —
  // the photo this brokerage already shows for this home on its listing page, so the right to use it is the listing's), on the right
  // from sm and under a brand-color veil on a phone. A photo that fails to load leaves the titled cover as it was.
  const [photoOk, setPhotoOk] = useState(true)
  const photo = presentation.coverPhotoUrl && photoOk ? presentation.coverPhotoUrl : null
  return (
    <>
    {photo && (
      <div aria-hidden="true" className="absolute inset-0 sm:left-auto sm:w-[46%]" data-cover-photo>
        {/* eslint-disable-next-line @next/next/no-img-element -- the listing's own photo (https or same-origin) */}
        <img src={photo} alt="" className="h-full w-full object-cover" onError={() => setPhotoOk(false)} />
        <div className="absolute inset-0 opacity-80 sm:opacity-100" style={{ background: `linear-gradient(to right, ${bg} 0%, ${bg} 2%, transparent 38%)` }} />
        <div className="absolute inset-0 sm:hidden" style={{ background: bg, opacity: 0.72 }} />
      </div>
    )}
    <div className={`relative flex flex-1 flex-col justify-between gap-6 ${photo ? "sm:max-w-[58%]" : ""}`} data-title-cover>
      <div className="flex items-center gap-3">
        {presentation.brandLogoUrl ? (
          <img src={presentation.brandLogoUrl} alt={`${presentation.brokerageName ?? "Brokerage"} logo`} className="h-10 w-auto max-w-[45%] rounded bg-white/95 object-contain p-1.5 sm:h-14" />
        ) : initials ? (
          <span aria-hidden className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-2 text-base font-semibold sm:h-14 sm:w-14 sm:text-lg" style={{ borderColor: ink }}>{initials}</span>
        ) : null}
        {presentation.brokerageName ? <span className="text-sm font-medium sm:text-base">{presentation.brokerageName}</span> : null}
      </div>
      <div className="space-y-2">
        {c.subtitle ? <p className="text-xs font-semibold uppercase tracking-wider opacity-90">{c.subtitle}</p> : null}
        <h2 className="text-2xl font-semibold leading-tight sm:text-4xl lg:text-5xl">{slide.title}</h2>
        {address ? <p className="text-base sm:text-2xl lg:text-3xl">{address}</p> : null}
      </div>
      <p className="text-sm opacity-90">Prepared by {presentation.agentName ?? "your agent"}{presentation.brokerageName ? ` · ${presentation.brokerageName}` : ""}</p>
    </div>
    </>
  )
}

// ─── Slide content layouts ─────────────────────────────────────────────────

function SlideContent({
  slide, presentation, presentMode,
}: {
  slide:        Presentation["slideDeck"][number]
  presentation: Presentation
  presentMode:  boolean
}) {
  const muted = presentMode ? "text-slate-300" : "text-muted-foreground"

  switch (slide.layout) {
    // TOMBSTONE (round QZ pass 2, lane FQ2): the "title" layout no longer renders here — the cover is TitleCover above (the viewer
    // draws it in place of the icon row and SlideContent), titled in the brokerage's color with its logo or initials.
    case "value-range": {
      const c = slide.content as { low: number; mid: number; high: number; narrative: string }
      return (
        <div className="space-y-6">
          {/* one column on a phone: three ~95 px cells could not hold a price (lane SC2) */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 sm:gap-4">
            {[
              { label: "Conservative", value: c.low,  border: presentMode ? "border-slate-600" : "border-slate-300" },
              { label: "Target",       value: c.mid,  border: presentMode ? "border-emerald-500" : "border-emerald-500", highlight: true },
              { label: "Aspirational", value: c.high, border: presentMode ? "border-slate-600" : "border-slate-300" },
            ].map(p => (
              <div key={p.label} className={`rounded-lg border-2 p-4 text-center ${p.border} ${p.highlight ? (presentMode ? "bg-emerald-950/40" : "bg-emerald-50") : ""}`}>
                <p className={`text-xs uppercase tracking-wider ${muted}`}>{p.label}</p>
                <p className={`text-2xl font-semibold mt-1 ${presentMode ? "text-white" : ""}`}>${p.value.toLocaleString()}</p>
              </div>
            ))}
          </div>
          {c.narrative && (
            <div className={`rounded-lg p-4 ${presentMode ? "bg-slate-700" : "bg-slate-50 dark:bg-slate-800"}`}>
              <p className={`text-sm leading-relaxed ${presentMode ? "text-slate-200" : ""}`}>{c.narrative}</p>
            </div>
          )}
        </div>
      )
    }

    case "net-sheet": {
      const c = slide.content as { rows: Presentation["netSheet"] }
      return (
        <div className="overflow-x-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" tabIndex={0} role="region" aria-label="Net sheet by price point">
          <table className="w-full text-sm">
            <thead className={presentMode ? "border-b border-slate-700" : "border-b"}>
              <tr>
                <th className="text-left py-3">Price point</th>
                <th className="text-right py-3">List price</th>
                <th className="text-right py-3">Commission</th>
                <th className="text-right py-3">Closing costs</th>
                <th className={`text-right py-3 font-semibold ${presentMode ? "text-emerald-400" : "text-emerald-600"}`}>{(c.rows ?? presentation.netSheet).some((r) => r.proceedsLabel) ? "Proceeds before missing inputs*" : "Net to you"}</th>
              </tr>
            </thead>
            <tbody>
              {(c.rows ?? presentation.netSheet).map(row => (
                <tr key={row.pricePoint} className={`border-b ${presentMode ? "border-slate-700" : ""}`}>
                  <td className="py-3 font-medium capitalize">{row.pricePoint}</td>
                  <td className="text-right">${row.listPrice.toLocaleString()}</td>
                  <td className={`text-right ${muted}`} title={row.commissionLabel}>{row.totalsExcludeCommission || row.estimatedCommission == null ? "not provided" : `-$${row.estimatedCommission.toLocaleString()}`}</td>
                  <td className={`text-right ${muted}`}>{row.estimatedClosingCosts == null ? "not provided" : `-$${row.estimatedClosingCosts.toLocaleString()}`}</td>
                  <td className={`text-right font-semibold ${presentMode ? "text-emerald-400" : "text-emerald-600"}`}>
                    ${row.estimatedSellerProceeds.toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {/* WAVE 157 (D02): the commission's source, said once under the table (never a default rate). */}
          {(c.rows ?? presentation.netSheet)[0]?.commissionLabel && (
            <p className={`mt-2 text-xs ${muted}`}>Commission: {(c.rows ?? presentation.netSheet)[0]?.commissionLabel}</p>
          )}
          {(c.rows ?? presentation.netSheet)[0]?.proceedsLabel && (
            <p className={`mt-1 text-xs ${muted}`}>* {(c.rows ?? presentation.netSheet)[0]?.proceedsLabel}</p>
          )}
        </div>
      )
    }

    case "marketing": {
      const c = slide.content as Presentation["marketingPlan"]
      if (!c) return <p className={muted}>No marketing plan defined.</p>
      return (
        <div className="space-y-4">
          <div>
            <p className="text-sm font-semibold mb-1">Recommended tier</p>
            <Badge className="capitalize">{c.recommendedTier}</Badge>
          </div>
          <Section title="Coming Soon strategy" muted={muted}>{c.comingSoonStrategy}</Section>
          <Section title="Photography" muted={muted}>{c.photographyPlan}</Section>
          <Section title="Open house plan" muted={muted}>{c.openHousePlan}</Section>
          <div className="grid grid-cols-2 gap-4">
            <BulletList title="Digital" items={c.digitalChannels} muted={muted} />
            <BulletList title="Print" items={c.printChannels} muted={muted} />
          </div>
          <BulletList title="MLS highlights" items={c.mlsHighlights} muted={muted} />
          {c.predictedDom != null && (
            <p className={`text-xs ${muted}`}>Predicted days on market: <span className={presentMode ? "text-white" : "text-foreground"}>{c.predictedDom}</span></p>
          )}
        </div>
      )
    }

    case "timeline": {
      const c = slide.content as { steps: Array<{ day: string; label: string }> }
      return (
        <ol className="space-y-3">
          {(c.steps ?? []).map((s, i) => (
            <li key={i} className="flex items-start gap-3">
              <span className={`shrink-0 inline-flex items-center justify-center rounded-full h-6 w-6 text-xs font-semibold ${presentMode ? "bg-emerald-600 text-white" : "bg-emerald-100 text-emerald-700"}`}>
                {i + 1}
              </span>
              <div>
                <p className="text-sm font-medium">{s.day}</p>
                <p className={`text-sm ${muted}`}>{s.label}</p>
              </div>
            </li>
          ))}
        </ol>
      )
    }

    case "next-steps": {
      const c = slide.content as { forms?: string[]; state?: string; note?: string }
      return (
        <div className="space-y-3">
          {c.note && <p className={`text-sm ${muted}`}>{c.note}</p>}
          {(c.forms ?? []).length > 0 && (
            <ul className="space-y-1.5">
              {(c.forms ?? []).map((f, i) => (
                <li key={i} className="flex items-start gap-2 text-sm">
                  <span className={presentMode ? "text-emerald-400" : "text-emerald-600"}>✓</span>
                  <span>{f}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )
    }

    default:
      return <pre className={`text-xs ${muted}`}>{JSON.stringify(slide.content, null, 2)}</pre>
  }
}

function Section({ title, muted, children }: { title: string; muted: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-sm font-semibold mb-1">{title}</p>
      <p className={`text-sm ${muted}`}>{children}</p>
    </div>
  )
}

function BulletList({ title, items, muted }: { title: string; items: string[]; muted: string }) {
  return (
    <div>
      <p className="text-sm font-semibold mb-1">{title}</p>
      <ul className={`text-sm space-y-0.5 ${muted}`}>
        {items.map((item, i) => <li key={i}>· {item}</li>)}
      </ul>
    </div>
  )
}
