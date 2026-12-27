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
  /** Set by the page from its ONE high-priority rule (app/dashboard/intelligence/page.tsx) — the card that counts toward
   *  "N high priority" carries the mark; this panel never re-derives it from confidence. */
  highPriority?: boolean
}

/**
 * PURE — the prediction line under a pattern's name (wave 159 round QZ, lane TF). The detector writes the prediction's label
 * AS the pattern's name (lib/intelligence/pattern-detector.ts: prediction_label = pattern.pattern_name), so the card read
 * "Offer imminent" and, under it, "Offer imminent within 7 days". When the label only repeats the name the line says when
 * ("Expected within 7 days"); a label that adds something is kept. The internal key (predictedEvent) never prints.
 */
function patternPredictionLine(p: Pick<Pattern, "patternName" | "predictionLabel" | "predictedWithinDays">): string | null {
  const days = p.predictedWithinDays ? ` within ${p.predictedWithinDays} ${p.predictedWithinDays === 1 ? "day" : "days"}` : ""
  const label = (p.predictionLabel ?? "").trim()
  const repeatsName = !!label && label.toLowerCase() === p.patternName.trim().toLowerCase()
  if (!label && !days) return null
  return `${label && !repeatsName ? label : "Expected"}${days}`
}

interface BehaviorPatternsPanelProps {
  patterns: Pattern[]
  /** Has the pattern detector ever reviewed this brokerage (page.tsx: any pattern_detections row)? true → "No active patterns"
   *  is a result; false → not checked yet; null → could not be read. Omitted = true. Moved here from the Exception Patterns
   *  card, which repeated this panel's cards (wave 159 round QZ, lane TF). */
  checked?: boolean | null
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
  checked = true,
}: BehaviorPatternsPanelProps) {
  const router = useRouter()
  // High-priority cards first, so every card the header counts is one of the cards shown (a stable sort keeps the page's order).
  const activePatterns = patterns.filter(p => p.status === "active").sort((a, b) => Number(!!b.highPriority) - Number(!!a.highPriority))
  const highConfidence = activePatterns.filter(p => p.highPriority === true)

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
        {/* At 390 the badge squeezed the title onto two lines and shrank its icon (wave 159 round QZ, lane XD): the row wraps,
            the title never breaks, and the icon keeps its size. */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* The no-break sits on the two-word label, not on the flex row (test:ui-wiring-census NOWRAP_FLEX_ROW): the row may
              still wrap its icon and label, the label alone never breaks. */}
          <CardTitle className="flex items-center gap-2 text-base">
            <TrendingUp className="h-4 w-4 shrink-0 text-primary" />
            <span className="whitespace-nowrap">Behavior Patterns</span>
          </CardTitle>
          {highConfidence.length > 0 && (
            <Badge variant="destructive" className="text-xs">
              {highConfidence.length} high priority{highConfidence.length < activePatterns.length ? " — marked below" : ""}
            </Badge>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {activePatterns.length === 0 ? (
          // "Nobody checked" never renders as "checked and fine": the green all-clear only once the detector has reviewed the
          // brokerage (the rule the Exception Patterns card carried, moved here with its evidence).
          checked === true ? (
            <div className="py-4 text-center text-sm text-muted-foreground" data-patterns-empty="clear">
              <CheckCircle2 className="mx-auto mb-2 h-8 w-8 text-green-600" aria-hidden="true" />
              No active patterns detected
            </div>
          ) : (
            <div className="py-4 text-center text-sm text-muted-foreground" data-patterns-empty={checked === null ? "unknown" : "unchecked"}>
              {checked === null
                ? "Whether a pattern check has run could not be read just now — this is not an all-clear."
                : "Not checked yet — no pattern check has run for your brokerage. Patterns appear here once the detector reviews your pipeline."}
            </div>
          )
        ) : (
          <>
            {activePatterns.slice(0, 4).map((pattern) => {
              const prediction = pattern.predictedEvent ? patternPredictionLine(pattern) : null
              return (
              <div
                key={pattern.id}
                className={`rounded-lg border p-3 space-y-2 ${pattern.highPriority ? "border-l-4 border-l-destructive" : ""}`}
                data-high-priority={pattern.highPriority ? "true" : undefined}
              >
                <div className="flex items-start justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-sm">{pattern.patternName}</span>
                      {pattern.highPriority && <Badge variant="destructive" className="text-xs">High priority</Badge>}
                      <Badge className={`text-xs ${getConfidenceColor(pattern.confidence)}`} aria-label={`${Math.round(pattern.confidence * 100)}% confidence`}>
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
                {prediction && (
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                    <Target className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>{prediction}</span>
                  </div>
                )}

                <p className="text-xs text-muted-foreground line-clamp-2">
                  {pattern.recommendedAction}
                </p>

                {/* The three actions wrap inside the card instead of pushing "Investigate" past its edge (the review, 1440).
                    Investigate is the card's ONE bordered action — a real link styled as a button (it was a ghost button nested
                    inside a link: no visible boundary, and a button inside an anchor). Acknowledge and Dismiss are the quiet two.
                    Wave 159 round QZ, lane TF. */}
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-8 text-xs"
                    onClick={() => handleAcknowledge(pattern.id)}
                  >
                    <Eye className="h-3 w-3 mr-1" aria-hidden="true" />
                    Acknowledge
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-8 text-xs"
                    onClick={() => handleDismiss(pattern.id)}
                  >
                    <X className="h-3 w-3 mr-1" aria-hidden="true" />
                    Dismiss
                  </Button>
                  {getEntityLink(pattern.entityType, pattern.entityId) !== "#" && (
                    // On a phone the three do not fit one row, so Investigate takes a full-width row of its own by design (a
                    // large target), instead of wrapping alone under the other two; from sm it sits at the row's end (lane XD).
                    <Button asChild variant="outline" size="sm" className="h-8 w-full text-xs sm:ml-auto sm:w-auto">
                      <Link href={getEntityLink(pattern.entityType, pattern.entityId)} data-pattern-action="investigate">
                        Investigate
                        <ArrowRight className="ml-1 h-3 w-3" aria-hidden="true" />
                      </Link>
                    </Button>
                  )}
                </div>
              </div>
              )
            })}

            {activePatterns.length > 4 && (
              <p className="text-center text-xs text-muted-foreground">
                +{activePatterns.length - 4} more patterns
              </p>
            )}
          </>
        )}

        <Button asChild variant="ghost" size="sm" className="w-full gap-2">
          <Link href="/dashboard/patterns">
            View all patterns
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </Button>
      </CardContent>
    </Card>
  )
}
