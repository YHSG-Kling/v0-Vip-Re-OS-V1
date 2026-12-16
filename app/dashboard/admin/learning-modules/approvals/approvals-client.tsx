"use client"

import { useState, useTransition } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Textarea } from "@/components/ui/textarea"
import { CheckCircle2, X, Loader2, Sparkles } from "lucide-react"
import {
  approveLearningModuleAction,
  rejectLearningModuleAction,
  type PendingModuleRow,
  type RecentDecisionRow,
} from "@/app/actions/learning-modules-approvals"
import { CHANNEL_LABEL, WORDS_ONLY, plainLabel } from "@/app/components/layout/plain-label"
import { LessonBody } from "@/app/academy/module/[id]/module-reader-client"
import { SurfaceState } from "@/app/components/shared/role-gate-notice"

interface Props {
  initialRows: PendingModuleRow[]
  recentDecisions?: RecentDecisionRow[]
}

export function ApprovalsClient({ initialRows, recentDecisions = [] }: Props) {
  const [rows, setRows] = useState<PendingModuleRow[]>(initialRows)
  const [rejectingId, setRejectingId] = useState<string | null>(null)
  const [reason, setReason] = useState("")
  const [feedback, setFeedback] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  function handleApprove(id: string): void {
    startTransition(async () => {
      setFeedback(null)
      const result = await approveLearningModuleAction(id)
      if (!result.ok) {
        setFeedback(`Not approved: ${result.error}`)
        return
      }
      setRows(r => r.filter(x => x.id !== id))
      setFeedback("Approved and published.")
    })
  }

  function handleReject(id: string): void {
    if (!reason || reason.trim().length < 5) {
      setFeedback("Say why in a few words (at least five characters), so the author knows what to change.")
      return
    }
    startTransition(async () => {
      setFeedback(null)
      const result = await rejectLearningModuleAction(id, reason)
      if (!result.ok) {
        setFeedback(`Not declined: ${result.error}`)
        return
      }
      setRows(r => r.filter(x => x.id !== id))
      setRejectingId(null)
      setReason("")
      setFeedback("Declined, with your reason recorded.")
    })
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <span className="text-sm text-muted-foreground">
          {rows.length} waiting for review
        </span>
        {feedback && (
          <div role="status" className="text-sm rounded-md border bg-muted/40 px-3 py-1.5 ml-auto">{feedback}</div>
        )}
      </div>

      {/* The empty queue through the ONE empty-state component (wave 159 QZ, lane FP2 — rendered-empty-states census). */}
      {rows.length === 0 && (
        <SurfaceState
          kind="empty"
          title="Nothing is waiting for review right now."
          detail="A lesson a manager or the AI drafts appears here for approval before agents see it."
          next={{ label: "Open learning modules", href: "/dashboard/admin/learning-modules" }}
        />
      )}

      <div className="grid grid-cols-1 gap-3">
        {rows.map(r => (
          <Card key={r.id}>
            <CardHeader>
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <CardTitle className="text-base flex items-center gap-2">
                  {r.is_ai_generated && <Sparkles aria-hidden="true" className="h-4 w-4 text-vip-marine" />}
                  {r.title}
                </CardTitle>
                {(r.is_ai_generated || r.channels.length > 0 || !!r.milestone_key) && (
                  <div className="flex flex-wrap gap-1.5">
                    {r.is_ai_generated && <Badge variant="secondary" className="text-xs">Written by AI</Badge>}
                    {r.channels.map(c => <Badge key={c} variant="outline" className="text-xs">{plainLabel(CHANNEL_LABEL, c)}</Badge>)}
                    {r.milestone_key && <Badge variant="secondary" className="text-xs">{plainLabel(WORDS_ONLY, r.milestone_key)}</Badge>}
                  </div>
                )}
              </div>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              {r.summary && <p className="text-sm text-muted-foreground">{r.summary}</p>}

              <div className="flex flex-wrap gap-1">
                {r.audience_roles.map(a => <Badge key={a} variant="outline" className="text-xs">For: {plainLabel(WORDS_ONLY, a)}</Badge>)}
                {r.audience_personas.map(p => <Badge key={p} variant="outline" className="text-xs">Client type: {plainLabel(WORDS_ONLY, p)}</Badge>)}
                {r.stage_tags.map(s => <Badge key={s} variant="outline" className="text-xs">Stage: {plainLabel(WORDS_ONLY, s)}</Badge>)}
              </div>

              <details className="rounded-md border bg-muted/30 p-2">
                <summary className="cursor-pointer text-sm font-medium">Read the full draft</summary>
                {/* The draft reads exactly as the learner will see it (the Academy reader's own renderer), not as raw marks. */}
                <div className="mt-2 max-h-96 overflow-y-auto">
                  {r.body ? <LessonBody body={r.body} title={r.title} summary={r.summary} /> : <p className="text-sm text-muted-foreground">This draft has no text yet.</p>}
                </div>
              </details>

              {rejectingId === r.id ? (
                <div className="flex flex-col gap-2">
                  <Textarea
                    rows={3}
                    value={reason}
                    onChange={(e: any) => setReason(e.target.value)}
                    aria-label="Why is this draft declined?"
                    placeholder="Why is this draft declined? (e.g. the tone is off, a fact is wrong, it differs from how we work)"
                    className="text-sm"
                  />
                  <div className="flex items-center gap-2">
                    <Button size="sm" variant="destructive" onClick={() => handleReject(r.id)} disabled={isPending}>
                      {isPending ? <Loader2 className="h-3 w-3 mr-1 animate-spin" /> : <X className="h-3 w-3 mr-1" />}
                      Confirm decline
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => { setRejectingId(null); setReason("") }}>
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <Button size="sm" onClick={() => handleApprove(r.id)} disabled={isPending}>
                    {isPending ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5 mr-1" />}
                    Approve & publish
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setRejectingId(r.id)} disabled={isPending}>
                    <X className="h-3.5 w-3.5 mr-1" />
                    Decline
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        ))}
      </div>

      {recentDecisions.length > 0 && (
        <div className="flex flex-col gap-2 mt-4">
          <h2 className="text-sm font-medium text-muted-foreground">Recent decisions</h2>
          <div className="rounded-md border divide-y">
            {recentDecisions.map(d => (
              <div key={d.id} className="flex flex-col gap-1 px-3 py-2 text-sm">
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge variant={d.status === "published" ? "secondary" : "destructive"} className="text-xs">
                    {d.status === "published" ? "Approved" : "Declined"}
                  </Badge>
                  <span className="font-medium">{d.title}</span>
                  <span className="text-xs text-muted-foreground ml-auto">
                    {d.decided_by_name ?? "—"} · {new Date(d.approved_at ?? d.rejected_at ?? "").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                  </span>
                </div>
                {d.rejection_reason && (
                  <p className="text-xs text-muted-foreground">Reason: {d.rejection_reason}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
