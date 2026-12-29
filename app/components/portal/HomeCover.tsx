"use client"

// app/components/portal/HomeCover.tsx — WAVE 159 round QZ (lane FQ3).
//
// THE cover of a home card on the client portal: the listing photo when there is one; otherwise a TITLED cover — the
// home's address over the tenant's brand color, with the tenant's logo or initials (lib/platform/product-brand.ts tenantMarkFrom). The
// reviewer found all six home cards on the buyer's Properties page drawing an empty grey box with a house glyph (or the
// "/placeholder.svg" crosshair) where the photo belongs — the owner's "incomplete placeholder art". A photo that fails to
// load falls back to the same titled cover, never to a broken image.
//
// Overlays (a fit badge, the save / rate buttons) are passed as children and sit above the cover; the title keeps clear of
// the bottom-right corner, where the cards put their buttons.

import { useState, type ReactNode } from "react"
import Link from "next/link"
import { listingPhotoUrl, readableTextOn, safeBrandColor, tenantInitials, type TenantMark } from "@/lib/platform/product-brand"

export type { TenantMark }

export interface HomeCoverProps {
  /** The listing photo, when one exists. */
  photoUrl?: string | null
  /** The home's address — the cover's title. */
  title: string
  /** A second line under the title (the city). */
  subtitle?: string | null
  /** The tenant whose mark the cover carries; null draws the neutral color and no mark. */
  brand?: TenantMark | null
  className?: string
  children?: ReactNode
  /**
   * With NO photo, draw a ~56 px header row instead of the tall titled band (wave 159 round QZ, lane FR-D: on the buyer's
   * match cards the band was ~190 px of brand color saying only the address the card body repeats). The row carries the
   * tenant's mark, the title, `note` under it ("Photos coming — ask Jordan") and `aside` (the card's badge and buttons) IN
   * FLOW — the overlay `children` are drawn only over a photo. A photo that fails to load falls back to this row too.
   */
  compact?: { note?: ReactNode; aside?: ReactNode }
  /**
   * On the tall titled cover (no photo), a short line at its top — "Photos coming soon" on the PUBLIC listing cards (wave 159
   * round QZ, lane SE: the tenant website, the agent page and a listing's "similar homes" drew a blank grey box where the photo
   * belongs). Never drawn over a photo.
   */
  note?: ReactNode
}

/** The tenant's logo when it has one, else its initials — the mark on a cover and in the portal header. */
export function TenantMarkBadge({ brand, size = "sm" }: { brand: TenantMark; size?: "sm" | "md" }) {
  const box = size === "md" ? "h-9 min-w-9 text-sm" : "h-7 min-w-7 text-[11px]"
  if (brand.logoUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- a tenant-supplied logo (https / same-origin only, product-brand.ts tenantMarkFrom)
      <img src={brand.logoUrl} alt={`${brand.name} logo`} className={`${size === "md" ? "h-9" : "h-7"} w-auto max-w-[120px] rounded bg-white object-contain p-0.5`} />
    )
  }
  const initials = tenantInitials(brand.name)
  if (!initials) return null
  const color = safeBrandColor(brand.color)
  return (
    <span
      aria-hidden="true"
      data-tenant-initials=""
      className={`inline-flex shrink-0 items-center justify-center rounded-md px-1.5 font-semibold tracking-wide ring-1 ring-white/60 ${box}`}
      style={{ backgroundColor: color, color: readableTextOn(color) }}
    >
      {initials}
    </span>
  )
}

