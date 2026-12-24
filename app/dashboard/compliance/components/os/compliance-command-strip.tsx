"use client"

import { Card, CardContent } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { AlertTriangle, Shield, FileWarning, ChevronRight } from "lucide-react"
import Link from "next/link"

interface ComplianceCommandStripProps {
  pendingApprovalsCount: number
  criticalViolations: number
  /** null = nothing was reviewed in the window, so there is no rate (never a vacuous 100%). */
  complianceRate: number | null
  /** How many communications the rate was computed over — said beside an unmeasured rate. */
  totalCommunications?: number
  blockingIssues: number
}

export function ComplianceCommandStrip({
  pendingApprovalsCount,
  criticalViolations,
  complianceRate,
  totalCommunications = 0,
  blockingIssues,
}: ComplianceCommandStripProps) {
  // Determine highest priority issue
  const getPriorityAction = () => {
    if (criticalViolations > 0) {
      return {
        urgency: "critical" as const,
        title: `${criticalViolations} Critical Violation${criticalViolations > 1 ? "s" : ""} Require Immediate Action`,
        reason: "Critical compliance violations can result in regulatory penalties and legal liability.",
        action: "Review Violations",
        href: "#violations",
        icon: AlertTriangle,
      }
    }
    if (blockingIssues > 0) {
      return {
        urgency: "high" as const,
        title: `${blockingIssues} Blocking Issue${blockingIssues > 1 ? "s" : ""} Preventing Deal Progress`,
        reason: "These compliance checks must pass before transactions can proceed to closing prep.",
        action: "Resolve Issues",
        href: "#transactions",
        icon: FileWarning,
      }
    }
    if (pendingApprovalsCount > 0) {
      return {
        urgency: "medium" as const,
        title: `${pendingApprovalsCount} Content Item${pendingApprovalsCount > 1 ? "s" : ""} Awaiting Approval`,
        reason: "Marketing content requires compliance review before distribution.",
        action: "Review Content",
        href: "#pending",
        icon: Shield,
      }
    }
    // Nobody checked is not "checked and fine" (CLAUDE.md §4): with no communication reviewed there is no rate to report.
    // The action matches that state (wave 159 round QZ, lane SC): "Open the review queue" sat beside "Nothing is waiting on
    // you" and led to an empty queue. With nothing waiting, the useful step is the first check — the AI Compliance Review box.
    if (complianceRate === null) {
      return {
        urgency: "unmeasured" as const,
        title: "Nothing checked yet in the last 30 days",
        reason: `No communication was reviewed in the last 30 days, so there is no compliance rate to report. Nothing is waiting on you — check a piece of content to start.`,
        action: "Check content now",
        href: "#ai-compliance-review",
        icon: Shield,
      }
    }
    return {
      urgency: "low" as const,
      title: "All Compliance Checks Passing",
      reason: `Brokerage compliance rate is ${complianceRate}%. No immediate action required.`,
      action: "View Report",
      href: "#violations",
      icon: Shield,
    }
  }

  const priority = getPriorityAction()

  const urgencyStyles = {
    critical: "border-destructive/50 bg-destructive/5",
    high: "border-orange-500/50 bg-orange-500/5",
    medium: "border-yellow-500/50 bg-yellow-500/5",
    low: "border-green-500/50 bg-green-500/5",
    unmeasured: "border-slate-300 bg-slate-50",
  }

  const urgencyBadgeStyles = {
    critical: "bg-destructive text-destructive-foreground",
    high: "bg-orange-700 text-white",
    medium: "bg-yellow-500 text-yellow-950",
    low: "bg-green-700 text-white",
    unmeasured: "bg-slate-600 text-white",
  }
  const BADGE_WORD = { critical: "Critical", high: "High Priority", medium: "Needs Attention", low: "All Clear", unmeasured: "Not measured" }
  const ICON_TONE = {
    critical: "bg-destructive/10 text-destructive", high: "bg-orange-500/10 text-orange-600", medium: "bg-yellow-500/10 text-yellow-700",
    low: "bg-green-500/10 text-green-600", unmeasured: "bg-slate-200 text-slate-700",
  }

  const Icon = priority.icon

  return (
    <Card className={`border-2 ${urgencyStyles[priority.urgency]}`}>
      <CardContent className="p-4">
        {/* Below sm the button drops under the text instead of pushing past the card edge. */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
          <div className="flex items-start gap-3 sm:items-center sm:gap-4 min-w-0">
            <div className={`shrink-0 rounded-full p-3 ${ICON_TONE[priority.urgency]}`}>
              <Icon className="h-6 w-6" aria-hidden />
            </div>
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <Badge className={urgencyBadgeStyles[priority.urgency]}>{BADGE_WORD[priority.urgency]}</Badge>
                <span className="font-semibold text-foreground">{priority.title}</span>
              </div>
              <p className="text-sm text-muted-foreground">{priority.reason}</p>
            </div>
          </div>
          {/* The strip's action IS the next step, so it is the page's primary button (navy) — outline only when all is clear
              (lane FQ5: the unmeasured step was an outline button while it was the one thing to do). */}
          <Button asChild className="w-full sm:w-auto shrink-0" variant={priority.urgency === "critical" ? "destructive" : priority.urgency === "low" ? "outline" : "default"}>
            <Link href={priority.href}>
              {priority.action}
              <ChevronRight className="ml-1 h-4 w-4" aria-hidden />
            </Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
