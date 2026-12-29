"use client"

import { useState } from "react"
import Link from "next/link"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Progress } from "@/components/ui/progress"
import { PANEL_TOP_ROWS, PanelShowAll, type PanelEmptyState } from "./response-pressure-panel"
import { 
  Users, 
  Play, 
  Pause, 
  
  Clock, 
  Mail,
  MessageSquare,
  SkipForward
} from "lucide-react"

interface SequenceEnrollment {
  id: string
  contactName: string
  contactId: string
  sequenceName: string
  sequenceId: string
  currentStep: number
  totalSteps: number
  status: "active" | "paused" | "completed" | "failed"
  nextStepAt?: string
  nextStepChannel?: "email" | "sms"
}

/**
 * PURE — where an enrollment stands, in the engine's own terms (wave 159 round QZ, lane TF). `current_step` is the last step
 * SENT (lib/campaign-sequences/step-executor.ts: it sends current_step + 1, and marks the enrollment completed when no step
 * follows). An enrollment still stored "active" whose sent count has reached the sequence's step count has nothing left to send
 * — the executor completes it on its next pass — so it reads "Completed": no Pause, no Skip, and it is not counted as active.
 * The card read "Step 3 of 3 · 100%" beside an "active" badge, a Pause button and "3 active".
 */
function sequenceEnrollmentStage(e: { status: string; currentStep: number; totalSteps: number }): "active" | "all_sent" | "paused" | "completed" | "failed" {
  if (e.status === "active" && e.totalSteps > 0 && e.currentStep >= e.totalSteps) return "all_sent"
  return e.status === "paused" || e.status === "completed" || e.status === "failed" ? e.status : "active"
}

const STAGE_BADGE: Record<ReturnType<typeof sequenceEnrollmentStage>, { label: string; variant: "default" | "secondary" | "outline" | "destructive" }> = {
  active: { label: "Active", variant: "default" },
  all_sent: { label: "Completed", variant: "outline" },
  completed: { label: "Completed", variant: "outline" },
  paused: { label: "Paused", variant: "secondary" },
  failed: { label: "Failed", variant: "destructive" },
}

interface SequenceExecutionPanelProps {
  enrollments: SequenceEnrollment[]
  onPause: (enrollmentId: string) => Promise<void>
  onResume: (enrollmentId: string) => Promise<void>
  onSkipStep: (enrollmentId: string) => Promise<void>
  onRemove: (enrollmentId: string) => Promise<void>
  onViewSequence: (sequenceId: string) => void
  /** The cause and the next step when no contact is in a sequence (see PanelEmptyState in response-pressure-panel). */
  empty?: PanelEmptyState
}

