"use client"

import { useState } from "react"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import Link from "next/link"
import { PANEL_TOP_ROWS, PanelShowAll, type PanelEmptyState } from "./response-pressure-panel"
import { 
  TrendingUp, 
  TrendingDown, 
  Minus,
  AlertTriangle,
  Heart,
  Frown,
  Meh,
  Smile,
  ArrowRight
} from "lucide-react"

interface SentimentItem {
  id: string
  contactName: string
  contactId: string
  /** null: the model did not read this message — the row says "Tone not analyzed" instead of drawing a bar for it. */
  sentiment: "very_positive" | "positive" | "neutral" | "negative" | "very_negative" | "urgent" | null
  urgency: "critical" | "high" | "medium" | "low" | null
  trend: "improving" | "stable" | "declining"
  lastMessage: string
  requiresAction: boolean
}

interface SentimentUrgencyPanelProps {
  items: SentimentItem[]
  onViewConversation: (contactId: string) => void
  onPrioritize: (contactId: string) => void
  /** The cause and the next step when there is nothing to read (see PanelEmptyState in response-pressure-panel). */
  empty?: PanelEmptyState
}

export function SentimentUrgencyPanel({
  items,
  onViewConversation,
  onPrioritize,
  empty,
}: SentimentUrgencyPanelProps) {
  const [expanded, setExpanded] = useState(false)
  const getSentimentIcon = (sentiment: string | null) => {
    switch (sentiment) {
      case "very_positive": return <Heart className="h-4 w-4 text-green-600" />
      case "positive": return <Smile className="h-4 w-4 text-green-600" />
      case "neutral": return <Meh className="h-4 w-4 text-gray-500" />
      case "negative": return <Frown className="h-4 w-4 text-amber-600" />
      case "very_negative":
      case "urgent": return <AlertTriangle className="h-4 w-4 text-destructive" />
      default: return <Meh className="h-4 w-4 text-muted-foreground" />
    }
  }

  const getTrendIcon = (trend: string) => {
    switch (trend) {
      case "improving": return <TrendingUp className="h-3 w-3 text-green-600" />
      case "declining": return <TrendingDown className="h-3 w-3 text-destructive" />
      default: return <Minus className="h-3 w-3 text-muted-foreground" />
    }
  }

  // The tone in words — the row used to draw an unlabelled bar (a "neutral" default drew it half full for a message
  // nobody read). Wave 159 round QZ, lane SF.
  const toneLabel = (sentiment: string | null) => (sentiment ? sentiment.replace(/_/g, " ") : null)

  // Group by urgency. "Nobody checked" never renders as "checked and fine": when NO row was read for tone, the three
  // counts are "—" with "not analyzed", not three zeros.
  const analyzed = items.filter((i) => i.sentiment !== null)
  const criticalItems = analyzed.filter(i => i.urgency === "critical" || i.sentiment === "very_negative" || i.sentiment === "urgent")
  const attentionItems = analyzed.filter(i => i.requiresAction && !criticalItems.includes(i))
  const positiveCount = analyzed.filter(i => i.sentiment === "positive" || i.sentiment === "very_positive").length
  const measured = analyzed.length > 0
  const urgencyRank = (u: SentimentItem["urgency"]) => (u === "critical" ? 0 : u === "high" ? 1 : u === "medium" ? 2 : u === "low" ? 3 : 4)
  // Only the messages read for tone are listed (wave 159 round QZ, lane TF): an unread one carries nothing this panel adds — it is
  // the same message, already listed under Response Pressure — so the panel says how many were not read, once, instead of
  // repeating them each labelled "Tone not analyzed". With none read at all the card is that one line: no "—" tiles, no list.
  const notAnalyzedCount = items.length - analyzed.length
  const sortedItems = [...analyzed].sort((a, b) => urgencyRank(a.urgency) - urgencyRank(b.urgency))
  const shownItems = expanded ? sortedItems : sortedItems.slice(0, PANEL_TOP_ROWS)

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex flex-wrap items-center gap-2">
          <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          Sentiment & Urgency
          {!measured && items.length > 0 && (
            <Badge variant="outline" className="text-xs font-normal text-muted-foreground" data-sentiment-badge="not-analyzed">Not analyzed</Badge>
          )}
        </CardTitle>
        <CardDescription>Client emotional temperature and attention needs</CardDescription>
      </CardHeader>
      <CardContent>
        {measured && (
          <div className="grid grid-cols-3 gap-4 mb-4">
            <div className="text-center p-2 bg-destructive/10 rounded-lg">
              <div className="text-2xl font-bold text-destructive">{criticalItems.length}</div>
              <div className="text-xs text-muted-foreground">Critical</div>
            </div>
            <div className="text-center p-2 bg-amber-500/10 rounded-lg">
              <div className="text-2xl font-bold text-amber-700">{attentionItems.length}</div>
              <div className="text-xs text-muted-foreground">Needs attention</div>
            </div>
            <div className="text-center p-2 bg-green-500/10 rounded-lg">
              <div className="text-2xl font-bold text-green-700">{positiveCount}</div>
              <div className="text-xs text-muted-foreground">Positive</div>
            </div>
          </div>
        )}
        {notAnalyzedCount > 0 && (
          <p className={`${measured ? "mb-3 text-xs" : "text-sm"} text-muted-foreground`} data-sentiment-state="not-analyzed">
            {measured
              ? `Tone not analyzed for ${notAnalyzedCount === 1 ? "1 more message" : `${notAnalyzedCount} more messages`} just now — listed under Response Pressure.`
              : `Tone not analyzed for ${notAnalyzedCount === 1 ? "the message" : `the ${notAnalyzedCount} messages`} awaiting your reply just now, so no count is shown. ${notAnalyzedCount === 1 ? "It is" : "They are"} listed under Response Pressure.`}
          </p>
        )}

        {items.length === 0 ? (
          <div className="text-center py-4 text-sm text-muted-foreground space-y-3" data-panel-empty="sentiment">
            <p>{empty?.line ?? "No message has been read for tone yet."}</p>
            {empty?.action && (
              <Button asChild size="sm" variant="outline" className="min-h-11">
                <Link href={empty.action.href}>{empty.action.label}</Link>
              </Button>
            )}
          </div>
        ) : !measured ? null : (
        <div>
          <div className="space-y-3">
            {(
              shownItems
                .map((item) => (
                  <div
                    key={item.id}
                    className={`p-3 rounded-lg border ${
                      item.urgency === "critical" || item.sentiment === "very_negative" 
                        ? "border-destructive bg-destructive/5" 
                        : "bg-muted/30"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                      <div className="flex min-w-0 items-center gap-2">
                        {getSentimentIcon(item.sentiment)}
                        <span className="font-medium truncate">{item.contactName}</span>
                        {item.sentiment !== null && getTrendIcon(item.trend)}
                      </div>
                      {item.urgency && (
                        <Badge variant={item.urgency === "critical" ? "destructive" : "secondary"} className="capitalize">
                          {item.urgency}
                        </Badge>
                      )}
                    </div>

                    <p className="text-xs mb-1 text-muted-foreground" data-tone={item.sentiment ?? "not-analyzed"}>
                      {toneLabel(item.sentiment) ? <>Tone: <span className="font-medium text-foreground">{toneLabel(item.sentiment)}</span></> : "Tone not analyzed"}
                    </p>

                    {item.lastMessage && (
                      <p className="text-sm text-muted-foreground line-clamp-2 mb-2">
                        {item.lastMessage}
                      </p>
                    )}
                    
                    <div className="flex gap-2">
                      <Button 
                        size="sm" 
                        variant="outline" 
                        onClick={() => onViewConversation(item.contactId)}
                        className="flex-1"
                      >
                        View
                        <ArrowRight className="h-3 w-3 ml-1" />
                      </Button>
                      {item.requiresAction && (
                        <Button 
                          size="sm"
                          onClick={() => onPrioritize(item.contactId)}
                        >
                          Prioritize
                        </Button>
                      )}
                    </div>
                  </div>
                ))
            )}
          </div>
          <PanelShowAll total={sortedItems.length} expanded={expanded} onToggle={() => setExpanded((v) => !v)} noun="contacts" />
        </div>
        )}
      </CardContent>
    </Card>
  )
}
