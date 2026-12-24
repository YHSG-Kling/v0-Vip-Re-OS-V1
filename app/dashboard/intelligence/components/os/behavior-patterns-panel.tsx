"use client"

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import Link from "next/link"
import {
  TrendingUp,
  Eye,
  ArrowRight,
  Target,
  CheckCircle2,
  X,
} from "lucide-react"
import { acknowledgePattern, dismissPattern } from "@/app/actions/pattern-actions"
import { useRouter } from "next/navigation"
import { toast } from "sonner"

interface Pattern {
  id: string
  patternName: string
  patternSlug: string
  entityType: string
  entityId: string
  entityName: string
  confidence: number
  status: "active" | "acknowledged" | "dismissed"
  recommendedAction: string
  predictedEvent?: string
  predictionLabel?: string | null
  predictedWithinDays?: number
  probability?: number
}

interface BehaviorPatternsPanelProps {
  patterns: Pattern[]
  // TOMBSTONE (orphan doctrine §1.2, hidden-wire census category c, 2026-09-10
  // wave 50): `onPatternAction?: (patternId, action) => void` declared here,
  // destructured, and never called anywhere in this component OR by its one
  // caller (app/dashboard/intelligence/intelligence-os-client.tsx) — dead on
  // both ends. It read as a generic dispatcher for more than the one action
  // (Acknowledge) this panel already wired directly via acknowledgePattern.
  // The missing second action was real: pattern-actions.ts exports
  // dismissPattern and nothing anywhere called IT either. BUILT below as its
  // own handler (handleDismiss), same self-contained shape as
  // handleAcknowledge, rather than reviving the untyped string-action prop.
}

export function BehaviorPatternsPanel({
  patterns,
}: BehaviorPatternsPanelProps) {
  const router = useRouter()
  const activePatterns = patterns.filter(p => p.status === "active")
  const highConfidence = activePatterns.filter(p => p.confidence >= 0.75)

  const handleAcknowledge = async (patternId: string) => {
    try {
      await acknowledgePattern(patternId)
      toast.success("Pattern acknowledged")
      router.refresh()
    } catch (error) {
      toast.error("Failed to acknowledge pattern")
    }
  }

  const handleDismiss = async (patternId: string) => {
    try {
      const result = await dismissPattern(patternId)
      if (result.success) {
        toast.success("Pattern dismissed")
        router.refresh()
      } else {
        toast.error(result.error ?? "Failed to dismiss pattern")
      }
    } catch {
      toast.error("Failed to dismiss pattern")
    }
  }

  const getConfidenceColor = (confidence: number) => {
    if (confidence >= 0.8) return "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400"
    if (confidence >= 0.6) return "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400"
    return "bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-400"
  }

  const getEntityLink = (entityType: string, entityId: string) => {
    switch (entityType) {
      case "contact": return `/crm/contacts/${entityId}`
      case "listing": return `/dashboard/listings/${entityId}`
      case "transaction": return `/dashboard/transactions/${entityId}`
      default: return "#"
    }
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <CardTitle className="flex items-center gap-2 text-base">
            <TrendingUp className="h-4 w-4 text-primary" />
            Behavior Patterns
          </CardTitle>
          {highConfidence.length > 0 && (
            <Badge variant="destructive" className="text-xs">
              {highConfidence.length} high priority
            </Badge>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {activePatterns.length === 0 ? (
          <div className="py-4 text-center text-sm text-muted-foreground">
            <CheckCircle2 className="mx-auto mb-2 h-8 w-8 text-green-600" />
            No active patterns detected
          </div>
        ) : (
          <>
            {activePatterns.slice(0, 4).map((pattern) => (
              <div
                key={pattern.id}
                className="rounded-lg border p-3 space-y-2"
              >
                <div className="flex items-start justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-sm">{pattern.patternName}</span>
                      <Badge className={`text-xs ${getConfidenceColor(pattern.confidence)}`}>
                        {Math.round(pattern.confidence * 100)}%
                      </Badge>
                    </div>
                    <Link 
                      href={getEntityLink(pattern.entityType, pattern.entityId)}
                      className="text-xs text-primary hover:underline"
                    >
                      {/* A name, never a fragment of the raw id (wave 159 QZ, lane R5 — no raw IDs on screen). */}
                      {pattern.entityName || `Unnamed ${pattern.entityType}`}
                    </Link>
                  </div>
                </div>

                {/* The prediction in WORDS (lane SA — the review: "offer_imminent", "financing_risk" printed as written in the
                    table). predictedEvent is the internal key and is never shown; without a label the card says only when. */}
                {pattern.predictedEvent && (pattern.predictionLabel || pattern.predictedWithinDays) && (
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                    <Target className="h-3 w-3 shrink-0" />
                    <span>
                      {pattern.predictionLabel ? pattern.predictionLabel : "Expected"}
                      {pattern.predictedWithinDays ? ` within ${pattern.predictedWithinDays} ${pattern.predictedWithinDays === 1 ? "day" : "days"}` : ""}
                    </span>
                  </div>
                )}

                <p className="text-xs text-muted-foreground line-clamp-2">
                  {pattern.recommendedAction}
                </p>

                {/* The three actions wrap inside the card instead of pushing "Investigate" past its edge (the review, 1440). */}
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 text-xs"
                    onClick={() => handleAcknowledge(pattern.id)}
                  >
                    <Eye className="h-3 w-3 mr-1" />
                    Acknowledge
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 text-xs"
                    onClick={() => handleDismiss(pattern.id)}
                  >
                    <X className="h-3 w-3 mr-1" />
                    Dismiss
                  </Button>
                  <Link href={getEntityLink(pattern.entityType, pattern.entityId)}>
                    <Button variant="ghost" size="sm" className="h-7 text-xs">
                      Investigate
                    </Button>
                  </Link>
                </div>
              </div>
            ))}

            {activePatterns.length > 4 && (
              <p className="text-center text-xs text-muted-foreground">
                +{activePatterns.length - 4} more patterns
              </p>
            )}
          </>
        )}

        <Link href="/dashboard/patterns">
          <Button variant="outline" size="sm" className="w-full gap-2">
            View All Patterns
            <ArrowRight className="h-4 w-4" />
          </Button>
        </Link>
      </CardContent>
    </Card>
  )
}