export function SequenceExecutionPanel({
  enrollments,
  onPause,
  onResume,
  onSkipStep,
  onRemove,
  onViewSequence,
  empty,
}: SequenceExecutionPanelProps) {
  const activeEnrollments = enrollments.filter(e => sequenceEnrollmentStage(e) === "active")
  const pausedEnrollments = enrollments.filter(e => sequenceEnrollmentStage(e) === "paused")
  const finishedEnrollments = enrollments.filter(e => { const st = sequenceEnrollmentStage(e); return st === "all_sent" || st === "completed" })
  // Top rows + "Show all" instead of a fixed-height inner scroller that cut the last row in half (wave 159 QZ, lane SF).
  const [expanded, setExpanded] = useState(false)
  const shownEnrollments = expanded ? enrollments : enrollments.slice(0, PANEL_TOP_ROWS)

  const formatNextStep = (dateStr?: string) => {
    if (!dateStr) return "N/A"
    const date = new Date(dateStr)
    const now = new Date()
    const diffHours = Math.round((date.getTime() - now.getTime()) / (1000 * 60 * 60))
    
    if (diffHours < 0) return "Overdue"
    if (diffHours < 1) return "< 1 hour"
    if (diffHours < 24) return `${diffHours}h`
    return `${Math.round(diffHours / 24)}d`
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Users className="h-5 w-5" />
              Sequence Execution
            </CardTitle>
            <CardDescription>Active automated outreach sequences</CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="default">{activeEnrollments.length} active</Badge>
            {pausedEnrollments.length > 0 && (
              <Badge variant="secondary">{pausedEnrollments.length} paused</Badge>
            )}
            {finishedEnrollments.length > 0 && (
              <Badge variant="outline">{finishedEnrollments.length} completed</Badge>
            )}
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {enrollments.length === 0 ? (
          <div className="text-center py-4 text-sm text-muted-foreground space-y-3" data-panel-empty="sequences">
            <p>{empty?.line ?? "No contact is in an active sequence. Enroll a contact in a sequence to see each step here."}</p>
            {/* Had no handler: the one control on the empty state, and the
                only way out of it, went nowhere. The sequences list lives at
                /dashboard/campaigns/sequences. */}
            <Button variant="outline" size="sm" className="min-h-11" asChild>
              <Link href={empty?.action?.href ?? "/dashboard/campaigns/sequences"}>{empty?.action?.label ?? "Browse sequences"}</Link>
            </Button>
          </div>
        ) : (
        <div>
          <div className="space-y-3">
            {(
              shownEnrollments.map((enrollment) => {
                const stage = sequenceEnrollmentStage(enrollment)
                const sent = Math.min(enrollment.currentStep, enrollment.totalSteps)
                const pct = enrollment.totalSteps > 0 ? Math.round((sent / enrollment.totalSteps) * 100) : 0
                return (
                <div
                  key={enrollment.id}
                  className={`p-3 rounded-lg border ${
                    enrollment.status === "paused" ? "bg-muted/50 border-muted" :
                    enrollment.status === "failed" ? "bg-destructive/5 border-destructive" :
                    "bg-muted/30"
                  }`}
                >
                  <div className="flex items-start justify-between mb-2">
                    <div>
                      <div className="font-medium">{enrollment.contactName}</div>
                      <div className="text-sm text-muted-foreground">
                        {enrollment.sequenceName}
                      </div>
                    </div>
                    <Badge variant={STAGE_BADGE[stage].variant}>{STAGE_BADGE[stage].label}</Badge>
                  </div>

                  {/* Progress */}
                  <div className="mb-3">
                    <div className="flex items-center justify-between text-xs text-muted-foreground mb-1">
                      <span>{sent} of {enrollment.totalSteps} steps sent</span>
                      <span>{pct}%</span>
                    </div>
                    <Progress value={pct} className="h-1.5" aria-label={`${enrollment.contactName}: ${sent} of ${enrollment.totalSteps} steps sent`} />
                  </div>

                  {/* Next Step Info */}
                  {stage === "active" && enrollment.nextStepAt && (
                    <div className="flex items-center gap-2 text-xs text-muted-foreground mb-3">
                      <Clock className="h-3 w-3" />
                      Next: {enrollment.nextStepChannel === "email" ? (
                        <Mail className="h-3 w-3" />
                      ) : (
                        <MessageSquare className="h-3 w-3" />
                      )}
                      in {formatNextStep(enrollment.nextStepAt)}
                    </div>
                  )}

                  {/* Actions */}
                  <div className="flex gap-2">
                    {stage === "active" ? (
                      <>
                        <Button 
                          variant="outline" 
                          size="sm" 
                          onClick={() => onPause(enrollment.id)}
                          className="flex-1"
                        >
                          <Pause className="h-3 w-3 mr-1" />
                          Pause
                        </Button>
                        <Button 
                          variant="outline" 
                          size="sm" 
                          onClick={() => onSkipStep(enrollment.id)}
                          aria-label={`Skip the next step for ${enrollment.contactName}`}
                        >
                          <SkipForward className="h-3 w-3" aria-hidden />
                        </Button>
                      </>
                    ) : stage === "paused" ? (
                      <Button 
                        variant="outline" 
                        size="sm" 
                        onClick={() => onResume(enrollment.id)}
                        className="flex-1"
                      >
                        <Play className="h-3 w-3 mr-1" />
                        Resume
                      </Button>
                    ) : null}
                    <Button 
                      variant="ghost" 
                      size="sm" 
                      onClick={() => onViewSequence(enrollment.sequenceId)}
                    >
                      View
                    </Button>
                  </div>
                </div>
                )
              })
            )}
          </div>
          <PanelShowAll total={enrollments.length} expanded={expanded} onToggle={() => setExpanded((v) => !v)} noun="enrollments" />
        </div>
        )}
      </CardContent>
    </Card>
  )
}
