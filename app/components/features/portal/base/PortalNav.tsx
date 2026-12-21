"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { usePathname } from "next/navigation"
import Link from "next/link"
import { cn } from "@/lib/utils"
import {
  BarChart3, BookOpen, Briefcase, Building2, Calendar, ChevronLeft, ChevronRight, Clock, DollarSign, Eye, FileText, GraduationCap,
  HelpCircle, Home, MessageCircle, MessageSquare, Plug, Route, Search, Share2, TrendingUp, Users,
  type LucideIcon,
} from "lucide-react"

/**
 * WAVE 159 round Z (lane ZP, measured on the running app): the portal nav had NO ICONS. buildPortalNav
 * (lib/kernel/portal.ts) names each icon as a string ("home", "route", "file-text"…), the layout passed
 * the items through `as any`, and this component rendered the string as a component — so React made a
 * DOM element literally called <home> or <file-text>. The browser logged "The tag <home> is
 * unrecognized" for every single-word name; the hyphenated names are valid custom-element names, so
 * they failed silently. Every buyer, seller and homeowner saw a text-only tab bar.
 *
 * The names stay strings (the nav is built server-side and crosses into this client component, where
 * a component reference cannot travel), and this map is the one place they become icons. An unknown
 * name renders no icon rather than an invalid element. test:preview-harness (P8) holds every icon
 * name lib/kernel/portal.ts uses to a key of this map.
 */
const PORTAL_NAV_ICONS: Readonly<Record<string, LucideIcon>> = {
  "bar-chart": BarChart3,
  "book-open": BookOpen,
  briefcase: Briefcase,
  building: Building2,
  calendar: Calendar,
  clock: Clock,
  "dollar-sign": DollarSign,
  eye: Eye,
  "file-text": FileText,
  "graduation-cap": GraduationCap,
  "help-circle": HelpCircle,
  home: Home,
  "message-circle": MessageCircle,
  "message-square": MessageSquare,
  plug: Plug,
  route: Route,
  search: Search,
  "share-2": Share2,
  "trending-up": TrendingUp,
  users: Users,
}

interface NavItem {
  label: string
  href: string
  /** An icon NAME from lib/kernel/portal.ts — resolved through PORTAL_NAV_ICONS, never rendered as a tag. */
  icon?: string
}

interface PortalNavProps {
  items: NavItem[]
}

/**
 * WAVE 159 round QZ (lane FE, measured on the running app): on the Properties page BOTH "Home" and "Properties" were
 * underlined — `pathname.startsWith(item.href + "/")` made the portal ROOT (`/portal/<id>`) match every page under it, and at
 * 360/390 only "Home" was visible, so the buyer was told they were Home. PURE: the ONE active item is the LONGEST href that
 * is the path itself or a parent of it, so the root is active only on the root, and a nested destination still lights its
 * own tab. null when nothing matches.
 */
export function activePortalNavHref(items: ReadonlyArray<Pick<NavItem, "href">>, pathname: string | null | undefined): string | null {
  const path = (pathname ?? "").replace(/\/+$/, "") || "/"
  let best: string | null = null
  for (const { href } of items) {
    const h = href.replace(/\/+$/, "") || "/"
    if ((path === h || path.startsWith(h + "/")) && (best === null || h.length > best.replace(/\/+$/, "").length)) best = href
  }
  return best
}

export default function PortalNav({ items }: PortalNavProps) {
  const pathname = usePathname()
  const activeHref = activePortalNavHref(items, pathname)
  const scroller = useRef<HTMLDivElement>(null)
  // The scroll cue (phones only — at md and up the tabs WRAP, so none is ever cut). Until measured, assume more tabs sit to
  // the right: the cue is a hint, and a nav that hides its last tabs with no hint is the defect being fixed.
  const [edges, setEdges] = useState({ left: false, right: items.length > 3 })
  const measure = useCallback(() => {
    const el = scroller.current
    if (!el) return
    setEdges({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 })
  }, [])
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    // Bring the active tab into view (scrolling the strip only, never the page) — at 360 "Properties" was off-screen.
    // Lane FQ3 (round QZ pass 2, measured on the running app): the strip still sat at 0 at 360 and 390. Assigning scrollLeft
    // under `scroll-smooth` STARTS an animation (a capture, or a font swap that reflows the tabs, catches it at 0), and
    // offsetLeft was measured against the padded container, not the strip. The tab is now centred from the rendered boxes,
    // INSTANTLY, and again on the next frame and once the web fonts settle.
    const center = () => {
      const active = el.querySelector<HTMLElement>('[aria-current="page"]')
      if (active && el.scrollWidth > el.clientWidth) {
        const strip = el.getBoundingClientRect(), tab = active.getBoundingClientRect()
        el.scrollTo({ left: Math.max(0, el.scrollLeft + (tab.left - strip.left) - (strip.width - tab.width) / 2), behavior: "instant" })
      }
      measure()
    }
    center()
    const frame = requestAnimationFrame(center)
    let live = true
    document.fonts?.ready.then(() => { if (live) center() }).catch(() => {})
    el.addEventListener("scroll", measure, { passive: true })
    window.addEventListener("resize", measure)
    return () => { live = false; cancelAnimationFrame(frame); el.removeEventListener("scroll", measure); window.removeEventListener("resize", measure) }
  }, [measure, activeHref])
  const nudge = (dir: 1 | -1) => scroller.current?.scrollBy({ left: dir * Math.round((scroller.current?.clientWidth ?? 240) * 0.7), behavior: "smooth" })

  // Lane 90D (test:rendered-empty-states): an empty nav rendered a bare border
  // line. buildPortalNav never returns [] for a resolved view, so this only
  // guards the shell against a module set that resolves to nothing.
  if (items.length === 0) return null

  return (
    <nav aria-label="Portal" className="border-b bg-background">
      <div className="container relative mx-auto px-4">
        {/* Below md the strip scrolls sideways with a visible cue at each cut edge; from md up it WRAPS (at 1440 the last
            tab was cut to "A…" with no affordance). */}
        <div ref={scroller} className="flex items-center overflow-x-auto scroll-smooth md:flex-wrap md:overflow-visible [scrollbar-width:thin]" data-portal-nav-strip="">
          {items.map((item) => {
            const Icon = item.icon ? PORTAL_NAV_ICONS[item.icon] : undefined
            const isActive = item.href === activeHref

            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "flex items-center gap-2 px-4 py-3 text-sm font-medium border-b-2 whitespace-nowrap transition-colors",
                  isActive
                    ? "border-primary text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground hover:border-border",
                )}
              >
                {Icon ? <Icon className="h-4 w-4" aria-hidden="true" /> : null}
                {item.label}
              </Link>
            )
          })}
        </div>
        {edges.left && (
          <button type="button" onClick={() => nudge(-1)} aria-label="Show earlier tabs" data-portal-nav-cue="left"
            className="absolute inset-y-0 left-0 flex w-10 items-center justify-start bg-gradient-to-r from-background via-background/90 to-transparent pl-1 text-muted-foreground md:hidden">
            <ChevronLeft className="h-5 w-5" aria-hidden="true" />
          </button>
        )}
        {edges.right && (
          <button type="button" onClick={() => nudge(1)} aria-label="Show more tabs" data-portal-nav-cue="right"
            className="absolute inset-y-0 right-0 flex w-12 items-center justify-end bg-gradient-to-l from-background via-background/90 to-transparent pr-1 text-muted-foreground md:hidden">
            <ChevronRight className="h-5 w-5" aria-hidden="true" />
          </button>
        )}
      </div>
    </nav>
  )
}
