"use client"

import { useState } from "react"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import Link from "next/link"
import { 
  Clock, 
  AlertTriangle, 
  
  Mail, 
  MessageSquare,
  ArrowRight,
  Zap
} from "lucide-react"

interface PressureItem {
  id: string
  contactName: string
  channel: "email" | "sms" | "voicemail"
  subject?: string
  preview: string
  waitingHours: number
  /** null: not analyzed — no urgency badge is drawn for a message the model never read. */
  urgency: "critical" | "high" | "medium" | "low" | null
  sentiment?: string | null
  contactId: string
  conversationId: string
}

/** What an empty panel says: the cause in words and the one next step (wave 159 QZ, lane R5 — "All caught up!" was said
 *  identically to an agent with a busy inbox and to a tenant with no mailbox connected at all). */
export interface PanelEmptyState {
  line: string
  action?: { label: string; href: string }
}

/** THE ONE wait-time wording on this screen — the Response Pressure rows and the "Awaiting your reply" tile both print it. */
export function formatWaitTime(hours: number): string {
  if (hours < 1) return "< 1h"
  if (hours < 24) return `${Math.round(hours)}h`
  return `${Math.round(hours / 24)}d`
}

/** How many rows a Communications OS panel shows before "Show all" (wave 159 round QZ, lane SF): the panels were fixed-height
 *  inner scrollers that cut the last visible row in half; they now show the top rows and grow on request. */
export const PANEL_TOP_ROWS = 3

/** The "Show all N" / "Show fewer" control under a panel's top rows. Renders nothing when every row already shows. */
export function PanelShowAll({ total, expanded, onToggle, noun }: { total: number; expanded: boolean; onToggle: () => void; noun: string }) {
  if (total <= PANEL_TOP_ROWS) return null
  return (
    <Button type="button" variant="ghost" size="sm" className="mt-2 w-full" aria-expanded={expanded} onClick={onToggle}>
      {expanded ? "Show fewer" : `Show all ${total} ${noun}`}
    </Button>
  )
}

interface ResponsePressurePanelProps {
  items: PressureItem[]
  onReply: (item: PressureItem) => void
  onGenerateResponse: (item: PressureItem) => void
  onMarkRead: (item: PressureItem) => void
  empty?: PanelEmptyState
}

export function ResponsePressurePanel({
  items,
  onReply,
  onGenerateResponse,
  onMarkRead,
  empty,
}: ResponsePressurePanelProps) {
  const getUrgencyColor = (urgency: string) => {
    switch (urgency) {
      case "critical": return "destructive"
      case "high": return "default"
      case "medium": return "secondary"
      default: return "outline"
    }
  }

  const getChannelIcon = (channel: string) => {
    switch (channel) {
      case "email": return <Mail className="h-4 w-4" />
      case "sms": return <MessageSquare className="h-4 w-4" />
      default: return <Mail className="h-4 w-4" />
    }
  }

  const [expanded, setExpanded] = useState(false)
  const urgencyRank = (u: PressureItem["urgency"]) => (u === "critical" ? 0 : u === "high" ? 1 : u === "medium" ? 2 : u === "low" ? 3 : 4)
  const sortedItems = [...items].sort((a, b) => urgencyRank(a.urgency) - urgencyRank(b.urgency) || b.waitingHours - a.waitingHours)
  const shownItems = expanded ? sortedItems : sortedItems.slice(0, PANEL_TOP_ROWS)

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Clock className="h-5 w-5" />
              Response Pressure
            </CardTitle>
            <CardDescription>Messages awaiting your response</CardDescription>
          </div>
          {items.filter(i => i.urgency === "critical").length > 0 && (
            <Badge variant="destructive" className="gap-1">
              <AlertTriangle className="h-3 w-3" />
              {items.filter(i => i.urgency === "critical").length} critical
            </Badge>
          )}
        </div>
      </CardHeader>
      <CardContent>
        {sortedItems.length === 0 ? (
          <div className="text-center py-4 text-sm text-muted-foreground space-y-3" data-panel-empty="response-pressure">
            <p>{empty?.line ?? "No message is waiting on your reply."}</p>
            {empty?.action && (
              <Button asChild size="sm" variant="outline" className="min-h-11">
                <Link href={empty.action.href}>{empty.action.label}</Link>
              </Button>
            )}
          </div>
        ) : (
        <div>
          <div className="space-y-3">
            {(
              shownItems.map((item) => (
                <div
                  key={item.id}
                  className={`p-3 rounded-lg border ${
                    item.urgency === "critical" ? "border-destructive bg-destructive/5" :
                    item.urgency === "high" ? "border-amber-500/50 bg-amber-50/50 dark:bg-amber-950/20" :
                    "bg-muted/30"
                  }`}
                >
                  {/* Wave 159 round QZ (lane SF): the message, then Reply and AI Draft on their own row UNDER it. Side by side
                      inside a fixed-height inner scroller, the buttons were clipped to "Repl" / "AI" at 1440 and "R" at 390. */}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 mb-1">
                      {getChannelIcon(item.channel)}
                      <span className="font-medium truncate min-w-0">{item.contactName}</span>
                      {item.urgency && (
                        <Badge variant={getUrgencyColor(item.urgency)} className="text-xs capitalize">
                          {item.urgency}
                        </Badge>
                      )}
                    </div>
                    {item.subject && (
                      <p className="text-sm font-medium truncate">{item.subject}</p>
                    )}
                    {item.preview && <p className="text-sm text-muted-foreground line-clamp-2">{item.preview}</p>}
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-2 text-xs text-muted-foreground">
                      <Clock className="h-3 w-3" aria-hidden />
                      Waiting {formatWaitTime(item.waitingHours)}
                      <span aria-hidden>·</span>
                      {item.sentiment ? <span>Tone: {item.sentiment.replace(/_/g, " ")}</span> : <span>Tone not analyzed</span>}
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {/* secondary, not the dark primary (wave 159 round QZ, lane TF): "New Message" is the page's one primary action,
                        and a dark Reply on every row competed with it. */}
                    <Button size="sm" variant="secondary" onClick={() => onReply(item)} aria-label={`Reply to ${item.contactName}`}>
                      Reply
                      <ArrowRight className="h-3 w-3 ml-1" aria-hidden />
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => onGenerateResponse(item)}
                      className="gap-1"
                      aria-label={`AI draft a reply to ${item.contactName}`}
                    >
                      <Zap className="h-3 w-3" aria-hidden />
                      AI Draft
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>
          <PanelShowAll total={sortedItems.length} expanded={expanded} onToggle={() => setExpanded((v) => !v)} noun="waiting" />
        </div>
        )}
      </CardContent>
    </Card>
  )
}
