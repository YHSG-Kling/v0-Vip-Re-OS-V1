"use client"

import { usePathname } from "next/navigation"
import Link from "next/link"
import { cn } from "@/lib/utils"
import { TabStripMore, useTabStripFit } from "@/app/components/ui/tabs"
import {
  BarChart3, BookOpen, Briefcase, Building2, Calendar, Clock, DollarSign, Eye, FileText, GraduationCap,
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
  // Round QZ pass 6 (lane TB): ONE row at every width — the tabs that fit are shown whole, the active one always, the rest in
  // "More" (app/components/ui/tabs.tsx useTabStripFit). At 360/390 the sideways strip cut "Documents" and "Smart Search" under
  // its chevrons, and from md the fifteen tabs wrapped into two or three rows (reviewer S2).
  const fit = useTabStripFit({ active: '[aria-current="page"]', activeKey: `${activeHref}|${items.length}` })

  // Lane 90D (test:rendered-empty-states): an empty nav rendered a bare border
  // line. buildPortalNav never returns [] for a resolved view, so this only
  // guards the shell against a module set that resolves to nothing.
  if (items.length === 0) return null

  return (
    <nav aria-label="Portal" className="border-b bg-background">
      <div ref={fit.ref} className="container mx-auto flex items-stretch px-4">
        {/* ONE row. Until it is measured (the server render, the first paint) it scrolls sideways; then every tab that fits is
            shown whole and the rest sit under "More" — never a cut label, never a second row (what is shown fits, so nothing
            is left to scroll). */}
        <div className="flex min-w-0 flex-1 items-center overflow-x-auto [scrollbar-width:thin]" data-portal-nav-strip="">
          {items.map((item) => {
            const Icon = item.icon ? PORTAL_NAV_ICONS[item.icon] : undefined
            const isActive = item.href === activeHref

            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                data-strip-item=""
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
        <TabStripMore
          className="border-b-2 border-transparent px-4 py-3"
          items={fit.hidden.map(({ index }) => {
            const item = items[index]
            const Icon = item?.icon ? PORTAL_NAV_ICONS[item.icon] : undefined
            return { key: item?.href ?? String(index), href: item?.href, label: item?.label ?? "", icon: Icon ? <Icon className="h-4 w-4" aria-hidden="true" /> : null }
          })}
        />
      </div>
    </nav>
  )
}
