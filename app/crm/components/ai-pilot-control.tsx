"use client"

/**
 * AIPilotControl — single segmented control for a contact's AI engagement
 * level. Replaces the old split between "AI Follow-up" boolean toggle and
 * "AI Autopilot" dropdown which never shared state.
 *
 * Persists via setContactAIPilot() which writes both
 * `contacts.ai_autopilot_level` and the legacy `ai_isa_enabled` boolean.
 */

import { useState, useTransition } from "react"
import { setContactAIPilot, type AIPilotLevel } from "@/app/actions/contact-intelligence"
import { Button } from "@/components/ui/button"
import { Sparkles, Loader2, Check } from "lucide-react"
import { cn } from "@/lib/utils"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { toast } from "sonner"
import { useCallback, useEffect } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { MessageSquare, RefreshCw } from "lucide-react"
import { getRecentCommunications } from "@/app/actions/communications"

// TOMBSTONE: app/crm/components/recent-messages-card.tsx merged here (its one importer); this file is the survivor.
// The door onto `app/actions/communications.ts:getRecentCommunications`, which had
// no caller. The CRM Communications tab showed conversation THREADS and the activity
// feed, but never the actual message history — the SMS/email bodies exchanged with
// the contact — even though the gated, tenant-scoped reader for it already existed.
//
// This deliberately renders through the server action rather than querying `messages`
// from the browser: the action carries the session gate, the brokerage predicate and
// the limit clamp. Message bodies are the most sensitive read in that file.

interface MessageRow {
  id: string
  type: string | null
  direction: string | null
  subject: string | null
  body: string | null
  status: string | null
  created_at: string | null
}

export function RecentMessagesCard({ contactId }: { contactId: string | null }) {
  const [messages, setMessages] = useState<MessageRow[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!contactId) return
    setLoading(true)
    setError(null)
    try {
      const res = await getRecentCommunications(contactId, 20)
      if (!res.success) {
        // A refused read must read as a refusal. Rendering it as "no messages" would
        // tell an agent nobody had ever been contacted.
        setError(res.error || "Message history could not be loaded")
        setMessages([])
        return
      }
      setMessages((res.communications ?? []) as MessageRow[])
    } catch (err: any) {
      setError(err?.message || "Message history could not be loaded")
      setMessages([])
    } finally {
      setLoading(false)
    }
  }, [contactId])

  useEffect(() => {
    void load()
  }, [load])

  if (!contactId) return null

  return (
    <Card>
      <CardHeader className="pb-2 flex flex-row items-center justify-between">
        <CardTitle className="text-sm flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-gray-500" />
          Message history
        </CardTitle>
        <Button variant="ghost" size="sm" onClick={() => void load()} disabled={loading} aria-label="Reload message history">
          <RefreshCw className={"h-3.5 w-3.5 " + (loading ? "animate-spin" : "")} />
        </Button>
      </CardHeader>
      <CardContent className="space-y-3">
        {error ? (
          <p className="text-sm text-red-600">{error}</p>
        ) : loading && messages.length === 0 ? (
          <p className="text-sm text-muted-foreground">Loading messages…</p>
        ) : messages.length === 0 ? (
          <p className="text-sm text-muted-foreground">No SMS or email on file for this contact yet.</p>
        ) : (
          messages.map((m) => (
            <div key={m.id} className="rounded-lg border p-3 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Badge variant="outline" className="text-[10px] uppercase">
                    {m.type || "message"}
                  </Badge>
                  <Badge
                    variant={m.direction === "inbound" ? "secondary" : "default"}
                    className="text-[10px] capitalize"
                  >
                    {m.direction || "—"}
                  </Badge>
                  {m.status && (
                    <span className="text-[10px] text-muted-foreground capitalize">{m.status}</span>
                  )}
                </div>
                <span className="text-[10px] text-muted-foreground shrink-0">
                  {m.created_at ? new Date(m.created_at).toLocaleString() : ""}
                </span>
              </div>
              {m.subject && <p className="text-xs font-medium">{m.subject}</p>}
              {m.body && <p className="text-xs text-muted-foreground whitespace-pre-wrap">{m.body}</p>}
            </div>
          ))
        )}
      </CardContent>
    </Card>
  )
}


const LEVEL_LABELS: Record<AIPilotLevel, string> = {
  off:          "Off",
  conservative: "Conservative",
  moderate:     "Moderate",
  aggressive:   "Aggressive",
}

const LEVEL_DESCRIPTIONS: Record<AIPilotLevel, string> = {
  off:          "No AI activity for this contact",
  conservative: "Light cadence — you approve every send",
  moderate:     "Standard nurture + AI reply drafts",
  aggressive:   "Full autopilot — AI calls, texts, follow-ups",
}

const LEVEL_COLORS: Record<AIPilotLevel, string> = {
  off:          "bg-muted text-muted-foreground border-border",
  conservative: "bg-blue-50 text-blue-700 border-blue-200",
  moderate:     "bg-emerald-50 text-emerald-700 border-emerald-200",
  aggressive:   "bg-purple-50 text-purple-700 border-purple-200",
}

interface Props {
  contactId: string
  /** Initial level from the DB */
  initialLevel: AIPilotLevel | null | undefined
  /** Optional callback after a successful change */
  onChange?: (level: AIPilotLevel) => void
  /** Compact (icon-only label collapsed) */
  compact?: boolean
}

export function AIPilotControl({ contactId, initialLevel, onChange, compact }: Props) {
  const [level, setLevel] = useState<AIPilotLevel>(initialLevel ?? "off")
  const [isPending, startTransition] = useTransition()

  function handleSelect(next: AIPilotLevel) {
    if (next === level) return
    startTransition(async () => {
      const result = await setContactAIPilot({ contactId, level: next })
      if (result.success) {
        setLevel(next)
        onChange?.(next)
        toast.success(`AI Pilot: ${LEVEL_LABELS[next]}`)
      } else {
        toast.error(result.error ?? "Failed to update AI Pilot")
      }
    })
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          size="sm"
          variant="outline"
          className={cn(
            "gap-1.5 text-xs h-8 border",
            LEVEL_COLORS[level],
            isPending && "opacity-70"
          )}
          disabled={isPending}
        >
          {isPending ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Sparkles className="h-3.5 w-3.5" />
          )}
          {compact ? (
            <span>AI: {LEVEL_LABELS[level]}</span>
          ) : (
            <span>AI Pilot: {LEVEL_LABELS[level]}</span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        {(Object.keys(LEVEL_LABELS) as AIPilotLevel[]).map((l) => (
          <DropdownMenuItem
            key={l}
            onClick={() => handleSelect(l)}
            className="flex items-start gap-2 py-2"
          >
            <div className="w-4 pt-0.5 shrink-0">
              {l === level && <Check className="h-3.5 w-3.5 text-primary" />}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium">{LEVEL_LABELS[l]}</p>
              <p className="text-xs text-muted-foreground">{LEVEL_DESCRIPTIONS[l]}</p>
            </div>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
