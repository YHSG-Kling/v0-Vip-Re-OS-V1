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
  /** Drawn as Today's focus' last line (wave 159 round QZ pass 9, lane XA — the review: "View full briefing" and a SECOND refresh
   *  icon floated between two cards). The line and the link only: Today's focus' own refresh button refreshes the briefing too
   *  (app/dashboard/agent/page.tsx handleRefreshFocus), so this one is not drawn. */
  inFocusCard?: boolean
}

/**
 * The full-briefing strip: the market pulse line, a link to the whole briefing, and refresh.
 *
 * WAVE 159 (lane FB): it no longer REPEATS Today's focus. It used to print a second greeting under the page's own
 * "Welcome back, …" heading, the briefing's top action again as a headline, the same counts Today's focus already shows
 * ("1 contacts showing strong intent", "All active deals are healthy" — even with no deals at all — and "1 overdue actions"),
 * and the same priorities again as chips. Today's focus (TodaysFocusCard, from the same briefing) is where those live now.
 */
export function AgentCommandStrip({ briefing, onRefreshBriefing, refreshing, bookSize, inFocusCard = false }: AgentCommandStripProps) {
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

  // A QUIET TEXT ROW, not a banner (wave 159 round QZ pass 8, lane VF — the review: a loud blue gradient bar reading "Today's
  // briefing has your contacts and deals in one place" said nothing). TOMBSTONE: that sentence is gone; the link it framed
  // survives right here as the "View full briefing →" text link (and the briefing's content is Today's focus,
  // app/components/shell/todays-focus-card.tsx). A sentence is shown only when it says something: the market pulse, or —
  // with no contacts and no deals — why the briefing is thin (lane SA).
  const line = briefing.market_pulse
    ? <><span className="font-medium text-foreground">Market pulse: </span>{briefing.market_pulse.slice(0, 140)}{briefing.market_pulse.length > 140 ? "…" : ""}</>
    : emptyBook
      ? "Your briefing fills in once you add your first contact."
      : null
  return (
    <div className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm ${inFocusCard ? "" : "px-1"}`.trim()} data-briefing-link="" data-in-focus-card={inFocusCard ? "" : undefined}>
      {line && <p className="min-w-0 text-muted-foreground">{line}</p>}
      <div className={`${line ? "ml-auto " : ""}flex shrink-0 items-center gap-1`}>
        <Link href="/dashboard/briefing" className="inline-flex min-h-touch items-center font-medium text-primary underline underline-offset-2 hover:no-underline">
          View full briefing →
        </Link>
        {!inFocusCard && <Button
          variant="ghost"
          size="icon"
          aria-label="Refresh briefing"
          onClick={onRefreshBriefing}
          disabled={refreshing}
          className="text-muted-foreground"
        >
          {refreshing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
        </Button>}
      </div>
    </div>
  )
}