export function HomeCover({ photoUrl, title, subtitle, brand, className = "", children, compact, note }: HomeCoverProps) {
  const [broken, setBroken] = useState(false)
  const src = listingPhotoUrl(photoUrl)

  if (src && !broken) {
    return (
      <div className={`relative overflow-hidden bg-muted ${className}`} data-home-cover="photo">
        {/* eslint-disable-next-line @next/next/no-img-element -- listing photos come from many hosts (MLS, uploads) */}
        <img src={src} alt={title} className="h-full w-full object-cover" onError={() => setBroken(true)} />
        {children}
      </div>
    )
  }

  const color = safeBrandColor(brand?.color)
  const ink = readableTextOn(color)
  if (compact) {
    return (
      <div className="flex min-h-14 items-center gap-3 border-b border-t-4 px-4 py-2" style={{ borderTopColor: color }} data-home-cover="titled" data-home-cover-compact="">
        {brand ? <TenantMarkBadge brand={brand} /> : null}
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold leading-tight break-words" data-home-cover-title="">{title}</p>
          {compact.note ? <p className="text-xs text-muted-foreground">{compact.note}</p> : null}
        </div>
        {compact.aside}
      </div>
    )
  }
  // THE TITLED COVER IS LAID OUT IN FLOW (wave 159 round QZ, lane TE). The note and the caption were both absolutely placed —
  // the note pinned to the top, the caption to the bottom — so on a narrow card (a listing's "Similar Listings Nearby" at 1440)
  // the caption grew upward into "PHOTOS COMING SOON" and the pill sat on the brand's mark and name. Now the note leads, the
  // caption follows at the bottom (mt-auto), a gap stands between them, and the cover grows to its content (min-h-fit; clipped
  // with overflow-clip, which — unlike overflow-hidden — keeps an aspect-ratio box's content minimum) instead of overlapping.
  // The brand's name WRAPS instead of truncating ("LARKHAVEN REALTY GR…" at 360), and the caption keeps the bottom-right corner
  // clear (pr-24) only when a card actually draws overlays over the cover; a public card has none, so its address and brand had
  // a quarter of the card's width taken away for nothing ("157 Tidewater / Drive").
  return (
    <div
      className={`relative flex min-h-fit flex-col gap-3 overflow-clip p-4 ${className}`}
      style={{ backgroundColor: color, backgroundImage: "linear-gradient(135deg, rgba(255,255,255,0.14) 0%, rgba(255,255,255,0) 55%, rgba(0,0,0,0.18) 100%)", color: ink }}
      data-home-cover="titled"
      role="img"
      aria-label={[title, brand?.name, typeof note === "string" ? note : null].filter(Boolean).join(" — ")}
    >
      {note ? (
        <p className="self-start rounded-full px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide ring-1 ring-current/40" data-home-cover-note="">
          {note}
        </p>
      ) : null}
      <div className={`mt-auto min-w-0 space-y-1 ${children ? "pr-24" : ""}`} data-home-cover-caption="">
        {brand ? (
          <div className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-wide opacity-90">
            <TenantMarkBadge brand={brand} />
            <span className="min-w-0 break-words leading-snug" data-home-cover-brand="">{brand.name}</span>
          </div>
        ) : null}
        <p className="text-lg font-semibold leading-tight break-words" data-home-cover-title="">{title}</p>
        {subtitle ? <p className="text-sm opacity-90">{subtitle}</p> : null}
      </div>
      {children}
    </div>
  )
}

/**
 * THE BROKERAGE'S NAME AT THE HEAD OF A PUBLIC PAGE (wave 159 round QZ, lane WJ): its mark and name, linking to its own website
 * when the page passes one. One markup for the agent page (app/p/[agentSlug]) and the listing page (app/listings/[listingId]),
 * whose header was the bare name. `siteAttr` is the data attribute the link carries on that page.
 */
export function BrokerageBrand({ name, mark, href, siteAttr }: { name: string; mark: TenantMark | null; href: string | null; siteAttr: string }) {
  const inner = (
    <>
      {mark ? <TenantMarkBadge brand={mark} /> : null}
      <span className="truncate">{name}</span>
    </>
  )
  return href ? (
    <Link href={href} className="flex min-h-11 min-w-0 items-center gap-2.5 rounded-sm text-sm font-semibold text-gray-900 hover:underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-900" {...{ [siteAttr]: "" }}>
      {inner}
    </Link>
  ) : (
    <span className="flex min-w-0 items-center gap-2.5 text-sm font-semibold text-gray-900">{inner}</span>
  )
}

/** THE EQUAL HOUSING LINE AT THE FOOT OF A PUBLIC PAGE (wave 159 round QZ, lane AD): the agent page's own footer, now shared with
 *  the lead form (app/forms/[slug]), which ended flush under its card with no brokerage or Equal Housing line. */
export function EqualHousingFooter({ brokerageName }: { brokerageName: string | null | undefined }) {
  return (
    <footer className="border-t bg-white">
      <div className="max-w-5xl mx-auto px-6 py-4 text-xs text-gray-600 text-center">
        Equal Housing Opportunity. Real estate services provided by {brokerageName ?? "the listed brokerage"}.
      </div>
    </footer>
  )
}

export default HomeCover
