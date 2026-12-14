"use client"

import { usePathname } from "next/navigation"
import Link from "next/link"
import { cn } from "@/lib/utils"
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

export default function PortalNav({ items }: PortalNavProps) {
  const pathname = usePathname()

  // Lane 90D (test:rendered-empty-states): an empty nav rendered a bare border
  // line. buildPortalNav never returns [] for a resolved view, so this only
  // guards the shell against a module set that resolves to nothing.
  if (items.length === 0) return null

  return (
    <nav className="border-b bg-background">
      <div className="container mx-auto px-4">
        <div className="flex items-center overflow-x-auto">
          {items.map((item) => {
            const Icon = item.icon ? PORTAL_NAV_ICONS[item.icon] : undefined
            const isActive = pathname === item.href || pathname.startsWith(item.href + "/")

            return (
              <Link
                key={item.href}
                href={item.href}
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
      </div>
    </nav>
  )
}
