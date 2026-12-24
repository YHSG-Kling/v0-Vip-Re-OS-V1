"use client"

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Progress } from "@/components/ui/progress"
import { AlertTriangle, FileX, FileCheck, Clock, Shield } from "lucide-react"

interface ComplianceRiskRadarProps {
  flaggedFiles: number
  openExceptions: number
  missingDisclosures: number
  criticalPressure: number
  reviewBacklog: number
  /** null = nothing reviewed in the window: shown as not measured, never as a full bar. */
  complianceRate: number | null
  /**
   * false = nothing was reviewed in the window and no transaction compliance check exists (lib/compliance/compliance-flag-policy.ts complianceWindowReviewed):
   * the radar says "Not measured", never a green "Stable" over zero inputs (lane FQ5). Omitted ⇒ measured (the old behaviour).
   */
  measured?: boolean
}

export function ComplianceRiskRadar({
  flaggedFiles,
  openExceptions,
  missingDisclosures,
  criticalPressure,
  reviewBacklog,
  complianceRate,
  measured = true,
}: ComplianceRiskRadarProps) {
  const riskSignals = [
    {
      label: "Flagged Files",
      value: flaggedFiles,
      icon: FileX,
      severity: flaggedFiles > 5 ? "critical" : flaggedFiles > 2 ? "warning" : "healthy",
    },
    {
      label: "Open Exceptions",
      value: openExceptions,
      icon: AlertTriangle,
      severity: openExceptions > 3 ? "critical" : openExceptions > 1 ? "warning" : "healthy",
    },
    {
      label: "Missing Disclosures",
      value: missingDisclosures,
      icon: FileCheck,
      severity: missingDisclosures > 0 ? "critical" : "healthy",
    },
    {
      label: "Review Backlog",
      value: reviewBacklog,
      icon: Clock,
      severity: reviewBacklog > 10 ? "critical" : reviewBacklog > 5 ? "warning" : "healthy",
    },
  ]

  const severityStyles = {
    critical: "text-destructive bg-destructive/10",
    warning: "text-orange-600 bg-orange-500/10",
    healthy: "text-green-600 bg-green-500/10",
  }

  const severityBadge = {
    critical: "bg-destructive text-destructive-foreground",
    warning: "bg-orange-700 text-white",
    healthy: "bg-green-700 text-white",
  }

  const overallRisk = criticalPressure > 50 ? "critical" : criticalPressure > 25 ? "warning" : "healthy"
  // Every signal at zero: one sentence instead of four green zero tiles (the page already shows its counters once).
  const allQuiet = riskSignals.every((s) => s.value === 0)

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <CardTitle className="flex items-center gap-2 text-base">
            <Shield className="h-5 w-5 text-muted-foreground" />
            Compliance Risk Radar
          </CardTitle>
          {measured ? (
            <Badge className={severityBadge[overallRisk]}>
              {overallRisk === "critical" ? "High Risk" : overallRisk === "warning" ? "Elevated" : "Stable"}
            </Badge>
          ) : (
            <Badge className="bg-slate-600 text-white">Not measured</Badge>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Risk Pressure Meter */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">Critical Pressure</span>
            {measured ? <span className="font-medium">{criticalPressure}%</span> : <span className="font-medium text-muted-foreground">Not measured</span>}
          </div>
          {measured ? (
            <Progress
              value={criticalPressure}
              className={`h-2 ${criticalPressure > 50 ? "[&>div]:bg-destructive" : criticalPressure > 25 ? "[&>div]:bg-orange-500" : "[&>div]:bg-green-500"}`}
            />
          ) : (
            <p className="text-xs text-muted-foreground">No compliance check has run on a file or a communication in the last 30 days.</p>
          )}
        </div>

        {/* Compliance Rate */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">Compliance Rate</span>
            {complianceRate === null ? (
              <span className="font-medium text-muted-foreground">Not measured</span>
            ) : (
              <span className={`font-medium ${complianceRate >= 90 ? "text-green-700" : complianceRate >= 70 ? "text-orange-700" : "text-destructive"}`}>
                {complianceRate}%
              </span>
            )}
          </div>
          {complianceRate === null ? (
            <p className="text-xs text-muted-foreground">No communications were reviewed in the last 30 days.</p>
          ) : (
            <Progress
              value={complianceRate}
              className={`h-2 ${complianceRate >= 90 ? "[&>div]:bg-green-500" : complianceRate >= 70 ? "[&>div]:bg-orange-500" : "[&>div]:bg-destructive"}`}
            />
          )}
        </div>

        {/* Risk Signals Grid */}
        {allQuiet ? (
          <p className="pt-2 text-sm text-muted-foreground" data-testid="radar-quiet">
            No flagged files, open exceptions, missing disclosures or review backlog.
          </p>
        ) : (
        <div className="grid grid-cols-2 gap-3 pt-2">
          {riskSignals.map((signal) => {
            const Icon = signal.icon
            return (
              <div
                key={signal.label}
                className={`flex items-center gap-3 rounded-lg p-3 ${(severityStyles as Record<string, string>)[signal.severity]}`}
              >
                <Icon className="h-5 w-5" />
                <div>
                  <div className="text-lg font-bold">{signal.value}</div>
                  <div className="text-xs opacity-80">{signal.label}</div>
                </div>
              </div>
            )
          })}
        </div>
        )}
      </CardContent>
    </Card>
  )
}
