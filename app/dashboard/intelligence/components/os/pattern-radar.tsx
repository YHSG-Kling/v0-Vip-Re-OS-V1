"use client"

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Progress } from "@/components/ui/progress"
import {
  Brain,
  TrendingUp,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Target,
} from "lucide-react"

interface PatternRadarProps {
  /** null = not enough data to score — "Not enough data yet", never the algorithm's 50-point base shown as a measurement. */
  trustCapitalScore: number | null
  /** null = not measured for this seat (no agent book) or the read was refused — "—", never "$0". */
  totalValueDelivered: number | null
  activePatterns: number
  highPriorityPatterns: number
  /** null = no prediction has been scored yet — "—", never "0%" (which reads as "every prediction was wrong"). */
  accuracyRate: number | null
  pendingPredictions: number
  /** Does this seat HAVE an agent book (wave 159 round QZ, lane XD)? Optional, default true. False for a seat with no agents
   *  row (an owner who does not sell): client trust and value given are scored per agent, so "Not enough data yet" there
   *  promised a score that will never come — the card says where the score lives instead. */
  agentBook?: boolean
}

export function PatternRadar({
  trustCapitalScore,
  totalValueDelivered,
  activePatterns,
  highPriorityPatterns,
  accuracyRate,
  pendingPredictions,
  agentBook = true,
}: PatternRadarProps) {
  const trustLevel = trustCapitalScore === null ? "Not scored" : trustCapitalScore >= 75 ? "High" : trustCapitalScore >= 50 ? "Building" : "Focus Needed"
  const trustColor = trustCapitalScore === null ? "text-muted-foreground" : trustCapitalScore >= 75 ? "text-green-700" : trustCapitalScore >= 50 ? "text-amber-700" : "text-red-600"

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Brain className="h-4 w-4 shrink-0 text-primary" />
            Intelligence Radar
          </CardTitle>
          {/* The level badge only for a measured score: "Not scored" in the corner repeated the line below (lane XD). */}
          {trustCapitalScore !== null && (
            <Badge variant={trustCapitalScore >= 75 ? "default" : "secondary"} className={trustColor}>
              {`Client trust: ${trustLevel}`}
            </Badge>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* WHAT IS MEASURED FIRST (wave 159 round QZ, lane XD). The card led with "Not scored / Not enough data yet / —"; the
            four counts the detector does have now come first, and the two client measures follow. */}
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-lg border p-3 text-center">
            <div className="flex items-center justify-center gap-1">
              <Target className="h-4 w-4 text-primary" />
              <span className="text-2xl font-bold">{activePatterns}</span>
            </div>
            <p className="text-xs text-muted-foreground">Active Patterns</p>
          </div>

          <div className="rounded-lg border p-3 text-center">
            <div className="flex items-center justify-center gap-1">
              <AlertTriangle className="h-4 w-4 text-amber-600" />
              <span className="text-2xl font-bold">{highPriorityPatterns}</span>
            </div>
            <p className="text-xs text-muted-foreground">High Priority</p>
          </div>

          <div className="rounded-lg border p-3 text-center">
            <div className="flex items-center justify-center gap-1">
              <CheckCircle2 className="h-4 w-4 text-green-600" />
              <span className="text-2xl font-bold" data-radar-accuracy={accuracyRate ?? "none"}>
                {accuracyRate === null ? "—" : `${accuracyRate}%`}
              </span>
            </div>
            <p className="text-xs text-muted-foreground">
              {accuracyRate === null ? "Prediction accuracy · no predictions scored yet" : "Prediction Accuracy"}
            </p>
          </div>

          <div className="rounded-lg border p-3 text-center">
            <div className="flex items-center justify-center gap-1">
              <Clock className="h-4 w-4 text-blue-600" />
              <span className="text-2xl font-bold">{pendingPredictions}</span>
            </div>
            <p className="text-xs text-muted-foreground">Pending Predictions</p>
          </div>
        </div>

        {/* CLIENT TRUST and VALUE GIVEN — plain words for "Trust Capital" and "Value Delivered" (app/actions/analytics.ts
            calculateTrustCapital: the last 30 days of value given, closings, referrals and people helped; loadValueDrivenDashboard:
            the month's free tools, guides and answers at a set dollar value each). With neither measured, ONE line says why. */}
        {trustCapitalScore === null && totalValueDelivered === null ? (
          <p className="rounded-lg bg-muted/50 p-3 text-sm text-muted-foreground" data-radar-client-measures="none">
            {agentBook
              ? <><span className="font-medium text-foreground">Client trust: Not enough data yet.</span> It is scored from the last 30 days of value given to clients, closings, referrals and people helped.</>
              : <><span className="font-medium text-foreground">Client trust is scored per agent.</span> It comes from each agent&apos;s own clients — value given, closings, referrals and people helped — so this seat, with no agent book of its own, has no score here.</>}
          </p>
        ) : (
          <>
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 text-sm">
                <span className="text-muted-foreground">Client trust, last 30 days</span>
                <span className="font-semibold" data-radar-trust={trustCapitalScore ?? "none"}>
                  {trustCapitalScore === null ? "Not enough data yet" : `${trustCapitalScore}/100`}
                </span>
              </div>
              {trustCapitalScore !== null && <Progress value={trustCapitalScore} className="h-2" />}
            </div>
            <div className="flex items-center justify-between gap-2 rounded-lg bg-muted/50 p-3">
              <div className="flex items-center gap-2">
                <TrendingUp className="h-4 w-4 shrink-0 text-green-600" />
                <span className="text-sm">Est. value given to clients, this month</span>
              </div>
              <span className={totalValueDelivered === null ? "font-semibold text-muted-foreground" : "font-semibold text-green-700"}>
                {totalValueDelivered === null ? "—" : `$${totalValueDelivered.toLocaleString()}`}
              </span>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  )
}
