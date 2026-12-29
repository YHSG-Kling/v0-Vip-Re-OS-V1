"use client"

import Link from "next/link"
import { Card, CardContent } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { FileText, DollarSign, Users, Zap, Calendar, TrendingUp } from "lucide-react"
import { compactDollarsMoney, usdOrDash } from "@/lib/format/money"

interface AgentOperatingRadarProps {
  stats: {
    activeTransactions: number
    /** Null = no figure (no commission estimated on a deal in escrow) — the tile shows "—" and pendingGCINote, never $0. */
    pendingGCI: number | null
    pendingGCINote?: string | null
    /** Null = no figure (this year's closed deals have no commission recorded) — "—" and ytdGCINote, never $0. */
    ytdGCI: number | null
    ytdGCINote?: string | null
    contactCount: number
    /** CONTACTS created for this agent today (a converted lead counts once, as its contact). Agents see no lead KPI. */
    newContactsToday: number
    pendingTasks: number
    upcomingShowings: number
    activeListings?: number
  }
  loading: boolean
}

/**
 * WAVE 159 (lane FB): a money tile. Null is "no figure" — "—", and the tile's hint becomes the reason. Under $100K the exact
 * dollars (the same figure Coaching prints, e.g. "$22,572"); above it, thousands.
 */
function moneyTile(value: number | null | undefined): string {
  if (typeof value === "number" && Number.isFinite(value) && value >= 100_000) return compactDollarsMoney(value)
  return usdOrDash(value)
}

export function AgentOperatingRadar({ stats, loading }: AgentOperatingRadarProps) {
  const tiles = [
    {
      icon: FileText,
      color: 'border-l-blue-500',
      iconColor: 'text-blue-600',
      href: '/dashboard/transactions',
      value: stats.activeTransactions,
      label: 'Active Deals',
      hint: 'Across all stages',
    },
    {
      icon: DollarSign,
      color: 'border-l-green-500',
      iconColor: 'text-green-700',
      href: '/dashboard/financials/agent',
      value: moneyTile(stats.pendingGCI),
      label: 'Pending Commission',
      hint: stats.pendingGCI == null ? (stats.pendingGCINote ?? 'No commission estimated yet') : 'Deals in escrow',
    },
    {
      icon: Users,
      color: 'border-l-purple-500',
      iconColor: 'text-purple-600',
      href: '/crm',
      value: stats.contactCount,
      label: 'Active Contacts',
      hint: 'Assigned to you',
    },
    // WAVE 159 QZ09 (lane QM1): this tile read "New Leads Today" and linked to the lead desk, over a number that was already
    // the agent's CONTACTS created today. Leads belong to the brokerage and an agent sees contacts only (CLAUDE.md §5), so
    // the tile says what it counts and opens the agent's own book.
    {
      icon: Zap,
      color: 'border-l-amber-500',
      iconColor: 'text-amber-700',
      href: '/crm',
      value: stats.newContactsToday,
      label: 'New Contacts Today',
      hint: 'Reach out first',
      showBadge: stats.newContactsToday > 0,
    },
    {
      icon: Calendar,
      color: 'border-l-teal-500',
      iconColor: 'text-teal-700',
      href: '/dashboard/listings',
      value: stats.upcomingShowings,
      label: 'Upcoming Showings',
      hint: 'Next 48 hours',
    },
    {
      icon: TrendingUp,
      color: 'border-l-emerald-500',
      iconColor: 'text-emerald-700',
      href: '/dashboard/financials/agent',
      value: moneyTile(stats.ytdGCI),
      label: 'YTD Gross',
      hint: stats.ytdGCI == null ? (stats.ytdGCINote ?? 'No commission recorded yet') : 'Recorded on deals closed this year',
    },
  ]

  if (loading) {
    return (
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        {[...Array(6)].map((_, i) => (
          <Card key={i} className="animate-pulse gap-0 py-0">
            <CardContent className="p-4">
              <div className="h-16 bg-muted rounded" />
            </CardContent>
          </Card>
        ))}
      </div>
    )
  }

  return (
    <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
      {tiles.map((tile, idx) => (
        <Link key={idx} href={tile.href}>
          {/* Padded ONCE — the content's p-4. The card's own py-6 + gap-6 sat on top of it: 40 px of blank above the icon and
              below the hint in every tile (wave 159 round QZ pass 8, lane VF — the review's "large blank bands"). */}
          <Card className={`gap-0 py-0 border-l-4 ${tile.color} hover:shadow-md transition-shadow cursor-pointer h-full`}>
            <CardContent className="p-4">
              <div className="flex items-start justify-between">
                <tile.icon className={`h-5 w-5 ${tile.iconColor}`} />
                {tile.showBadge && (
                  <Badge variant="destructive" className="text-[10px] px-1.5 py-0">
                    New
                  </Badge>
                )}
              </div>
              <p className="text-2xl font-bold mt-2">{tile.value}</p>
              <p className="text-sm font-medium text-foreground">{tile.label}</p>
              <p className="text-xs text-muted-foreground">{tile.hint}</p>
            </CardContent>
          </Card>
        </Link>
      ))}
    </div>
  )
}
