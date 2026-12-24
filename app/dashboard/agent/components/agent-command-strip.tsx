"use client"

import Link from "next/link"
import { Button } from "@/components/ui/button"
import { RefreshCw, Loader2 } from "lucide-react"

interface AgentCommandStripProps {
  briefing: {
    market_pulse?: string
  } | null
  onRefreshBriefing: () => void
  refreshing: boolean
  /** The agent's book (the same figures Next Best Actions reads), once known. With no contacts and no deals the strip does not
   *  say the briefing "has your contacts and deals" (wave 159 round QZ, lane SA — the review, empty agent home). */
  bookSize?: { contacts: number; activeDeals: number }
}

/**
 * The full-briefing strip: the market pulse line, a link to the whole briefing, and refresh.
 *
 * WAVE 159 (lane FB): it no longer REPEATS Today's focus. It used to print a second greeting under the page's own
 * "Welcome back, …" heading, the briefing's top action again as a headline, the same counts Today's focus already shows
 * ("1 contacts showing strong intent", "All active deals are healthy" — even with no deals at all — and "1 overdue actions"),
 * and the same priorities again as chips. Today's focus (TodaysFocusCard, from the same briefing) is where those live now.
 */
export function AgentCommandStrip({ briefing, onRefreshBriefing, refreshing, bookSize }: AgentCommandStripProps) {
  const emptyBook = !!bookSize && bookSize.contacts === 0 && bookSize.activeDeals === 0
  if (!briefing) {
    return (
      <div className="flex flex-col gap-3 rounded-2xl bg-muted/60 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <p className="text-sm text-muted-foreground">Your full AI briefing is written when you ask for it.</p>
        <Button onClick={onRefreshBriefing} disabled={refreshing} className="w-full sm:w-auto">
          {refreshing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
          Generate today&apos;s briefing
        </Button>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-gradient-to-r from-blue-700 to-indigo-800 px-4 py-3 text-white sm:flex-row sm:items-center sm:justify-between sm:px-6">
      <p className="min-w-0 text-sm text-blue-100">
        {briefing.market_pulse
          ? <><span className="font-semibold text-white">Market pulse: </span>{briefing.market_pulse.slice(0, 140)}{briefing.market_pulse.length > 140 ? "…" : ""}</>
          : emptyBook
            ? "Your briefing fills in once you add your first contact."
            : "Today's briefing has your contacts and deals in one place."}
      </p>
      <div className="flex shrink-0 items-center gap-2">
        <Link href="/dashboard/briefing" className="text-sm text-white underline hover:text-blue-200">
          View full briefing →
        </Link>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Refresh briefing"
          onClick={onRefreshBriefing}
          disabled={refreshing}
          className="text-white hover:bg-white/10"
        >
          {refreshing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
        </Button>
      </div>
    </div>
  )
}
